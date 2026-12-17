/**
 * מעקב כניסות לאתר YA + מייל סיכום יומי ב-7:00 (שעון ישראל).
 * לא נשמר שום מידע אישי: לא IP, לא עוגיות, רק מספרים לכל יום.
 * בשבת ובחג לא נשלח מייל; המייל הבא מכסה גם את הימים שדולגו.
 */

const SITE_URL = 'https://tehilacohen2.github.io/ya-tax/';
const SITE_ORIGIN = 'https://tehilacohen2.github.io';
const FROM = { name: 'סיכום אתר YA', email: 'ya@notify.tehilauto.com' };
const TZ = 'Asia/Jerusalem';
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp/i;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/hit') {
      const ref = req.headers.get('referer') || '';
      const ua = req.headers.get('user-agent') || '';
      if (ref.startsWith(SITE_ORIGIN) && !BOT.test(ua)) {
        const u = url.searchParams.get('u') === '1' ? 1 : 0;
        await env.DB.prepare(
          'INSERT INTO days (day, v, u) VALUES (?1, 1, ?2) ON CONFLICT(day) DO UPDATE SET v = v + 1, u = u + ?2'
        ).bind(ymd(new Date()), u).run();
      }
      return new Response(null, { status: 204, headers: { 'access-control-allow-origin': SITE_ORIGIN } });
    }
    if (url.pathname === '/test' && env.TEST_KEY && url.searchParams.get('key') === env.TEST_KEY) {
      const rows = [{ day: ymd(addDays(new Date(), -1)), v: 23, u: 17 }];
      await send(env, env.TEST_TO, 'בדיקה: ' + subjectFor(rows), buildHtml(rows, { v: 112 }, { v: 95 }));
      return new Response('sent');
    }
    return new Response('', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    const now = new Date();
    if (israelHour(now) !== 7) return;        // שני טריגרים (קיץ/חורף), רק אחד מהם נופל על 7 בישראל
    ctx.waitUntil(dailyReport(env, now));
  },
};

async function dailyReport(env, now) {
  if (await isRestDay(now)) return;           // שבת / חג: מדלגים
  const today = ymd(now);
  if ((await getMeta(env, 'lastSent')) === today) return;

  // אילו ימים נכנסים לסיכום: מהיום שאחרי הסיכום הקודם ועד אתמול (לכל היותר 10)
  const last = await getMeta(env, 'lastReportedDay');
  const days = [];
  let d = addDays(now, -1);
  for (let i = 0; i < 10; i++) {
    const k = ymd(d);
    if (last && k <= last) break;
    days.unshift(k);
    d = addDays(d, -1);
    if (!last) break;                          // בפעם הראשונה: רק אתמול
  }
  if (!days.length) return;

  const recs = await getRange(env, ymd(addDays(now, -14)), ymd(addDays(now, -1)));
  const rows = days.map((k) => ({ day: k, v: recs[k]?.v || 0, u: recs[k]?.u || 0 }));
  const sum = (from, to) => {
    let v = 0;
    for (let i = from; i <= to; i++) v += recs[ymd(addDays(now, -i))]?.v || 0;
    return { v };
  };

  await send(env, env.TO, subjectFor(rows), buildHtml(rows, sum(1, 7), sum(8, 14)));
  await setMeta(env, 'lastSent', today);
  await setMeta(env, 'lastReportedDay', days[days.length - 1]);
  await env.DB.prepare('DELETE FROM days WHERE day < ?1').bind(ymd(addDays(now, -400))).run();
}

async function send(env, to, subject, html) {
  await env.EMAIL.send({ from: FROM, to, subject, html });
}

function subjectFor(rows) {
  return 'כניסות לאתר YA · ' + (rows.length === 1
    ? hebDay(rows[0].day)
    : hebDay(rows[0].day) + ' עד ' + hebDay(rows[rows.length - 1].day));
}

function buildHtml(rows, week, prevWeek) {
  const multi = rows.length > 1;
  const total = rows.reduce((s, r) => s + r.v, 0);
  const uniq = rows.reduce((s, r) => s + r.u, 0);
  const lines = multi ? rows.map((r) =>
    '<tr><td style="padding:6px 0;color:#4f5b70">' + hebDay(r.day) + '</td>' +
    '<td style="padding:6px 0;text-align:left;font-weight:700;color:#0b2550">' + r.v +
    ' כניסות · ' + r.u + ' אנשים</td></tr>').join('') : '';
  let diff = '';
  if (prevWeek.v > 0) {
    const pct = Math.round((week.v - prevWeek.v) / prevWeek.v * 100);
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

/* שבת וחג (לוח hebcal, מצב ישראל) */
async function isRestDay(date) {
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(date);
  if (wd === 'Sat') return true;
  const day = ymd(date);
  try {
    const r = await fetch('https://www.hebcal.com/hebcal?v=1&cfg=json&maj=on&i=on&start=' + day + '&end=' + day);
    const data = await r.json();
    return (data.items || []).some((it) => it.yomtov === true);
  } catch {
    return true;   // אם אי אפשר לבדוק, לא שולחים. מחר יגיע סיכום מצטבר
  }
}

/* עזרים */
function ymd(d) { return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d); }
function israelHour(d) { return +new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(d); }
function addDays(d, n) { return new Date(d.getTime() + n * 86400000); }
function hebDay(k) {
  const names = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const [y, m, dd] = k.split('-').map(Number);
  return 'יום ' + names[new Date(Date.UTC(y, m - 1, dd, 12)).getUTCDay()] + ' ' + dd + '.' + m;
}
async function getRange(env, from, to) {
  const { results } = await env.DB.prepare('SELECT day, v, u FROM days WHERE day BETWEEN ?1 AND ?2').bind(from, to).all();
  return Object.fromEntries(results.map((r) => [r.day, r]));
}
async function getMeta(env, k) {
  return (await env.DB.prepare('SELECT val FROM meta WHERE k = ?1').bind(k).first('val')) || null;
}
async function setMeta(env, k, val) {
  await env.DB.prepare('INSERT INTO meta (k, val) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET val = ?2').bind(k, val).run();
}
