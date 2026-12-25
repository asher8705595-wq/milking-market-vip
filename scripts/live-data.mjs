// השרת של האפליקציה, רץ ב-GitHub Actions כל כמה דקות, בחינם ובלי מפתחות.
// live.json: מחירים, נרות עיקריים, מניות שזזות, ביצועים. b/SYM.json: נרות לכל מניה. bot.json: הבוט, שרץ לבד.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { setup, step, swing, backtest, trend, il, WIN, R } from './bot.mjs';
const OUT = process.argv[2] || '/tmp/out', now = Math.floor(Date.now() / 1000);
mkdirSync(OUT + '/b', { recursive: true });
const readJ = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', accept: 'application/json' };
const MAP = { NQ: 'NQ=F', GC: 'GC=F', ES: 'ES=F', YM: 'YM=F', RTY: 'RTY=F', CL: 'CL=F', SI: 'SI=F', NG: 'NG=F', HG: 'HG=F', BRENT: 'BZ=F', BTC: 'BTC-USD', ETH: 'ETH-USD', SOL: 'SOL-USD', XRP: 'XRP-USD', DOGE: 'DOGE-USD', VIX: '^VIX', DXY: 'DX-Y.NYB', US10Y: '^TNX', EURUSD: 'EURUSD=X', GBPUSD: 'GBPUSD=X', USDJPY: 'JPY=X', USDILS: 'ILS=X', AUDUSD: 'AUDUSD=X' };
const CORE = ['NQ', 'GC', 'ES', 'BTC'];
const MAIN = ['NVDA', 'AAPL', 'MSFT', 'AMZN', 'META', 'GOOGL', 'TSLA', 'AMD', 'AVGO', 'NFLX', 'PLTR', 'MU', 'COIN', 'MSTR', 'HOOD', 'SMCI', 'ARM', 'INTC', 'TSM', 'JPM', 'V', 'LLY', 'UBER', 'ORCL', 'SPY', 'QQQ', 'TTWO', 'CHKP', 'BITX', 'IBIT', 'RKLB', 'NVTS', 'IREN', 'SOFI', 'COHR'];
const MORE = 'ADBE AHR CRM NOW SNOW CRWD PANW ZS NET DDOG MDB SHOP SQ PYPL AFRM DIS NKE SBUX MCD CMG COST WMT TGT HD LOW LULU XOM CVX OXY SLB HAL BA GE CAT DE LMT RTX HON UNP UPS FDX DAL UAL BAC GS MS C WFC SCHW BLK MA AXP UNH JNJ PFE MRK ABBV AMGN GILD VRTX REGN ISRG TMO MRNA HIMS KO PEP PG PM MO T VZ TMUS CMCSA QCOM TXN MRVL ANET ASML LRCX AMAT KLAC DELL WDC SNDK STX APP RBLX ROKU SPOT PINS SNAP DASH ABNB BKNG CVNA F GM RIVN NIO BABA PDD JD ASTS LUNR IONQ RGTI QBTS OKLO SMR CEG VST GEV NEE NEM GOLD FCX MARA RIOT CLSK CRWV NBIS TEM SOUN BBAI ACHR JOBY UPST LYFT TEAM WDAY INTU TENB MNDY WIX NICE CYBR TEVA FANG'.split(' ');
// מניות OTC: אותה רשימה כמו OTCS ב-index.html
const OTC = [...(readFileSync('index.html', 'utf8').match(/const OTCS=(\[\[.*?\]\]);/)?.[1] || '').matchAll(/\['([A-Z]+)','([^']+)'\]/g)].map(m => [m[1], m[2]]);
const PERF = [['SPY', 'S&P 500'], ['QQQ', 'נאסד״ק 100'], ['DIA', 'דאו ג׳ונס'], ['IWM', 'ראסל 2000'], ['XLK', 'טכנולוגיה'], ['XLC', 'תקשורת'], ['XLY', 'צריכה מחזורית'], ['XLP', 'צריכה בסיסית'], ['XLF', 'פיננסים'], ['XLV', 'בריאות'], ['XLE', 'אנרגיה'], ['XLI', 'תעשייה'], ['XLB', 'חומרים'], ['XLU', 'תשתיות'], ['XLRE', 'נדל״ן']];
async function get(path) {
  for (const h of ['query1', 'query2']) try { const r = await fetch(`https://${h}.finance.yahoo.com${path}`, { headers: UA, signal: AbortSignal.timeout(12000) }); if (r.ok) return await r.json(); if (r.status !== 404) console.log(h, r.status, path.slice(0, 50)); } catch (e) { console.log(h, e.message); }
  return null;
}
const rnd = v => +v.toFixed(Math.abs(v) < 10 ? 4 : 2);
async function bars(sym, iv, range, vol) {
  const j = await get(`/v8/finance/chart/${encodeURIComponent(MAP[sym] || sym.replace('.', '-'))}?interval=${iv}&range=${range}&includePrePost=false`), res = j?.chart?.result?.[0];
  if (!res?.timestamp) return null; const q = res.indicators.quote[0], out = [];
  res.timestamp.forEach((t, i) => { const b = [q.open[i], q.high[i], q.low[i], q.close[i]]; if (b.every(Number.isFinite)) out.push([t, ...b.map(rnd), ...(vol ? [q.volume[i] || 0] : [])]); });
  // הנר האחרון של Yahoo מגיע לפעמים בשעה לא עגולה: מחברים אותו לנר הנוכחי
  const sec = { '5m': 300, '15m': 900, '60m': 3600 }[iv], z = out.at(-1), y = out.at(-2);
  if (sec && y && (z[0] - y[0]) % sec) { const k = Math.floor((z[0] - y[0]) / sec); if (k) z[0] = y[0] + k * sec; else { y[2] = Math.max(y[2], z[2]); y[3] = Math.min(y[3], z[3]); y[4] = z[4]; out.pop(); } }
  return out.length > 1 ? { b: out, last: res.meta?.regularMarketPrice, name: res.meta?.shortName, exch: res.meta?.fullExchangeName } : null;
}
async function pool(list, n, fn) { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }
const cut = b => b.map(x => x.slice(0, 5));

const base = JSON.parse(readFileSync('index.html', 'utf8').match(/id="data">([\s\S]*?)<\/script>/)[1]);
const live = { at: 0, quotes: {}, bars: {}, movers: null, perf: [] }, raw = {};
const full = now - (readJ(OUT + '/full.json', { at: 0 }).at) > 1700 || process.env.FULL === '1' || !readJ(OUT + '/live.json', {}).otc?.length;

// ---- מניות שזזות
const scr = async id => { const j = await get(`/v1/finance/screener/predefined/saved?scrIds=${id}&count=50`); return (j?.finance?.result?.[0]?.quotes || []).filter(q => q.marketCap > 5e9 && Number.isFinite(q.regularMarketChangePercent)).slice(0, 10).map(q => [q.symbol, String(q.shortName || q.symbol).replace(/,? (Inc|Corp|Corporation|PBC|Ltd|Limited|Holdings?|Holdlings|Company|Co|plc|N\.V)\b\.?.*$/i, '').slice(0, 22), rnd(q.regularMarketPrice), +q.regularMarketChangePercent.toFixed(2)]); };
const [up, dn, act] = [await scr('day_gainers'), await scr('day_losers'), await scr('most_actives')];
const movers = [...up, ...dn, ...act].map(x => x[0]).filter(s => /^[A-Z.-]{1,6}$/.test(s));

// ---- הבוט: מצב קודם
let bot = readJ(OUT + '/bot.json', null);
if (!bot) {
  const Y = d => { const [a, m] = d.split('.'); return Date.UTC(2026, m - 1, a, 21) / 1000; };
  bot = { trades: base.positions.filter(p => p.src === 'bot').map(p => ({ id: p.id, sym: p.sym, tv: p.tv || null, name: p.name, side: p.side, hz: 'swing', kind: p.kind, entry: p.entry, stop: p.stop ?? null, target: p.target ?? null, date: p.date, openedAt: Y(p.date), closedAt: p.kind === 'closed' ? Y(p.date) + 3 * 86400 : null, exit: p.exit ?? null, how: p.how ?? null, note: p.note ?? null })), lastT: {}, swingDay: '' };
  const h = { 'b-adbe': [201.5, 222.5], 'b-ahr': [62.6, 59] }; bot.trades.forEach(t => { if (h[t.id]) [t.half, t.stop0] = h[t.id]; });
  bot.trades.push({ id: 'nq-0212', sym: 'NQ', name: 'נאסד״ק 100', side: 'short', hz: 'day', kind: 'closed', entry: 27380, stop: 27470, target: 27230, exit: 27470, how: 'סטופ', date: '2.12', openedAt: Date.UTC(2026, 11, 2, 16) / 1000, closedAt: Date.UTC(2026, 11, 2, 17, 30) / 1000 });
}
// סטופ מקורי של העסקאות הישנות, כדי לחשב תוצאה ב-R
const S0 = { 'b-sn': 232.6, 'b-dltr': 140.9, 'b-box': 46.6, 'b-elvn': 49.4, 'b-mwh': 27.6, 'b-mdb': 299, 'b-tenb': 50.7 };
bot.trades.forEach(t => { if (!t.stop0 && S0[t.id]) t.stop0 = S0[t.id]; });
const active = () => bot.trades.filter(t => t.kind === 'open' || t.kind === 'pending');

// ---- מחירים ונרות
const quick = new Set([...CORE, 'VIX', 'DXY', 'CL', 'NVDA', 'TSLA', 'COIN', 'MSTR', 'BITX', 'SPY', ...active().map(t => t.sym), ...movers.slice(0, 30)]);
// כל מניות ה-S&P 500, כדי שלכל עסקה יהיה גרף
let SP = readJ(OUT + '/sp500.json', []);
if (full) try { const r = await fetch('https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv', { signal: AbortSignal.timeout(12000) }); if (r.ok) { const l = (await r.text()).split('\n').slice(1).map(x => x.split(',')[0].trim()).filter(x => /^[A-Z.]{1,6}$/.test(x)); if (l.length > 300) { SP = l; writeFileSync(OUT + '/sp500.json', JSON.stringify(l)); } } } catch (e) { console.log(e.message); }
const all = full ? new Set([...quick, ...Object.keys(MAP), ...MAIN, ...MORE, ...SP, ...OTC.map(o => o[0]), ...PERF.map(p => p[0])]) : quick;
await pool(all, 8, async s => {
  const d = await bars(s, '1d', full || s === 'SPY' ? '2y' : '1y', true); if (!d) return; raw[s] = d;
  const last = Number.isFinite(d.last) ? d.last : d.b.at(-1)[4]; live.quotes[s] = { p: rnd(last), prev: d.b.at(-2)[4] };
  const f = `${OUT}/b/${s}.json`, o = readJ(f, {}); o.at = now; o.D = cut(d.b).slice(-180);
  if (CORE.includes(s) || (full && (MAIN.includes(s) || MAP[s])) || active().some(t => t.sym === s) || (movers.includes(s) && !o['15'])) {
    const a = await bars(s, '15m', CORE.includes(s) ? '1mo' : '5d'), h = await bars(s, '60m', '1mo'); if (a) { o['15'] = a.b.slice(-300); raw[s].m15 = a.b; } if (h) o['60'] = h.b.slice(-220);
    if (CORE.includes(s)) { const m = await bars(s, '5m', '2d'); if (m) o['5'] = m.b.slice(-300); }
  }
  writeFileSync(f, JSON.stringify(o));
  if (CORE.includes(s)) { live.bars[s + '|D'] = o.D.slice(-90); for (const k of ['15', '60']) if (o[k]) live.bars[s + '|' + k] = o[k].slice(-160); }
});
const okN = Object.keys(live.quotes).length; console.log('quotes', okN, 'of', all.size, 'full', full, 'movers', up.length, dn.length, act.length);
if (okN < 8) { console.log('too little data, keeping previous'); process.exit(1); }
const prevLive = readJ(OUT + '/live.json', {});
if (full) { live.perf = PERF.filter(([s]) => raw[s]).map(([s, n]) => { const b = raw[s].b, c = live.quotes[s].p; const wk = [...b].reverse().find(x => { const d = new Date(x[0] * 1000), mon = new Date(); mon.setUTCHours(0, 0, 0, 0); mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7)); return d < mon; }); return [s, n, +((c / b.at(-2)[4] - 1) * 100).toFixed(2), wk ? +((c / wk[4] - 1) * 100).toFixed(2) : 0]; }); writeFileSync(OUT + '/full.json', JSON.stringify({ at: now })); }
else live.perf = prevLive.perf || [];
live.otc = full ? OTC.filter(([s]) => raw[s]).map(([s, n]) => { const b = raw[s].b.slice(-20), q = live.quotes[s]; return [s, n, q.p, +((q.p / q.prev - 1) * 100).toFixed(2), Math.round(b.reduce((a, x) => a + x[4] * x[5], 0) / b.length), String(raw[s].exch || '').replace(/^OTC Markets ?/i, '')]; }).sort((a, b) => b[4] - a[4]) : prevLive.otc || [];
if (full) console.log('otc', live.otc.length, OTC.filter(([s]) => !raw[s]).map(x => x[0]).join(','), JSON.stringify(live.otc.slice(0, 3)));
live.movers = up.length ? { at: `${il(now).dm} · ${String(Math.floor(il(now).m / 60)).padStart(2, '0')}:${String(il(now).m % 60).padStart(2, '0')}`, up, dn, act } : prevLive.movers || null;
live.at = now; live.quotes = { ...Object.fromEntries(Object.entries(prevLive.quotes || {}).filter(([s]) => active().some(t => t.sym === s))), ...live.quotes };

// ---- הבוט: חוזים
const FN = { NQ: ['נאסד״ק 100', 'OANDA:NAS100USD', .25], GC: ['זהב', 'OANDA:XAUUSD', .1] };
const tick = (v, k) => +(Math.round(v / k) * k).toFixed(2);
bot.state = {};
for (const s of ['NQ', 'GC']) {
  const m = raw[s]?.m15, d = raw[s]?.b; if (!m || !d) { continue; }
  const closed = m.filter(x => x[0] % 900 === 0 && x[0] + 900 <= now), today = il(now), dClosed = cut(d).filter(x => il(x[0] + 43200).d < today.d), dir = trend(dClosed);
  const from = bot.lastT[s] || closed.at(-2)[0], paused = !!(bot.bt?.[s] && bot.bt[s].n >= 6 && bot.bt[s].avg < -.25); // מפסיד בבדיקת העבר: לא שולח רעיונות חדשים
  for (let i = 0; i < closed.length; i++) {
    const b = closed[i]; if (b[0] <= from) continue;
    const cur = active().find(t => t.sym === s && t.hz === 'day');
    if (cur) step(cur, b, true);
    else if (dir !== 'mixed' && !paused && !bot.trades.some(t => t.sym === s && t.hz === 'day' && il(t.createdAt || t.openedAt).d === il(b[0]).d)) {
      const x = setup(closed, i, dir); // לא נכנסים בדיעבד: רק אם השבירה קרתה עכשיו
      if (x && now - b[0] < 3600) { const k = FN[s][2]; bot.trades.unshift({ id: `${s.toLowerCase()}-${b[0]}`, sym: s, tv: FN[s][1], name: FN[s][0], side: x.side, hz: 'day', kind: 'pending', entry: tick(x.entry, k), stop: tick(x.stop, k), stop0: tick(x.stop, k), target: tick(x.target, k), date: il(b[0]).dm, createdAt: b[0], note: `המחיר ${x.side === 'long' ? 'ירד מתחת ל' : 'עלה מעל '}${x.level} (${rnd(x.lv)}), חזר ושבר מבנה ${x.side === 'long' ? 'למעלה' : 'למטה'} ב-${rnd(x.brk)}. הכניסה בתיקון של 62%.` }); }
    }
  }
  bot.lastT[s] = closed.at(-1)[0];
  const day = closed.filter(x => il(x[0]).d === today.d), H = Math.max(...day.map(x => x[2])), L = Math.min(...day.map(x => x[3])), w = WIN.find(w => today.m >= w[0] && today.m < w[1]), nx = WIN.find(w => today.m < w[0]);
  bot.state[s] = { trend: dir, paused, hi: isFinite(H) ? H : null, lo: isFinite(L) ? L : null, win: w ? w[2] : null, next: nx ? `${nx[2]} ${String(Math.floor(nx[0] / 60)).padStart(2, '0')}:${String(nx[0] % 60).padStart(2, '0')}` : null };
}
if (full || !bot.bt) { bot.bt = {}; for (const s of ['NQ', 'GC']) { const m = await bars(s, '15m', '60d'); if (m && raw[s]) bot.bt[s] = { ...backtest(m.b.filter(x => x[0] % 900 === 0), cut(raw[s].b)), days: 60 }; } }

// ---- הבוט: מניות. מחיר נוכחי בכל ריצה, ונר יומי מלא בסוף היום
const ilN = il(now), wd = new Date(now * 1000).getUTCDay();
for (const t of active().filter(t => t.hz === 'swing')) {
  const q = live.quotes[t.sym], d = raw[t.sym]?.b; if (!q || !d) continue;
  for (const b of d) { const end = b[0] + 7 * 3600; if (end > (t.chk || now) && end < now) { if (b[0] > (t.openedAt || t.createdAt)) step(t, b.slice(0, 5), false); } }
  t.chk = now; if (d.at(-1)[0] + 7 * 3600 > now && now > d.at(-1)[0]) step(t, [now, q.p, q.p, q.p, q.p], false);
}
if (full && ilN.m >= 1395 && wd >= 1 && wd <= 5 && bot.swingDay !== ilN.d && raw.SPY) {
  bot.swingDay = ilN.d; const sp = raw.SPY.b, av = n => sp.slice(-n).reduce((a, x) => a + x[4], 0) / n; bot.bull = sp.at(-1)[4] > av(50) && sp.at(-1)[4] > av(200);
  if (bot.bull) { const c = []; for (const s of [...MAIN, ...MORE]) { if (['SPY', 'QQQ', 'BITX', 'IBIT'].includes(s) || !raw[s] || active().some(t => t.sym === s)) continue; if (now - raw[s].b.at(-1)[0] > 86400) continue; const x = swing(raw[s].b); if (x) c.push([s, x]); }
    c.sort((a, b) => b[1].vol - a[1].vol).slice(0, Math.max(0, Math.min(2, 5 - active().filter(t => t.hz === 'swing').length))).forEach(([s, x]) => bot.trades.unshift({ id: `${s.toLowerCase()}-${now}`, sym: s, tv: s, name: raw[s].name || s, side: 'long', hz: 'swing', kind: 'pending', entry: rnd(x.entry), stop: rnd(x.stop), stop0: rnd(x.stop), target: rnd(x.target), date: ilN.dm, createdAt: now, note: `פריצה של שיא 40 הימים בנפח פי ${x.vol.toFixed(1)}. הכניסה בחזרה לרמה שנפרצה.` })); }
}
bot.trades = [...active(), ...bot.trades.filter(t => t.kind === 'closed' || t.kind === 'cancelled').sort((a, b) => b.closedAt - a.closedAt).slice(0, 60)];
bot.trades.forEach(t => { const q = live.quotes[t.sym]; if (q) { t.last = q.p; t.prev = q.prev; } if (t.kind === 'closed') t.r = +R(t).toFixed(2); });
bot.at = now;
writeFileSync(OUT + '/bot.json', JSON.stringify(bot)); writeFileSync(OUT + '/live.json', JSON.stringify(live));
console.log('bot', JSON.stringify(bot.state), JSON.stringify(bot.bt), active().map(t => t.sym + ' ' + t.kind).join(', '));
