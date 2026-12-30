const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const fs = require("fs");
const path = require("path");

const config = require("./config");
const security = require("./security");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "database.json");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, JSON.stringify({
    users: [],
    posts: [
      {
        id: 1,
        author: "נועה",
        title: "Moving",
        category: "סדרה",
        rating: 5,
        text: "סדרה עם דמויות שאי אפשר שלא להיקשר אליהן. ממליצה!",
        createdAt: new Date().toISOString()
      },
      {
        id: 2,
        author: "מיה",
        title: "The Glory",
        category: "סדרה",
        rating: 5,
        text: "מותחת, חכמה ומלאה בפרטים קטנים. כל פרק משאיר טעם של עוד.",
        createdAt: new Date(Date.now() - 3600000).toISOString()
      },
      {
        id: 3,
        author: "דנה",
        title: "Interstellar",
        category: "סרט",
        rating: 4,
        text: "סרט מיוחד שנשאר במחשבות גם הרבה אחרי הצפייה.",
        createdAt: new Date(Date.now() - 7200000).toISOString()
      }
    ]
  }, null, 2));
}

function readDatabase() {
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function writeDatabase(database) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(database, null, 2));
}

app.use(express.json());
// גם urlencoded, כדי ששרת התוקף יוכל לשלוח טופס CSRF קלאסי (ללא preflight).
app.use(express.urlencoded({ extended: false }));

// כותרות CORS ואבטחה לפי השלב - חייבות לרוץ לפני הגשת הקבצים הסטטיים,
// כדי שגם דף הבית (index.html) יקבל את כותרות ההקשחה. גם מענה ל-preflight.
app.use((req, res, next) => {
  security.applyCors(req, res);
  security.applySecurityHeaders(res);
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.static(path.join(__dirname, "public")));

app.use(session({
  secret: process.env.SESSION_SECRET || "miniwatch-local-development-secret",
  resave: false,
  saveUninitialized: false,
  // אפשרויות העוגייה נקבעות לפי השלב (ראו security.js).
  cookie: security.sessionCookieOptions()
}));

function getCurrentUser(req) {
  if (!req.session.userId) return null;
  const database = readDatabase();
  const user = database.users.find(item => item.id === req.session.userId);
  if (!user) return null;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    points: user.points
  };
}

function requireLogin(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) {
    return res.status(401).json({ message: "צריך להתחבר כדי לבצע פעולה זו." });
  }
  req.currentUser = user;
  next();
}

app.get("/api/me", (req, res) => {
  res.json({ user: getCurrentUser(req) });
});

// מחזיר את השלב הנוכחי, כדי שה-UI יציג תווית לצילומי המסך.
app.get("/api/config", (req, res) => {
  res.json({ stage: config.stage });
});

// מחזיר אסימון CSRF לסשן (בשימוש בשלב ההקשחה).
app.get("/api/csrf", (req, res) => {
  res.json({ csrfToken: security.ensureCsrfToken(req) });
});

app.post("/api/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ message: "נא למלא את כל השדות." });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ message: "הסיסמה צריכה להכיל לפחות 6 תווים." });
  }

  const database = readDatabase();
  const normalizedEmail = String(email).trim().toLowerCase();
  if (database.users.some(user => user.email === normalizedEmail)) {
    return res.status(409).json({ message: "כבר קיים חשבון עם כתובת האימייל הזו." });
  }

  const passwordHash = await bcrypt.hash(String(password), 10);
  const user = {
    id: Date.now().toString(),
    name: String(name).trim(),
    email: normalizedEmail,
    passwordHash,
    points: 100
  };

  database.users.push(user);
  writeDatabase(database);
  req.session.userId = user.id;

  res.status(201).json({
    message: "החשבון נוצר בהצלחה!",
    user: { id: user.id, name: user.name, email: user.email, points: user.points }
  });
});

app.post("/api/login", async (req, res) => {
  const { email, password } = req.body;
  const database = readDatabase();
  const user = database.users.find(item =>
    item.email === String(email || "").trim().toLowerCase()
  );

  if (!user || !(await bcrypt.compare(String(password || ""), user.passwordHash))) {
    return res.status(401).json({ message: "האימייל או הסיסמה אינם נכונים." });
  }

  req.session.userId = user.id;
  res.json({
    message: "התחברת בהצלחה!",
    user: { id: user.id, name: user.name, email: user.email, points: user.points }
  });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.json({ message: "התנתקת בהצלחה." });
  });
});

app.get("/api/posts", (req, res) => {
  const database = readDatabase();
  const posts = [...database.posts]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    // חולשה 1 (XSS): הסינון מתבצע בעת ההחזרה, לפי השלב הנוכחי.
    .map(post => ({
      ...post,
      title: security.sanitizeForXss(post.title),
      text: security.sanitizeForXss(post.text)
    }));
  res.json({ posts });
});

app.post("/api/posts", requireLogin, (req, res) => {
  const { title, category, rating, text } = req.body;
  if (!title || !text) {
    return res.status(400).json({ message: "נא למלא שם של סרט/סדרה ואת ההמלצה." });
  }

  const database = readDatabase();
  const post = {
    id: Date.now(),
    author: req.currentUser.name,
    title: String(title).trim().slice(0, 80),
    category: category === "סרט" ? "סרט" : "סדרה",
    rating: Math.min(5, Math.max(1, Number(rating) || 5)),
    text: String(text).trim().slice(0, 500),
    createdAt: new Date().toISOString()
  };

  database.posts.push(post);
  writeDatabase(database);
  res.status(201).json({ message: "ההמלצה פורסמה!", post });
});

app.patch("/api/account/email", requireLogin, (req, res) => {
  // חולשה 2 (CSRF): הגנה לפי השלב לפני ביצוע הפעולה הרגישה.
  if (!security.csrfGuard(req, res)) return;
  const { email } = req.body;
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    return res.status(400).json({ message: "נא להזין כתובת אימייל תקינה." });
  }

  const database = readDatabase();
  if (database.users.some(user => user.email === normalizedEmail && user.id !== req.currentUser.id)) {
    return res.status(409).json({ message: "כתובת האימייל כבר נמצאת בשימוש." });
  }

  const user = database.users.find(item => item.id === req.currentUser.id);
  user.email = normalizedEmail;
  writeDatabase(database);
  res.json({ message: "כתובת האימייל עודכנה.", user: getCurrentUser(req) });
});

app.post("/api/points/transfer", requireLogin, (req, res) => {
  // חולשה 2 (CSRF): הגנה לפי השלב לפני העברת הנקודות.
  if (!security.csrfGuard(req, res)) return;
  const { recipientEmail, amount } = req.body;
  const points = Number(amount);

  if (!Number.isInteger(points) || points < 1) {
    return res.status(400).json({ message: "יש להזין מספר נקודות חיובי ושלם." });
  }

  const database = readDatabase();
  const sender = database.users.find(user => user.id === req.currentUser.id);
  const recipient = database.users.find(user =>
    user.email === String(recipientEmail || "").trim().toLowerCase()
  );

  if (!recipient) return res.status(404).json({ message: "לא נמצא משתמש עם האימייל הזה." });
  if (recipient.id === sender.id) return res.status(400).json({ message: "אי אפשר להעביר נקודות לעצמך." });
  if (sender.points < points) return res.status(400).json({ message: "אין לך מספיק נקודות." });

  sender.points -= points;
  recipient.points += points;
  writeDatabase(database);
  res.json({ message: `העברת ${points} נקודות בהצלחה.`, user: getCurrentUser(req) });
});

app.listen(PORT, () => {
  console.log(`MiniWatch is running at http://localhost:${PORT}`);
  console.log(`>> STAGE = ${config.stage}  (vuln | partial | hardened)`);
});