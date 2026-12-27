// Web Push: הצפנה (RFC 8291) וחתימת VAPID (RFC 8292), רק עם WebCrypto
const enc = new TextEncoder();
export const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hkdf = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));

export async function newKeys() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', k.privateKey);
  return { pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)), jwk: { kty, crv, x, y, d } };
}
export async function vapid(endpoint, keys) {
  const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const t = b64(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' + b64(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://asher8705595-wq.github.io/milking-market-vip/' })));
  return `vapid t=${t}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(t)))}, k=${keys.pub}`;
}
export async function encrypt(text, p256dh, auth) {
  const ua = unb(p256dh), P = { name: 'ECDH', namedCurve: 'P-256' };
  const me = await crypto.subtle.generateKey(P, true, ['deriveBits']), pub = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, P, false, []) }, me.privateKey, 256));
  const ikm = await hkdf(unb(auth), secret, cat(enc.encode('WebPush: info\0'), ua, pub), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, ct);
}
// אירועי הבוט מהשעתיים האחרונות. המפתח הייחודי מונע שליחה כפולה.
export function botEvents(j, now) {
  const N = { NQ: 'נאסד״ק 100', GC: 'זהב' }, f = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 }), fresh = t => t && now - t * 1000 < 72e5 && now - t * 1000 > -6e5, E = [];
  for (const t of (j && j.trades) || []) {
    if (!t || !t.id || !Number.isFinite(t.entry)) continue;
    const n = N[t.sym] || t.sym, w = t.side === 'short' ? 'מכירה' : 'קנייה', add = (k, title, body) => E.push({ key: `b:${t.id}:${k}`, audience: 'vip', title, body, url: '#bot' });
    if ((t.kind === 'pending' || t.kind === 'open') && fresh(t.createdAt)) add('new', `איתות חדש מהבוט: ${w} ${n}`, `כניסה ${f(t.entry)}${t.stop0 ?? t.stop ? ' · סטופ ' + f(t.stop0 ?? t.stop) : ''}${t.target ? ' · יעד ' + f(t.target) : ''} · לא המלצת השקעה`);
    if (t.kind === 'open' && fresh(t.openedAt)) add('open', `הבוט נכנס לעסקה: ${n}`, `${w} ב-${f(t.entry)} · לא המלצת השקעה`);
    if (t.kind === 'closed' && fresh(t.closedAt)) add('closed', `הבוט סגר עסקה: ${n}${Number.isFinite(t.r) ? ` · ${t.r > 0 ? '+' : ''}${t.r.toFixed(1)}R` : ''}`, `יציאה ב-${f(t.exit)}${t.how ? ' · ' + t.how : ''}`);
  }
  return E;
}
// אילו התראות מחיר נפגעו. מחיר ישן מחצי שעה לא נחשב.
export function alertHits(rows, live, now) {
  const q = live && live.quotes; if (!q || !live.at || now - live.at * 1000 > 18e5) return [];
  return rows.map(a => ({ a, p: q[a.sym] && Number(q[a.sym].p) })).filter(({ a, p }) => p > 0 && live.at * 1000 >= Date.parse(a.created_at) && (a.dir === 'up' ? p >= Number(a.price) : p <= Number(a.price)));
}
export const alertMsg = (a, p) => { const n = { NQ: 'נאסד״ק 100', GC: 'זהב', ES: 'S&P 500', BTC: 'ביטקוין' }[a.sym] || a.sym, f = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 4 : 2 }); return { key: `a:${a.id}`, audience: 'one', user_id: a.user_id, title: `${a.dir === 'up' ? '📈' : '📉'} ${n} ${a.dir === 'up' ? 'עלה מעל' : 'ירד מתחת'} ${f(a.price)}`, body: `המחיר עכשיו ${f(p)} · התראת מחיר שהגדרת`, url: `#charts:${a.sym}` }; };
