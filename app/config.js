// מתג השלבים של הפרויקט.
// קובעים את השלב דרך משתנה הסביבה STAGE לפני הרצת השרת:
//   STAGE=vuln      -> גרסה פגיעה (ללא הגנות)
//   STAGE=partial   -> הגנה חלקית/נאיבית שאפשר לעקוף
//   STAGE=hardened  -> הקשחה מלאה
// ברירת המחדל היא vuln כדי שהדגמת התקיפה תעבוד מיד.

const VALID_STAGES = ["vuln", "partial", "hardened"];

const requested = String(process.env.STAGE || "vuln").toLowerCase().trim();
const stage = VALID_STAGES.includes(requested) ? requested : "vuln";

module.exports = {
  stage,
  isVuln: stage === "vuln",
  isPartial: stage === "partial",
  isHardened: stage === "hardened"
};
