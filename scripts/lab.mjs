// אסטרטגיה שונה לכל שוק, למעלה ולמטה. נפרד לגמרי מהבוט הרגיל (bot.trades): בלי התראות ובלי לערבב תוצאות.
// פונקציות טהורות. שורט מחושב על מחירים הפוכים, כך שאותם כללים בדיוק פועלים לשני הכיוונים.
// h = פריצת שיא של h ימים, rs = סף RSI(2), sl = סטופ ב-ATR, tg = יעד ב-R, x5 = יציאה בסגירה מעבר לממוצע 5, tr = יציאה בסגירה מעבר לקצה של 10 ימים, md = ימי מסחר
export const LAB = {
  gcL: { m: 'GC', side: 'long', ok: 1, h: 20, sl: 1, tg: 3, md: 20 },
  gcS: { m: 'GC', side: 'short', ok: 0, h: 50, sl: 1, tg: 3, md: 20 },
  nqL: { m: 'NQ', side: 'long', ok: 1, rs: 5, sl: 2.5, x5: 1, md: 10 },
  nqS: { m: 'NQ', side: 'short', ok: 0, rs: 5, sl: 2.5, x5: 1, md: 10 },
  stL: { m: 'ST', side: 'long', ok: 1, h: 20, sl: 2, tr: 1, md: 60 },
  stS: { m: 'ST', side: 'short', ok: 0, rs: 5, sl: 2.5, x5: 1, md: 10 },
};
// המניות שעליהן נעשתה הבדיקה
export const STK = 'AAPL MSFT NVDA AMZN GOOGL META TSLA AMD INTC NFLX MU ORCL CRM ADBE QCOM TXN AVGO CSCO IBM JPM BAC GS MS C WFC V MA AXP XOM CVX SLB OXY HAL BA GE CAT DE LMT HD LOW NKE SBUX MCD DIS WMT TGT COST UNH JNJ PFE MRK ABBV AMGN GILD KO PEP PG F GM T'.split(' ');
const flip = b => b.map(x => [x[0], -x[1], -x[3], -x[2], -x[4]]);
const sma = (b, n, e = b.length) => { if (e < n) return null; let s = 0; for (let i = e - n; i < e; i++) s += b[i][4]; return s / n; };
// מצב השוק בסוף הנר האחרון, אחרי היפוך לשורט
export function read(b, c) {
  if (b.length < 201) return null;
  let a = null, u = 0, d = 0;
  b.forEach((x, i) => { const p = i ? b[i - 1][4] : x[4], tr = Math.max(x[2] - x[3], Math.abs(x[2] - p), Math.abs(x[3] - p)), k = x[4] - p; a = a == null ? tr : a + (tr - a) / 20; u = (u + Math.max(k, 0)) / 2; d = (d + Math.max(-k, 0)) / 2; });
  const cl = b.at(-1)[4], s50 = sma(b, 50), s200 = sma(b, 200), rsi = u + d ? 100 * u / (u + d) : 50, level = c.h ? Math.max(...b.slice(-c.h - 1, -1).map(x => x[2])) : null, next = c.h ? Math.max(...b.slice(-c.h).map(x => x[2])) : null;
  const up = cl > s200 && (!c.h || s50 > s200);
  return { cl, atr: a, rsi, level, next, up, sig: up && (c.h ? cl > level : rsi < c.rs), stretch: Math.abs(cl / b.at(-121)[4] - 1) / (a / Math.abs(cl)) };
}
// מתי כלל היציאה מתקיים: זמן הסגירה של הנר היומי הראשון שעונה עליו (היציאה בפתיחה שאחריו)
function exitAt(closed, len, c, t0) {
  let n = 0;
  for (let i = 0; i < closed.length; i++) {
    const end = closed[i][0] + len; if (end <= t0) continue; n++;
    if (c.x5 && i >= 4 && closed[i][4] > sma(closed, 5, i + 1)) return [end, 'יציאה לפי הכלל'];
    if (c.tr && i >= 10 && closed[i][4] < Math.min(...closed.slice(i - 10, i).map(x => x[3]))) return [end, 'יציאה נגררת'];
    if (n > c.md) return [end, `עברו ${c.md} ימי מסחר`];
  }
  return null;
}
// מקדם עסקה. path = נרות תוך-יומיים (חוזים) או יומיים כולל היום (מניות)
export function advance(t, closed0, path0, len, now, rnd) {
  const c = LAB[t.st], S = c.side === 'long' ? 1 : -1, closed = S > 0 ? closed0 : flip(closed0), path = S > 0 ? path0 : flip(path0);
  if (t.kind === 'pending') {
    const b = path.find(x => x[0] >= t.createdAt);
    if (!b) { if (now - t.createdAt > 6 * 86400) Object.assign(t, { kind: 'cancelled', closedAt: now, how: 'לא היה מסחר' }); return t; }
    Object.assign(t, { kind: 'open', openedAt: b[0], entry: rnd(S * b[1]) }); t.stop = t.stop0 = rnd(t.entry - S * t.rk); t.target = c.tg ? rnd(t.entry + S * c.tg * t.rk) : null;
  }
  if (t.kind !== 'open') return t;
  const X = exitAt(closed, len, c, t.openedAt), stop = S * t.stop, tg = t.target == null ? Infinity : S * t.target;
  for (const [at, o, h, l] of path) {
    if (at < t.openedAt) continue; let ex = null, how;
    if (X && at >= X[0]) [ex, how] = [o, X[1]]; else if (l <= stop) [ex, how] = [at === t.openedAt ? stop : Math.min(o, stop), 'סטופ']; else if (h >= tg) [ex, how] = [at === t.openedAt ? tg : Math.max(o, tg), 'יעד'];
    if (ex != null) { Object.assign(t, { kind: 'closed', exit: rnd(S * ex), how, closedAt: at }); t.r = +((ex - S * t.entry) / t.rk).toFixed(2); break; }
  }
  return t;
}
// M = { NQ: { closed, path, len }, GC: {...}, ST: { sym: {...} }, bull: 1 | -1 | 0 }
export function runLab(prev, M, now, rnd, dm) {
  const L = { since: now, seen: {}, ...(prev || {}) }; L.trades = (L.trades || []).map(t => ({ ...t })); L.state ||= {};
  const of = t => t.m === 'ST' ? M.ST[t.sym] : M[t.m], on = () => L.trades.filter(t => t.kind === 'open' || t.kind === 'pending');
  for (const t of on()) { const d = of(t); if (d && d.closed.length) { advance(t, d.closed, d.path, d.len, now, rnd); const p = d.path.at(-1) || d.closed.at(-1); if (p[0] >= (t.openedAt || 0)) t.last = p[4]; } }
  const add = (id, sym, x, day, name) => { const c = LAB[id], S = c.side === 'long' ? 1 : -1, e = S * x.cl, rk = x.atr * c.sl; L.trades.unshift({ id: `lab-${id}-${sym.toLowerCase()}-${day}`, st: id, m: c.m, sym, name, side: c.side, kind: 'pending', entry: rnd(e), rk, stop: rnd(e - S * rk), stop0: rnd(e - S * rk), target: c.tg ? rnd(e + S * c.tg * rk) : null, date: dm, createdAt: now }); };
  for (const id in LAB) {
    const c = LAB[id], S = c.side === 'long' ? 1 : -1;
    if (c.m !== 'ST') {
      const d = M[c.m]; if (!d) continue; const x = read(S > 0 ? d.closed : flip(d.closed), c); if (!x) continue; const day = d.closed.at(-1)[0], end = day + d.len;
      L.state[id] = { up: x.up, sig: x.sig, rsi: Math.round(S > 0 ? x.rsi : 100 - x.rsi), level: x.next == null ? null : rnd(S * x.next) };
      if (x.sig && L.seen[id] !== day && now >= end && now - end < 6 * 3600) { L.seen[id] = day; if (!on().some(t => t.st === id)) add(id, c.m, x, day, c.m === 'NQ' ? 'נאסד״ק 100' : 'זהב'); }
      continue;
    }
    if (!M.full) continue; const C = []; let day = 0;
    for (const s in M.ST) { const d = M.ST[s]; if (!d.closed.length) continue; day = Math.max(day, d.closed.at(-1)[0]); }
    for (const s in M.ST) { const d = M.ST[s]; if (!STK.includes(s) || !d.closed.length || d.closed.at(-1)[0] !== day) continue; const x = read(S > 0 ? d.closed : flip(d.closed), c); if (x?.sig) C.push([s, x, d]); }
    const live = M.bull === S; L.state[id] = { up: live, n: live ? C.length : 0 }; const end = day + 6.5 * 3600;
    // רק בין הסגירה לפתיחה הבאה, פעם אחת ביום. עד 2 חדשות ביום ועד 5 פתוחות
    if (!live || !day || L.seen[id] === day || now < end + 1200 || now - end > 17 * 3600) continue;
    L.seen[id] = day; C.sort((a, b) => a[1].stretch - b[1].stretch).filter(([s]) => !on().some(t => t.sym === s)).slice(0, Math.max(0, Math.min(2, 5 - on().filter(t => t.st === id).length))).forEach(([s, x, d]) => add(id, s, x, day, d.name || s));
  }
  L.trades = [...on(), ...L.trades.filter(t => t.kind === 'closed' || t.kind === 'cancelled').sort((a, b) => b.closedAt - a.closedAt).slice(0, 200)]; L.at = now;
  return L;
}
