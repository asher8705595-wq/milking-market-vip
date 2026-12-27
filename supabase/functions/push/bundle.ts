// @ts-nocheck
// נוצר מ-index.ts ומ-push.js. קובץ אחד לעורך של Supabase
// שליחת ההתראות לטלפונים. הקריאה לכתובת לא מקבלת תוכן: היא רק שולחת את מה שכבר מחכה בתור במסד.
// המפתחות נוצרים כאן בפעם הראשונה ונשמרים בטבלה שרק השרת קורא.
import { createClient } from 'npm:@supabase/supabase-js@2';

// Web Push: הצפנה (RFC 8291) וחתימת VAPID (RFC 8292), רק עם WebCrypto
const enc = new TextEncoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hkdf = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));

async function newKeys() {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', k.privateKey);
  return { pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)), jwk: { kty, crv, x, y, d } };
}
async function vapid(endpoint, keys) {
  const key = await crypto.subtle.importKey('jwk', keys.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const t = b64(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' + b64(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://asher8705595-wq.github.io/milking-market-vip/' })));
  return `vapid t=${t}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(t)))}, k=${keys.pub}`;
}
async function encrypt(text, p256dh, auth) {
  const ua = unb(p256dh), P = { name: 'ECDH', namedCurve: 'P-256' };
  const me = await crypto.subtle.generateKey(P, true, ['deriveBits']), pub = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey));
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, P, false, []) }, me.privateKey, 256));
  const ikm = await hkdf(unb(auth), secret, cat(enc.encode('WebPush: info\0'), ua, pub), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, ct);
}
// אירועי הבוט מהשעתיים האחרונות. המפתח הייחודי מונע שליחה כפולה.
function botEvents(j, now) {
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
function alertHits(rows, live, now) {
  const q = live && live.quotes; if (!q || !live.at || now - live.at * 1000 > 18e5) return [];
  return rows.map(a => ({ a, p: q[a.sym] && Number(q[a.sym].p) })).filter(({ a, p }) => p > 0 && live.at * 1000 >= Date.parse(a.created_at) && (a.dir === 'up' ? p >= Number(a.price) : p <= Number(a.price)));
}
const alertMsg = (a, p) => { const n = { NQ: 'נאסד״ק 100', GC: 'זהב', ES: 'S&P 500', BTC: 'ביטקוין' }[a.sym] || a.sym, f = v => Number(v).toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 4 : 2 }); return { key: `a:${a.id}`, audience: 'one', user_id: a.user_id, title: `${a.dir === 'up' ? '📈' : '📉'} ${n} ${a.dir === 'up' ? 'עלה מעל' : 'ירד מתחת'} ${f(a.price)}`, body: `המחיר עכשיו ${f(p)} · התראת מחיר שהגדרת`, url: `#charts:${a.sym}` }; };

const BOT = 'https://raw.githubusercontent.com/asher8705595-wq/milking-market-vip/live/bot.json';
const LIVE = BOT.replace('bot.json', 'live.json');
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const out = { queued: 0, sent: 0, failed: 0 };
  try {
    let { data: keys, error: ke } = await db.from('push_keys').select('pub,jwk').eq('id', 1).maybeSingle();
    if (ke) throw ke;
    if (!keys) {
      await db.from('push_keys').upsert({ id: 1, ...(await newKeys()) }, { onConflict: 'id', ignoreDuplicates: true });
      keys = (await db.from('push_keys').select('pub,jwk').eq('id', 1).single()).data;
    }
    try {
      const r = await fetch(BOT + '?t=' + Date.now());
      const ev = r.ok ? botEvents(await r.json(), Date.now()) : [];
      if (ev.length) await db.from('push_queue').upsert(ev, { onConflict: 'key', ignoreDuplicates: true });
    } catch (e) { console.log('bot', String(e)); }
    try {
      const { data: al, error: ae } = await db.from('price_alerts').select('id,user_id,sym,price,dir,created_at').is('hit_at', null).limit(5000);
      if (ae) throw ae;
      if (al!.length) {
        const r = await fetch(LIVE + '?t=' + Date.now());
        for (const { a, p } of r.ok ? alertHits(al!, await r.json(), Date.now()) : []) {
          const { error: qe } = await db.from('push_queue').upsert(alertMsg(a, p), { onConflict: 'key', ignoreDuplicates: true });
          if (!qe) await db.from('price_alerts').update({ hit_at: new Date().toISOString(), hit_price: p }).eq('id', a.id).is('hit_at', null);
        }
      }
    } catch (e) { console.log('alerts', JSON.stringify(e), String(e)); }
    const { data: jobs, error } = await db.from('push_queue').update({ sent_at: new Date().toISOString() })
      .is('sent_at', null).gt('created_at', new Date(Date.now() - 36e5).toISOString()).select('*');
    if (error) throw error;
    out.queued = jobs!.length;
    if (jobs!.length) {
      const { data: subs } = await db.from('push_subs').select('id,user_id,endpoint,p256dh,auth,trades,bot,profiles(vip,role)').limit(5000);
      const todo: [any, any][] = [];
      for (const j of jobs!) for (const s of (subs || []) as any[]) {
        const admin = s.profiles?.role === 'admin', vip = admin || s.profiles?.vip;
        if (j.audience === 'one' ? s.user_id === j.user_id : j.audience === 'admin' ? admin : j.audience === 'vip' ? vip && s.bot : s.trades) todo.push([j, s]);
      }
      const dead: number[] = [];
      for (let i = 0; i < todo.length; i += 40) await Promise.all(todo.slice(i, i + 40).map(async ([j, s]) => {
        try {
          const body = await encrypt(JSON.stringify({ title: j.title, body: j.body, url: j.url, tag: j.key }), s.p256dh, s.auth);
          const r = await fetch(s.endpoint, { method: 'POST', redirect: 'manual', body, headers: { Authorization: await vapid(s.endpoint, keys!), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' } });
          await r.body?.cancel();
          if (r.ok) out.sent++; else { out.failed++; if (r.status === 404 || r.status === 410) dead.push(s.id); else console.log('push', r.status); }
        } catch (e) { out.failed++; console.log('push', String(e)); }
      }));
      if (dead.length) await db.from('push_subs').delete().in('id', dead);
    }
    return Response.json(out, { headers: cors });
  } catch (e) {
    console.log('error', JSON.stringify(e), String(e));
    return Response.json({ error: 'failed' }, { status: 500, headers: cors });
  }
});
