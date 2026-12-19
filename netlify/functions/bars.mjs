// נרות אמיתיים לכל סימבול (מניה, חוזה, מטבע, קריפטו) מ-Yahoo Finance, עם גיבוי מ-Stooq לגרף יומי/שבועי.
// כתובת: /api/bars?sym=NASDAQ:TTWO&tf=D   (tf: 5,15,60,240,D,W)

const MAP = {
  NQ: 'NQ=F', MNQ: 'NQ=F', NAS100: 'NQ=F', NAS100USD: 'NQ=F', US100: 'NQ=F', NDX: '^NDX',
  ES: 'ES=F', MES: 'ES=F', SPX500USD: 'ES=F', SPX: '^GSPC', SP500: 'ES=F',
  YM: 'YM=F', MYM: 'YM=F', US30USD: 'YM=F', RTY: 'RTY=F', M2K: 'RTY=F', US2000USD: 'RTY=F',
  GC: 'GC=F', MGC: 'GC=F', GOLD: 'GC=F', XAUUSD: 'GC=F', SI: 'SI=F', XAGUSD: 'SI=F', SILVER: 'SI=F',
  CL: 'CL=F', MCL: 'CL=F', WTICOUSD: 'CL=F', OIL: 'CL=F', BCOUSD: 'BZ=F', BRENT: 'BZ=F',
  NG: 'NG=F', NATGASUSD: 'NG=F', HG: 'HG=F', XCUUSD: 'HG=F',
  DXY: 'DX-Y.NYB', VIX: '^VIX', US10Y: '^TNX',
  BTC: 'BTC-USD', BTCUSD: 'BTC-USD', ETH: 'ETH-USD', ETHUSD: 'ETH-USD', SOL: 'SOL-USD', SOLUSD: 'SOL-USD',
  XRP: 'XRP-USD', XRPUSD: 'XRP-USD', DOGE: 'DOGE-USD', DOGEUSD: 'DOGE-USD',
};
const STOOQ = { 'NQ=F': 'nq.f', 'ES=F': 'es.f', 'YM=F': 'ym.f', 'RTY=F': 'rty.f', 'GC=F': 'gc.f', 'SI=F': 'si.f', 'CL=F': 'cl.f', 'NG=F': 'ng.f', 'HG=F': 'hg.f', 'BTC-USD': 'btcusd', 'ETH-USD': 'ethusd' };
const TF = {
  '5': ['5m', '5d'], '15': ['15m', '1mo'], '60': ['60m', '3mo'], '240': ['60m', '1y'],
  D: ['1d', '2y'], W: ['1wk', '10y'],
};
const CUR = ['USD', 'EUR', 'GBP', 'JPY', 'ILS', 'AUD', 'CAD', 'CHF', 'NZD'];

function ysym(raw) {
  let s = String(raw || '').toUpperCase().trim();
  if (!/^[A-Z0-9:!._^=-]{1,30}$/.test(s)) return null;
  s = s.split(':').pop().replace(/1!$/, '');
  if (MAP[s]) return MAP[s];
  if (/^[A-Z]{6}$/.test(s) && CUR.includes(s.slice(0, 3)) && CUR.includes(s.slice(3))) return s + '=X';
  return s.replace(/\./g, '-');
}

const H = { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' };
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', accept: 'application/json' };

async function yahoo(sym, tf) {
  const [iv, range] = TF[tf];
  for (const host of ['query1', 'query2']) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${iv}&range=${range}&includePrePost=false`, { headers: UA });
      if (!r.ok) continue;
      const j = await r.json();
      const res = j && j.chart && j.chart.result && j.chart.result[0];
      if (!res || !res.timestamp) continue;
      const q = res.indicators.quote[0];
      const bars = [];
      res.timestamp.forEach((t, i) => {
        const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
        if ([o, h, l, c].every(v => typeof v === 'number' && isFinite(v))) bars.push([t, o, h, l, c]);
      });
      if (bars.length < 2) continue;
      const m = res.meta || {};
      return { bars, last: m.regularMarketPrice ?? bars[bars.length - 1][4], prev: m.chartPreviousClose ?? null, name: m.shortName || m.longName || null, cur: m.currency || null, src: 'Yahoo Finance' };
    } catch (e) { /* ננסה את השרת הבא */ }
  }
  return null;
}

async function stooq(sym, tf) {
  if (tf !== 'D' && tf !== 'W') return null;
  const s = STOOQ[sym] || (/^[A-Z.-]+$/.test(sym) ? sym.toLowerCase().replace(/-/g, '.') + '.us' : null);
  if (!s) return null;
  try {
    const r = await fetch(`https://stooq.com/q/d/l/?s=${encodeURIComponent(s)}&i=${tf === 'W' ? 'w' : 'd'}`);
    if (!r.ok) return null;
    const rows = (await r.text()).trim().split('\n').slice(1).map(l => l.split(','));
    const bars = rows.map(([d, o, h, l, c]) => [Math.floor(Date.parse(d + 'T00:00:00Z') / 1000), +o, +h, +l, +c]).filter(b => b.every(v => isFinite(v)));
    if (bars.length < 2) return null;
    return { bars: bars.slice(-500), last: bars[bars.length - 1][4], prev: bars[bars.length - 2][4], name: null, cur: null, src: 'Stooq' };
  } catch (e) { return null; }
}

function to4h(bars) {
  const out = [];
  for (const b of bars) {
    const k = Math.floor(b[0] / 14400) * 14400, o = out[out.length - 1];
    if (o && o[0] === k) { o[2] = Math.max(o[2], b[2]); o[3] = Math.min(o[3], b[3]); o[4] = b[4]; }
    else out.push([k, b[1], b[2], b[3], b[4]]);
  }
  return out;
}

export default async (req) => {
  const u = new URL(req.url);
  const tf = TF[u.searchParams.get('tf')] ? u.searchParams.get('tf') : 'D';
  const sym = ysym(u.searchParams.get('sym'));
  if (!sym) return new Response(JSON.stringify({ error: 'bad symbol' }), { status: 400, headers: H });
  let d = await yahoo(sym, tf);
  if (!d) d = await stooq(sym, tf);
  if (!d) return new Response(JSON.stringify({ error: 'no data', sym }), { status: 404, headers: { ...H, 'cache-control': 'public, max-age=60' } });
  if (tf === '240') d.bars = to4h(d.bars);
  d.bars = d.bars.slice(-600).map(b => b.map((v, i) => i ? +v.toFixed(v < 10 ? 5 : 4) : v));
  const age = tf === 'D' || tf === 'W' ? 300 : 60;
  return new Response(JSON.stringify({ sym, tf, ...d }), { headers: { ...H, 'cache-control': `public, max-age=${age}` } });
};

export const config = { path: '/api/bars' };
