// מנוע הבוט: כללים קבועים, בלי AI ובלי מפתחות. פונקציות טהורות, כדי שאפשר לבדוק אותן.
// חוזים: פריצת שיא 50 יום עם המגמה, סטופ ATR אחד, יעד 1:3, עד 20 ימי מסחר. השיטה התוך-יומית הקודמת הוסרה: בבדיקה על חצי שנה הפסידה 0.27R לעסקה.
// מניות: פריצת שיא 40 יום בנפח -> לימיט ברמה שנפרצה, יעד 1:3, רק כשהשוק (SPY) מעל SMA50 ו-SMA200.
const fmtIL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const il = t => { const p = Object.fromEntries(fmtIL.formatToParts(new Date(t * 1000)).map(x => [x.type, x.value])); return { d: `${p.year}-${p.month}-${p.day}`, m: +p.hour * 60 + +p.minute, dm: `${+p.day}.${+p.month}` }; };
const sma = (b, n) => b.length < n ? null : b.slice(-n).reduce((a, x) => a + x[4], 0) / n;
export const atr = (b, n = 14) => { const s = b.slice(-n - 1); let t = 0; for (let i = 1; i < s.length; i++) t += Math.max(s[i][2] - s[i][3], Math.abs(s[i][2] - s[i - 1][4]), Math.abs(s[i][3] - s[i - 1][4])); return t / Math.max(1, s.length - 1); };
const EOD = 1365; // 22:45
// מקדם רעיון/עסקה נר אחר נר. אם סטופ ויעד באותו נר, מניחים סטופ (שמרני)
export function step(s, bar, intraday) {
  const S = s.side === 'long' ? 1 : -1, [t, o, h, l] = bar, T = il(t);
  const hitS = S > 0 ? l <= s.stop : h >= s.stop, hitT = S > 0 ? h >= s.target : l <= s.target;
  const close = (px, why) => { s.kind = 'closed'; s.exit = s.half ? (s.half + px) / 2 : px; s.how = why; s.closedAt = t; };
  if (s.kind === 'pending') {
    if (intraday && (T.d !== il(s.createdAt).d || T.m >= 1320 || t - s.createdAt > 12 * 900)) { s.kind = 'cancelled'; s.closedAt = t; s.how = 'לא הגיעה לכניסה'; return; }
    if (!intraday && t - s.createdAt > 7 * 86400) { s.kind = 'cancelled'; s.closedAt = t; s.how = 'לא הגיעה לכניסה'; return; }
    const fill = S > 0 ? l <= s.entry : h >= s.entry;
    if (!fill) { if (hitT) { s.kind = 'cancelled'; s.closedAt = t; s.how = 'הגיעה ליעד בלי כניסה'; } return; }
    s.kind = 'open'; s.openedAt = t; if (hitS) close(s.stop, 'סטופ'); return;
  }
  if (s.kind !== 'open') return;
  if (hitS) return close(S > 0 ? Math.min(o, s.stop) : Math.max(o, s.stop), 'סטופ');
  if (hitT) return close(s.target, 'יעד');
  if (intraday && (T.m >= EOD || T.d !== il(s.openedAt).d)) close(bar[4], 'סוף יום');
}
export const R = s => { const r = Math.abs(s.entry - (s.stop0 ?? s.stop)); return r ? (s.side === 'long' ? 1 : -1) * (s.exit - s.entry) / r : 0; };
// מניות: הנר האחרון הוא יום פריצה? bars עם נפח באינדקס 5
export function swing(b) {
  if (b.length < 205) return null; const x = b.at(-1), p = b.slice(0, -1), h40 = Math.max(...p.slice(-40).map(v => v[2])), h52 = Math.max(...b.slice(-252).map(v => v[2])), v20 = p.slice(-20).reduce((a, v) => a + v[5], 0) / 20;
  const s50 = sma(b, 50), s50b = sma(b.slice(0, -10), 50), s200 = sma(b, 200), a = atr(b);
  if (!(x[4] > h40 && x[5] >= 1.5 * v20 && x[4] >= .95 * h52 && x[4] > s50 && s50 > s50b && s50 > s200)) return null;
  const entry = h40, stop = Math.min(x[3], h40 - a) - .1 * a, risk = entry - stop; if (risk / entry > .08 || risk <= 0) return null;
  return { side: 'long', entry, stop, target: entry + 3 * risk, vol: x[5] / v20 };
}

// ===== הסוחר: חוזים. פריצת שיא 50 יום עם המגמה, על 7 שווקים יחד. נבחר אחרי בדיקה על 21 שנים (TradingView, 2006 עד 2026).
// g = קבוצה (עסקה אחת לכל קבוצה), m = חוזה מיקרו, pv = דולר לנקודה במיקרו, k = טיק
export const PRO = {
  ES: { n: 'S&P 500', g: 'מדדים', m: 'MES', pv: 5, k: .25, tv: 'OANDA:SPX500USD' },
  NQ: { n: 'נאסד״ק 100', g: 'מדדים', m: 'MNQ', pv: 2, k: .25, tv: 'OANDA:NAS100USD' },
  GC: { n: 'זהב', g: 'מתכות יקרות', m: 'MGC', pv: 10, k: .1, tv: 'OANDA:XAUUSD' },
  SI: { n: 'כסף', g: 'מתכות יקרות', m: 'SIL', pv: 1000, k: .005, tv: 'OANDA:XAGUSD' },
  HG: { n: 'נחושת', g: 'נחושת', m: 'MHG', pv: 2500, k: .0005, tv: 'OANDA:XCUUSD' },
  CL: { n: 'נפט', g: 'אנרגיה', m: 'MCL', pv: 100, k: .01, tv: 'TVC:USOIL' },
  BTC: { n: 'ביטקוין', g: 'קריפטו', m: 'MBT', pv: .1, k: 5, tv: 'BITSTAMP:BTCUSD' },
};
export const RULES = { look: 50, stopATR: 1, rr: 3, days: 20, maxOpen: 4, risk: .5 };
const avg = (b, n, e = b.length) => { let s = 0; for (let i = e - n; i < e; i++) s += b[i][4]; return s / n; };
export function atr20(b) { let a = null; b.forEach((x, i) => { const tr = i ? Math.max(x[2] - x[3], Math.abs(x[2] - b[i - 1][4]), Math.abs(x[3] - b[i - 1][4])) : x[2] - x[3]; a = a == null ? tr : a + (tr - a) / 20; }); return a; }
// מצב השוק לפי נרות יומיים סגורים: מגמה, רמת הפריצה, מרחק, והאם יש כניסה עכשיו
export function look(b) {
  if (b.length < 206) return null;
  const c = b.at(-1)[4], s50 = avg(b, 50), s200 = avg(b, 200), a = atr20(b), top = Math.max(...b.slice(-51, -1).map(x => x[2]));
  const next = Math.max(...b.slice(-50).map(x => x[2])), up = s50 > s200 && c > s200, stretch = (c / b.at(-121)[4] - 1) / (a / c);
  return { c, s50, s200, atr: a, level: top, next, up, sig: up && c > top, away: (next - c) / a, stretch };
}
// בדיקת עבר על כל השווקים יחד, עם אותן הגבלות. D = { NQ: נרות יומיים, ... }, cost = עלות בנקודות
export function backtestPro(D, cost = {}) {
  const T = [];
  for (const s in D) { const b = D[s]; let p = null;
    for (let i = 206; i < b.length; i++) {
      if (!p) { const x = look(b.slice(Math.max(0, i - 400), i)); if (x?.sig) { const e = b[i][1]; p = { s, e, rk: x.atr * RULES.stopATR, i, sc: x.stretch, t0: b[i][0] }; p.stop = e - p.rk; p.tg = e + RULES.rr * p.rk; } else continue; }
      const [t, o, h, l] = b[i]; let ex = null;
      if (i - p.i > RULES.days) ex = o; else if (l <= p.stop) ex = i === p.i ? p.stop : Math.min(o, p.stop); else if (h >= p.tg) ex = i === p.i ? p.tg : Math.max(o, p.tg);
      if (ex != null) { T.push({ s, t0: p.t0, t1: t, sc: p.sc, r: (ex - p.e - (cost[s] || 0)) / p.rk }); p = null; }
    } }
  const K = []; T.sort((a, b) => a.t0 - b.t0 || a.sc - b.sc).forEach(t => { const o = K.filter(k => k.t1 > t.t0); if (o.length < RULES.maxOpen && !o.some(k => PRO[k.s].g === PRO[t.s].g)) K.push(t); });
  return K;
}
