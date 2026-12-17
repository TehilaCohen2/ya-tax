/**
 * מעקב כניסות לאתר YA + מייל סיכום יומי ב-7:00 (שעון ישראל).
 * לא נשמר שום מידע אישי: לא IP, לא עוגיות, רק מספרים לכל יום.
 * בשבת ובחג לא נשלח מייל; המייל הבא מכסה גם את הימים שדולגו.
 */

var TO = 'ln0548426308@gmail.com';
var SENDER_NAME = 'סיכום אתר YA';
var SITE_URL = 'https://tehilacohen2.github.io/ya-tax/';
var TZ = 'Asia/Jerusalem';

/* ---------- קבלת כניסה מהאתר ---------- */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var isNew = p.u === '1';
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
    ensureSetup();                          // בפנייה הראשונה: קובע לבד את המייל היומי
    if (p.ping === '1') return ContentService.createTextOutput('ready');
    var key = 'd:' + ymd(new Date());
    var props = PropertiesService.getScriptProperties();
    var rec = JSON.parse(props.getProperty(key) || '{"v":0,"u":0}');
    rec.v++;
    if (isNew) rec.u++;
    props.setProperty(key, JSON.stringify(rec));
  } catch (err) {
    // עומס רגעי: מוותרים על הכניסה הזאת ולא מפילים את האתר
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

/* ---------- המייל היומי ---------- */
function dailyReport() {
  var now = new Date();
  if (isRestDay(now)) return;               // שבת / חג: מדלגים
  var props = PropertiesService.getScriptProperties();
  var today = ymd(now);
  if (props.getProperty('lastSent') === today) return;

  // אילו ימים נכנסים לסיכום: מהיום שאחרי הסיכום הקודם ועד אתמול
  var last = props.getProperty('lastReportedDay');
  var days = [];
  var d = addDays(now, -1);
  for (var i = 0; i < 10; i++) {            // לכל היותר 10 ימים אחורה
    var k = ymd(d);
    if (last && k <= last) break;
    days.unshift(k);
    d = addDays(d, -1);
    if (!last) break;                       // בפעם הראשונה: רק אתמול
  }
  if (!days.length) return;

  var rows = days.map(function (k) { return { day: k, rec: getRec(k) }; });
  var total = rows.reduce(function (s, r) { return s + r.rec.v; }, 0);
  var uniq = rows.reduce(function (s, r) { return s + r.rec.u; }, 0);

  // השוואה שבועית: 7 הימים האחרונים מול 7 הימים שלפניהם
  var week = sumRange(now, 1, 7), prevWeek = sumRange(now, 8, 14);

  var subject = 'כניסות לאתר YA · ' + (rows.length === 1
    ? hebDay(rows[0].day)
    : hebDay(rows[0].day) + ' עד ' + hebDay(rows[rows.length - 1].day));

  var html = buildHtml(rows, total, uniq, week, prevWeek);
  MailApp.sendEmail({ to: TO, subject: subject, htmlBody: html, name: SENDER_NAME });

  props.setProperty('lastSent', today);
  props.setProperty('lastReportedDay', days[days.length - 1]);
  prune(props);
}

function buildHtml(rows, total, uniq, week, prevWeek) {
  var multi = rows.length > 1;
  var lines = multi ? rows.map(function (r) {
    return '<tr><td style="padding:6px 0;color:#4f5b70">' + hebDay(r.day) + '</td>' +
      '<td style="padding:6px 0;text-align:left;font-weight:700;color:#0b2550">' + r.rec.v +
      ' כניסות · ' + r.rec.u + ' אנשים</td></tr>';
  }).join('') : '';
  var diff = '';
  if (prevWeek.v > 0) {
    var pct = Math.round((week.v - prevWeek.v) / prevWeek.v * 100);
    diff = pct === 0 ? 'בדיוק כמו בשבוע שלפני' :
      (pct > 0 ? '▲ ' + pct + '% יותר' : '▼ ' + Math.abs(pct) + '% פחות') + ' מבשבוע שלפני';
  }
  return '<div dir="rtl" style="font-family:Arial,sans-serif;background:#faf6ee;padding:24px">' +
    '<div style="max-width:480px;margin:auto;background:#fff;border:1px solid #e7ddc9;border-radius:14px;padding:24px">' +
    '<p style="margin:0 0 4px;color:#7f5b12;font-weight:700">בוקר טוב לאה,</p>' +
    '<h1 style="margin:0 0 18px;font-size:20px;color:#0b2550">' +
    (multi ? 'הכניסות לאתר בימים האחרונים' : 'הכניסות לאתר אתמול') + '</h1>' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:8px"><tr>' +
    box(total, 'כניסות לעמוד') + '<td style="width:12px"></td>' + box(uniq, 'אנשים שונים') +
    '</tr></table>' +
    (multi ? '<table role="presentation" style="width:100%;border-collapse:collapse;margin:10px 0;border-top:1px solid #eee">' + lines + '</table>' : '') +
    '<p style="margin:14px 0 0;color:#4f5b70;font-size:14px">7 הימים האחרונים: <b style="color:#0b2550">' +
    week.v + ' כניסות</b>' + (diff ? ' (' + diff + ')' : '') + '</p>' +
    '<p style="margin:18px 0 0;font-size:13px;color:#8a93a3"><a href="' + SITE_URL + '" style="color:#0b2550">לאתר</a> · ' +
    'הסיכום נשלח כל בוקר, חוץ משבת וחג.</p>' +
    '</div></div>';
}

function box(n, label) {
  return '<td style="background:#0b2550;border-radius:10px;padding:14px;text-align:center;width:50%">' +
    '<div style="font-size:30px;font-weight:700;color:#e9c873">' + n + '</div>' +
    '<div style="font-size:13px;color:#dfe6f2">' + label + '</div></td>';
}

/* ---------- שבת וחג (לפי לוח השנה של hebcal, מצב ישראל) ---------- */
function isRestDay(date) {
  if (Utilities.formatDate(date, TZ, 'u') === '6') return true;   // שבת
  var day = ymd(date);
  try {
    var url = 'https://www.hebcal.com/hebcal?v=1&cfg=json&maj=on&i=on&start=' + day + '&end=' + day;
    var data = JSON.parse(UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText());
    return (data.items || []).some(function (it) { return it.yomtov === true; });
  } catch (err) {
    return true;   // אם אי אפשר לבדוק, לא שולחים. מחר יגיע סיכום מצטבר
  }
}

/* ---------- עזרים ---------- */
function ymd(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function addDays(d, n) { return new Date(d.getTime() + n * 86400000); }
function getRec(k) {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty('d:' + k) || '{"v":0,"u":0}');
}
function sumRange(now, from, to) {
  var s = { v: 0, u: 0 };
  for (var i = from; i <= to; i++) { var r = getRec(ymd(addDays(now, -i))); s.v += r.v; s.u += r.u; }
  return s;
}
function hebDay(k) {
  var names = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  var p = k.split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12));
  return 'יום ' + names[d.getUTCDay()] + ' ' + (+p[2]) + '.' + (+p[1]);
}
function prune(props) {
  var cutoff = 'd:' + ymd(addDays(new Date(), -400));
  props.getKeys().forEach(function (k) { if (k.indexOf('d:') === 0 && k < cutoff) props.deleteProperty(k); });
}

/* ---------- הפעלה חד פעמית (רצה לבד בפנייה הראשונה) ---------- */
function ensureSetup() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('setupDone')) return;
  setup();
  props.setProperty('setupDone', '1');
}
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('dailyReport').timeBased().everyDays(1).atHour(7).nearMinute(0).inTimezone(TZ).create();
}

/* ---------- בדיקה: שולח עכשיו מייל לדוגמה אלייך בלבד ---------- */
function sendTestToMe() {
  var me = Session.getActiveUser().getEmail();
  var rows = [{ day: ymd(addDays(new Date(), -1)), rec: { v: 23, u: 17 } }];
  MailApp.sendEmail({ to: me, subject: 'בדיקה: כניסות לאתר YA', name: SENDER_NAME,
    htmlBody: buildHtml(rows, 23, 17, { v: 112, u: 80 }, { v: 95, u: 70 }) });
}
