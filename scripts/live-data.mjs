// אוסף מחירים, נרות ומניות שזזות מ-Yahoo Finance וכותב live.json. רץ ב-GitHub Actions, בלי מפתחות.
import { readFileSync, writeFileSync } from 'node:fs';
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', accept: 'application/json' };
const MAP = { NQ: 'NQ=F', GC: 'GC=F', ES: 'ES=F', BTC: 'BTC-USD', VIX: '^VIX' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(path) {
  for (const h of ['query1', 'query2']) try {
    const r = await fetch(`https://${h}.finance.yahoo.com${path}`, { headers: UA, signal: AbortSignal.timeout(12000) });
    if (r.ok) return await r.json();
    console.log(h, r.status, path.slice(0, 60));
  } catch (e) { console.log(h, e.message); }
  return null;
}
async function bars(sym, iv, range, n) {
  const j = await get(`/v8/finance/chart/${encodeURIComponent(MAP[sym] || sym)}?interval=${iv}&range=${range}&includePrePost=false`);
  const res = j?.chart?.result?.[0]; if (!res?.timestamp) return null;
  const q = res.indicators.quote[0], out = [];
  res.timestamp.forEach((t, i) => { const b = [q.open[i], q.high[i], q.low[i], q.close[i]]; if (b.every(Number.isFinite)) out.push([t, ...b.map(v => +v.toFixed(v < 10 ? 4 : 2))]); });
  return out.length > 1 ? { b: out.slice(-n), last: res.meta?.regularMarketPrice } : null;
}
const syms = new Set(['NQ', 'GC', 'ES', 'BTC', 'VIX', 'NVDA', 'TSLA', 'MSTR', 'COIN']);
const addPos = p => (p || []).forEach(x => { if (x.kind !== 'closed' && /^[A-Z.]{1,6}$/.test(x.sym)) syms.add(x.sym); });
try { addPos(JSON.parse(readFileSync('index.html', 'utf8').match(/id="data">([\s\S]*?)<\/script>/)[1]).positions); } catch (e) { console.log(e.message); }
try { const r = await fetch('https://raw.githubusercontent.com/asher8705595-wq/milking-market-vip/data/app.json'); if (r.ok) addPos((await r.json()).positions); } catch (e) { console.log(e.message); }
const out = { at: 0, quotes: {}, bars: {}, movers: null };
for (const s of [...syms].slice(0, 40)) {
  const d = await bars(s, '1d', '6mo', 90);
  if (d) { const last = Number.isFinite(d.last) ? d.last : d.b.at(-1)[4]; out.quotes[s] = { p: last, prev: d.b.at(-2)[4] }; if (s !== 'VIX') out.bars[s + '|D'] = d.b; }
  if (['NQ', 'GC', 'ES', 'BTC'].includes(s)) for (const [tf, iv, r, n] of [['15', '15m', '5d', 160], ['60', '60m', '1mo', 200]]) { const x = await bars(s, iv, r, n); if (x) out.bars[s + '|' + tf] = x.b; }
  await sleep(150);
}
const scr = async id => { const j = await get(`/v1/finance/screener/predefined/saved?scrIds=${id}&count=25`); return (j?.finance?.result?.[0]?.quotes || []).filter(q => q.marketCap > 5e9 && Number.isFinite(q.regularMarketChangePercent)).slice(0, 8).map(q => [q.symbol, String(q.shortName || q.symbol).slice(0, 26), q.regularMarketPrice, +q.regularMarketChangePercent.toFixed(2)]); };
const [up, dn, act] = [await scr('day_gainers'), await scr('day_losers'), await scr('most_actives')];
out.at = Math.floor(Date.now() / 1000);
if (up.length) out.movers = { at: new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' · '), up, dn, act };
console.log('quotes', Object.keys(out.quotes).length, 'bars', Object.keys(out.bars).length, 'movers', up.length, dn.length, act.length);
if (Object.keys(out.quotes).length < 5) { console.log('too little data, keeping the previous file'); process.exit(1); }
writeFileSync(process.argv[2] || 'live.json', JSON.stringify(out));
