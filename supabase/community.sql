-- קהילה: כניסה ראשונה, רצף למידה, תגובות על עסקאות והתראות לטלפון. בטוח להריץ שוב.

-- 1. מתחיל או מנוסה, והתקדמות בלימוד. כל חבר רואה רק את שלו, המנהל רואה את כולם.
alter table public.profiles add column if not exists level text;
alter table public.profiles add column if not exists learn jsonb;
do $$ begin
  alter table public.profiles add constraint profiles_level_ok check (level in ('new','pro'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.profiles add constraint profiles_learn_size check (learn is null or pg_column_size(learn) < 20000);
exception when duplicate_object then null; end $$;
grant update (level, learn) on public.profiles to authenticated;

create or replace function public.admin_members() returns json
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'name', name, 'level', level,
    'vip', vip, 'admin', role = 'admin', 'at', created_at) order by created_at desc) from public.profiles), '[]'::json);
end $$;
revoke execute on function public.admin_members() from public, anon;
grant execute on function public.admin_members() to authenticated;

-- 2. כפתורי תגובה ושאלות על עסקאות המנהל
create table if not exists public.trade_reactions (
  trade_id uuid not null references public.trades(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('fire','like','follow')),
  created_at timestamptz not null default now(),
  primary key (trade_id, user_id, kind)
);
alter table public.trade_reactions enable row level security;
drop policy if exists "reactions: read" on public.trade_reactions;
create policy "reactions: read" on public.trade_reactions for select to authenticated using (true);
drop policy if exists "reactions: add own" on public.trade_reactions;
create policy "reactions: add own" on public.trade_reactions for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "reactions: remove own" on public.trade_reactions;
create policy "reactions: remove own" on public.trade_reactions for delete to authenticated using (user_id = auth.uid());

create table if not exists public.trade_comments (
  id bigint generated always as identity primary key,
  trade_id uuid not null references public.trades(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  author text,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists trade_comments_trade on public.trade_comments (trade_id, created_at);
alter table public.trade_comments enable row level security;
drop policy if exists "comments: read" on public.trade_comments;
create policy "comments: read" on public.trade_comments for select to authenticated using (true);
drop policy if exists "comments: add own" on public.trade_comments;
create policy "comments: add own" on public.trade_comments for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "comments: delete own or admin" on public.trade_comments;
create policy "comments: delete own or admin" on public.trade_comments for delete to authenticated using (user_id = auth.uid() or public.is_admin());

-- 3. התראות: המכשירים הרשומים, התור והמפתחות. את התור והמפתחות רק השרת קורא.
create table if not exists public.push_subs (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) < 1000 and endpoint ~ '^https://(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  trades boolean not null default true,
  bot boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "push: own" on public.push_subs;
create policy "push: own" on public.push_subs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.push_queue (
  id bigint generated always as identity primary key,
  key text not null unique,
  audience text not null check (audience in ('all','vip','admin')),
  title text not null,
  body text not null,
  url text not null default '#trades',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
-- התראה אישית: רק למכשירים של חבר אחד
alter table public.push_queue add column if not exists user_id uuid references public.profiles(id) on delete cascade;
alter table public.push_queue drop constraint if exists push_queue_audience_check;
alter table public.push_queue add constraint push_queue_audience_check check (audience in ('all','vip','admin') or (audience = 'one' and user_id is not null));
alter table public.push_queue enable row level security;
revoke all on public.push_queue from anon, authenticated;

create table if not exists public.push_keys (
  id int primary key default 1 check (id = 1),
  pub text not null,
  jwk jsonb not null
);
alter table public.push_keys enable row level security;
revoke all on public.push_keys from anon, authenticated;

create or replace function public.push_public_key() returns text
language sql security definer stable set search_path = public as $$ select pub from public.push_keys where id = 1 $$;
revoke execute on function public.push_public_key() from public, anon;
grant execute on function public.push_public_key() to authenticated;

-- מכשיר שעבר לחשבון אחר נרשם מחדש על שם מי שמחובר בו עכשיו
create or replace function public.push_register(e text, k text, a text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'login'; end if;
  delete from public.push_subs where endpoint = e and user_id <> auth.uid();
  insert into public.push_subs (user_id, endpoint, p256dh, auth) values (auth.uid(), e, k, a)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth;
  insert into public.push_queue (key, audience, user_id, title, body, url)
  values ('hi:' || auth.uid() || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 'one', auth.uid(), 'ההתראות פועלות 🔔', 'מעכשיו נודיע לך כאן על עסקאות חדשות.', '#trades')
  on conflict (key) do nothing;
end $$;
revoke execute on function public.push_register(text, text, text) from public, anon;
grant execute on function public.push_register(text, text, text) to authenticated;

create or replace function public.trade_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare s text; pct numeric;
begin
  if new.src <> 'mine' then return new; end if;
  s := case when new.side = 'short' then 'שורט' else 'לונג' end;
  if tg_op = 'INSERT' and new.kind <> 'closed' then
    insert into public.push_queue (key, audience, title, body) values ('t:' || new.id || ':new', 'all',
      'עסקה חדשה: ' || new.sym || ' ' || s,
      'כניסה ' || trim_scale(new.entry) || coalesce(' · סטופ ' || trim_scale(new.stop), '') || coalesce(' · יעד ' || trim_scale(new.target), '') || ' · לא המלצת השקעה')
    on conflict (key) do nothing;
  elsif tg_op = 'UPDATE' and new.kind = 'closed' and old.kind <> 'closed' then
    pct := round((new.exit / nullif(new.entry, 0) - 1) * 100 * case when new.side = 'short' then -1 else 1 end, 1);
    insert into public.push_queue (key, audience, title, body) values ('t:' || new.id || ':closed', 'all',
      'העסקה ב-' || new.sym || ' נסגרה' || coalesce(' · ' || case when pct > 0 then '+' else '' end || pct || '%', ''),
      coalesce('יציאה ב-' || trim_scale(new.exit), 'העסקה נסגרה') || coalesce(' · ' || new.how, ''))
    on conflict (key) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists trade_push on public.trades;
create trigger trade_push after insert or update on public.trades for each row execute function public.trade_push();

create or replace function public.comment_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.trade_comments where user_id = new.user_id and created_at > now() - interval '1 minute') >= 5 then
    raise exception 'too many comments';
  end if;
  new.author := coalesce((select name from public.profiles where id = new.user_id), 'חבר');
  new.created_at := now();
  return new;
end $$;
drop trigger if exists comment_before on public.trade_comments;
create trigger comment_before before insert on public.trade_comments for each row execute function public.comment_before();

create or replace function public.comment_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = new.user_id and role = 'admin') then
    insert into public.push_queue (key, audience, title, body)
    select 'c:' || new.id, 'admin', new.author || ' הגיב על ' || t.sym, left(new.body, 140) from public.trades t where t.id = new.trade_id
    on conflict (key) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists comment_push on public.trade_comments;
create trigger comment_push after insert on public.trade_comments for each row execute function public.comment_push();

do $$ begin
  alter publication supabase_realtime add table public.trade_reactions;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.trade_comments;
exception when duplicate_object then null; end $$;
