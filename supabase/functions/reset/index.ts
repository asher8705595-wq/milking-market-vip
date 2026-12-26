// @ts-nocheck
// איפוס סיסמה באישור מנהל. שתי פעולות: ask (בקשה) ו-set (בדיקת אישור, ואז שמירת הסיסמה החדשה).
import { createClient } from 'npm:@supabase/supabase-js@2';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const say = (o, status = 200) => Response.json(o, { status, headers: cors });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const hash = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));
    const db = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
    if (b.do === 'ask') {
      const email = String(b.email || '').trim().toLowerCase();
      if (email.length > 200 || !/^\S+@\S+\.\S+$/.test(email)) return say({ error: 'email' }, 400);
      const hour = new Date(Date.now() - 36e5).toISOString();
      const all = await db.from('reset_requests').select('id', { count: 'exact', head: true }).gt('created_at', hour);
      if (all.error) throw all.error;
      if (all.count >= 30) return say({ error: 'busy' }, 429);
      const secret = hex(crypto.getRandomValues(new Uint8Array(32))), code = String(1000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9000);
      let id = crypto.randomUUID();
      const { data: p, error } = await db.from('profiles').select('id,name,role').ilike('email', email.replace(/([\\%_])/g, '\\$1')).limit(1).maybeSingle();
      if (error) throw error;
      // מייל שלא רשום מקבל אותה תשובה בדיוק, כדי שלא יהיה אפשר לבדוק מי חבר
      if (p && p.role !== 'admin') {
        const mine = await db.from('reset_requests').select('id', { count: 'exact', head: true }).eq('user_id', p.id).gt('created_at', hour);
        if (!mine.error && mine.count < 4) {
          await db.from('reset_requests').update({ status: 'no' }).eq('user_id', p.id).eq('status', 'wait');
          const ins = await db.from('reset_requests').insert({ id, user_id: p.id, secret_hash: await hash(secret), code });
          if (ins.error) throw ins.error;
          await db.from('push_queue').insert({ key: 'r:' + id, audience: 'admin', title: 'בקשה לאיפוס סיסמה', body: (p.name || 'חבר') + ' מחכה לאישור שלך. אזור אישי, החברים שלך.', url: '#me' });
        }
      }
      return say({ id, secret, code });
    }
    if (b.do === 'set') {
      const id = String(b.id || ''), secret = String(b.secret || '');
      if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{64}$/.test(secret)) return say({ status: 'wait' });
      const { data: r, error } = await db.from('reset_requests').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!r || r.secret_hash !== await hash(secret)) return say({ status: 'wait' });
      if (Date.now() - Date.parse(r.created_at) > 72e5 || r.tries >= 5 || r.status === 'no') return say({ status: 'no' });
      if (r.status !== 'ok') return say({ status: r.status });
      if (b.password === undefined) return say({ status: 'ok' });
      const pw = String(b.password);
      if (pw.length < 6 || pw.length > 72) return say({ error: 'password' }, 400);
      // תופסים את הבקשה לפני השינוי, כדי שתעבוד פעם אחת בלבד
      const got = await db.from('reset_requests').update({ status: 'done' }).eq('id', id).eq('status', 'ok').select('user_id');
      if (got.error) throw got.error;
      if (!got.data.length) return say({ status: 'done' });
      const up = await db.auth.admin.updateUserById(got.data[0].user_id, { password: pw });
      if (up.error) { await db.from('reset_requests').update({ status: 'ok' }).eq('id', id); console.log('update', up.error.message); return say({ error: 'save', why: /weak|password/i.test(up.error.message) ? 'weak' : '' }, 400); }
      return say({ status: 'done' });
    }
    return say({ error: 'bad' }, 400);
  } catch (e) { console.log('error', JSON.stringify(e), String(e)); return say({ error: 'failed' }, 500); }
});
