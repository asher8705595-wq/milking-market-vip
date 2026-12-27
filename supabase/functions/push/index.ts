// שליחת ההתראות לטלפונים. הקריאה לכתובת לא מקבלת תוכן: היא רק שולחת את מה שכבר מחכה בתור במסד.
// המפתחות נוצרים כאן בפעם הראשונה ונשמרים בטבלה שרק השרת קורא.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { encrypt, vapid, newKeys, botEvents, alertHits, alertMsg } from './push.js';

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
