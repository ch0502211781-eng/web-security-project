// כל לוגיקת האבטחה לשלושת השלבים מרוכזת כאן, מסודרת לפי חולשה.
// כל פונקציה מסתעפת לפי config.stage, כדי שבבחינה אפשר להצביע על
// השורה המדויקת שאחראית לכל שלב של כל חולשה.

const crypto = require("crypto");
const config = require("./config");

// מקור האפליקציה (frontend של האתר). רק הוא נחשב "מותר" בהקשחה.
const APP_ORIGIN = "http://localhost:3000";

/* =========================================================================
 * חולשה 1 - Stored XSS
 * ההמלצה מוצגת בצד הלקוח עם innerHTML, ולכן טקסט ההמלצה הוא ה-sink.
 * ההגנה מתבצעת בצד השרת בעת החזרת הפוסטים (ולא בעת השמירה), כדי
 * שאותו payload שמור יתנהג לפי השלב הנוכחי וניתן יהיה להדגים מעבר מהיר.
 * ========================================================================= */
function sanitizeForXss(text) {
  const raw = String(text == null ? "" : text);

  if (config.isVuln) {
    // שלב א': אין שום סינון. הטקסט חוזר כמו שהוא ומורץ ב-innerHTML.
    return raw;
  }

  if (config.isPartial) {
    // שלב ב': הגנה נאיבית - מסירים רק תגיות <script>.
    // ניתן לעקוף עם וקטור שאינו script, למשל <img src=x onerror=...>.
    return raw.replace(/<script[\s\S]*?<\/script\s*>/gi, "")
              .replace(/<\/?script[^>]*>/gi, "");
  }

  // שלב ג': קידוד HTML מלא של כל התווים המסוכנים. כעת innerHTML מציג טקסט בלבד.
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* =========================================================================
 * עוגיית הסשן
 * בשלבים הפגיעים העוגייה אינה httpOnly, כדי שה-XSS יוכל לקרוא
 * את document.cookie ולשלוח אותה לשרת התוקף. בהקשחה היא httpOnly.
 * ========================================================================= */
function sessionCookieOptions() {
  if (config.isHardened) {
    // שלב ג': לא נגישה ל-JS, ו-SameSite=strict מצמצם שליחה מאתרים זרים.
    return { httpOnly: true, sameSite: "strict", secure: false, maxAge: 1000 * 60 * 60 * 4 };
  }
  // שלב א'/ב': נגישה ל-JS (httpOnly:false) כדי לאפשר גניבת סשן דרך XSS.
  return { httpOnly: false, sameSite: "lax", secure: false, maxAge: 1000 * 60 * 60 * 4 };
}

/* =========================================================================
 * חולשה 2 - CSRF (על /api/points/transfer ו-/api/account/email)
 * שלב א': אין בדיקה. שלב ב': בדיקת Referer נאיבית עם includes.
 * שלב ג': אסימון סינכרון (synchronizer token) + בדיקת Origin מדויקת.
 * ========================================================================= */

// יוצר אסימון CSRF לסשן אם עדיין אין לו אחד (משמש בשלב ג').
function ensureCsrfToken(req) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  }
  return req.session.csrfToken;
}

// מחזיר true אם הבקשה המשנה-מצב מותרת, אחרת שולח שגיאה ומחזיר false.
function csrfGuard(req, res) {
  if (config.isVuln) {
    // שלב א': אין הגנה כלל. כל בקשה עם עוגייה תקפה מתקבלת.
    return true;
  }

  if (config.isPartial) {
    // שלב ב': הגנה נאיבית - "האם ה-Referer מכיל את כתובת האתר?".
    // ניתן לעקוף: דף תוקף בכתובת שמכילה את המחרוזת, למשל
    // http://localhost:4000/localhost:3000.html -> ה-Referer עובר את הבדיקה.
    const referer = String(req.headers.referer || "");
    if (referer.includes("localhost:3000")) {
      return true;
    }
    res.status(403).json({ message: "הבקשה נדחתה: מקור לא מזוהה (בדיקת Referer)." });
    return false;
  }

  // שלב ג': בדיקת Origin מדויקת מול רשימת היתר + אסימון CSRF תואם לסשן.
  const origin = String(req.headers.origin || "");
  if (origin && origin !== APP_ORIGIN) {
    res.status(403).json({ message: "הבקשה נדחתה: Origin לא מאושר." });
    return false;
  }
  const sent = req.get("x-csrf-token");
  if (!sent || sent !== req.session.csrfToken) {
    res.status(403).json({ message: "הבקשה נדחתה: אסימון CSRF חסר או שגוי." });
    return false;
  }
  return true;
}

/* =========================================================================
 * חולשה 3 - CORS Misconfiguration (על קריאת מידע מ-/api/me וכו')
 * שלב א': החזרת Origin הנשלח + credentials -> כל אתר קורא את התשובה.
 * שלב ב': בדיקת prefix נאיבית startsWith("http://localhost").
 * שלב ג': רשימת היתר מדויקת; מקור זר אינו מקבל כותרת ACAO.
 * ========================================================================= */
function applyCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return; // בקשה ללא Origin (למשל מאותו מקור/כלי) - אין צורך ב-CORS.

  if (config.isVuln) {
    // שלב א': משקפים כל מקור ומאשרים שליחת עוגיות -> דליפת מידע לכל אתר.
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Access-Control-Allow-Credentials", "true");
  } else if (config.isPartial) {
    // שלב ב': בדיקת prefix נאיבית. גם http://localhost:4000 (התוקף) וגם
    // http://localhost.evil... עוברים אותה -> עדיין פגיע.
    if (origin.startsWith("http://localhost")) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Credentials", "true");
    }
  } else {
    // שלב ג': השוואה מדויקת מול רשימת היתר. מקור זר לא מקבל ACAO,
    // ולכן הדפדפן חוסם את קריאת התשובה ב-JS.
    const allowList = [APP_ORIGIN];
    if (allowList.includes(origin)) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Access-Control-Allow-Credentials", "true");
    }
  }

  res.header("Vary", "Origin");
  res.header("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token");
  res.header("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS");
}

/* =========================================================================
 * כותרות אבטחה כלליות (נוספות בהקשחה)
 *  - Content-Security-Policy: שכבת הגנה נוספת מפני XSS.
 *  - X-Frame-Options / frame-ancestors: מונעות הטמעה ב-iframe זר.
 * ========================================================================= */
function applySecurityHeaders(res) {
  if (!config.isHardened) return;
  res.header("Content-Security-Policy", "default-src 'self'; script-src 'self'; frame-ancestors 'none'");
  res.header("X-Frame-Options", "DENY");
  res.header("X-Content-Type-Options", "nosniff");
}

module.exports = {
  APP_ORIGIN,
  sanitizeForXss,
  sessionCookieOptions,
  ensureCsrfToken,
  csrfGuard,
  applyCors,
  applySecurityHeaders
};
