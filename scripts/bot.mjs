// מנוע הבוט: כללים קבועים, בלי AI ובלי מפתחות. פונקציות טהורות, כדי שאפשר לבדוק אותן.
// חוזים: סוויפ של נזילות -> שבירת מבנה (MSS) -> לימיט ב-0.62, יעד 1:3, רק עם המגמה היומית ובחלונות המסחר.
// מניות: פריצת שיא 40 יום בנפח -> לימיט ברמה שנפרצה, יעד 1:3, רק כשהשוק (SPY) מעל SMA50 ו-SMA200.
const fmtIL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const il = t => { const p = Object.fromEntries(fmtIL.formatToParts(new Date(t * 1000)).map(x => [x.type, x.value])); return { d: `${p.year}-${p.month}-${p.day}`, m: +p.hour * 60 + +p.minute, dm: `${+p.day}.${+p.month}` }; };
export const WIN = [[540, 720, 'לונדון'], [930, 1110, 'ניו יורק'], [1200, 1320, 'ניו יורק ערב']];
const inWin = m => WIN.find(w => m >= w[0] && m < w[1]);
const sma = (b, n) => b.length < n ? null : b.slice(-n).reduce((a, x) => a + x[4], 0) / n;
export const atr = (b, n = 14) => { const s = b.slice(-n - 1); let t = 0; for (let i = 1; i < s.length; i++) t += Math.max(s[i][2] - s[i][3], Math.abs(s[i][2] - s[i - 1][4]), Math.abs(s[i][3] - s[i - 1][4])); return t / Math.max(1, s.length - 1); };
// מגמה יומית לפי נרות סגורים: מעל/מתחת ל-SMA20 ול-SMA50
export function trend(daily) { const c = daily.at(-1)?.[4], a = sma(daily, 20), b = sma(daily, 50); return a == null || b == null ? 'mixed' : c > a && c > b ? 'up' : c < a && c < b ? 'down' : 'mixed'; }

// רמות נזילות של היום עד נר i
function levels(b, i) {
  const now = il(b[i][0]), out = { asiaH: -Infinity, asiaL: Infinity, lonH: -Infinity, lonL: Infinity, pdh: -Infinity, pdl: Infinity }; let prev = null;
  for (let k = i; k >= 0; k--) {
    const t = il(b[k][0]);
    if (t.d === now.d) { if (t.m >= 120 && t.m < 540) { out.asiaH = Math.max(out.asiaH, b[k][2]); out.asiaL = Math.min(out.asiaL, b[k][3]); } if (t.m >= 540 && t.m < 720 && now.m >= 720) { out.lonH = Math.max(out.lonH, b[k][2]); out.lonL = Math.min(out.lonL, b[k][3]); } }
    else { prev ??= t.d; if (t.d !== prev) break; out.pdh = Math.max(out.pdh, b[k][2]); out.pdl = Math.min(out.pdl, b[k][3]); }
  }
  return out;
}
const LN = { asiaL: 'שפל אסיה', asiaH: 'שיא אסיה', lonL: 'שפל לונדון', lonH: 'שיא לונדון', pdl: 'שפל אתמול', pdh: 'שיא אתמול' };
// האם נר i (סגור) הוא שבירת מבנה אחרי סוויפ? מחזיר רעיון או null
export function setup(b, i, dir) {
  if (i < 30 || !inWin(il(b[i][0]).m)) return null;
  const S = dir === 'up' ? 1 : -1, hi = S > 0 ? 2 : 3, lo = S > 0 ? 3 : 2, day = il(b[i][0]).d;
  const further = (x, y) => S > 0 ? Math.min(x, y) : Math.max(x, y);
  for (let j = i; j >= Math.max(5, i - 8); j--) {
    const tj = il(b[j][0]); if (tj.d !== day || !inWin(tj.m)) continue;
    const L = levels(b, j - 1), keys = S > 0 ? ['asiaL', 'lonL', 'pdl'] : ['asiaH', 'lonH', 'pdh'];
    const key = keys.find(k => isFinite(L[k]) && S * (L[k] - b[j][lo]) > 0 && S * (b[j - 1][4] - L[k]) > 0); if (!key) continue;
    let brk = b[j - 1][hi]; for (let k = j - 4; k < j; k++) brk = S > 0 ? Math.max(brk, b[k][hi]) : Math.min(brk, b[k][hi]);
    if (!(S * (b[i][4] - brk) > 0)) continue;
    let first = true; for (let k = j; k < i; k++) if (S * (b[k][4] - brk) > 0) first = false; if (!first) continue;
    let ext = b[j][lo], top = b[i][hi]; for (let k = j; k <= i; k++) { ext = further(ext, b[k][lo]); top = S > 0 ? Math.max(top, b[k][hi]) : Math.min(top, b[k][hi]); }
    const a = atr(b.slice(0, i + 1)), entry = top - .62 * (top - ext), stop = ext - S * .1 * a, risk = Math.abs(entry - stop);
    if (risk < .5 * a || risk > 4 * a) return null;
    return { side: S > 0 ? 'long' : 'short', entry, stop, target: entry + S * 3 * risk, level: LN[key], lv: L[key], sweep: ext, brk };
  }
  return null;
}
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
// בדיקת עבר על כל הנרות: אותם כללים בדיוק
export function backtest(b, daily, cost = .0003) {
  const out = []; let cur = null, last = '';
  for (let i = 30; i < b.length; i++) {
    if (cur) { step(cur, b[i], true); if (cur.kind === 'closed') { out.push(R(cur) - cost * cur.entry / Math.abs(cur.entry - cur.stop)); cur = null; } else if (cur.kind === 'cancelled') cur = null; continue; }
    const T = il(b[i][0]); if (T.d === last || !inWin(T.m)) continue;
    const dir = trend(daily.filter(x => il(x[0] + 43200).d < T.d)); if (dir === 'mixed') continue;
    const s = setup(b, i, dir); if (s) { cur = { ...s, kind: 'pending', createdAt: b[i][0] }; last = T.d; }
  }
  const n = out.length; return { n, win: n ? Math.round(out.filter(x => x > 0).length / n * 100) : 0, avg: n ? +(out.reduce((a, x) => a + x, 0) / n).toFixed(2) : 0 };
}
// מניות: הנר האחרון הוא יום פריצה? bars עם נפח באינדקס 5
export function swing(b) {
  if (b.length < 205) return null; const x = b.at(-1), p = b.slice(0, -1), h40 = Math.max(...p.slice(-40).map(v => v[2])), h52 = Math.max(...b.slice(-252).map(v => v[2])), v20 = p.slice(-20).reduce((a, v) => a + v[5], 0) / 20;
  const s50 = sma(b, 50), s50b = sma(b.slice(0, -10), 50), s200 = sma(b, 200), a = atr(b);
  if (!(x[4] > h40 && x[5] >= 1.5 * v20 && x[4] >= .95 * h52 && x[4] > s50 && s50 > s50b && s50 > s200)) return null;
  const entry = h40, stop = Math.min(x[3], h40 - a) - .1 * a, risk = entry - stop; if (risk / entry > .08 || risk <= 0) return null;
  return { side: 'long', entry, stop, target: entry + 3 * risk, vol: x[5] / v20 };
}
