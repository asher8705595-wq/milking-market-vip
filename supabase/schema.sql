-- חולבים את השוק · מבנה השרת (Supabase)
-- מריצים פעם אחת: Supabase > SQL Editor > New query > מדביקים הכול > Run

-- 1. פרופיל לכל חבר (נוצר אוטומטית בכניסה הראשונה)
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  name text,
  vip boolean not null default false,
  role text not null default 'member' check (role in ('member','admin')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, new.email, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;

create or replace function public.is_vip() returns boolean
language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and (vip or role = 'admin'))
$$;

-- 2. הודעות הצ'אט (כולל ניתוחים ועסקאות שהמנהל שולח)
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(id) on delete set null,
  author text,
  kind text not null default 'msg' check (kind in ('msg','an','trade','sys','day')),
  body jsonb not null,
  created_at timestamptz not null default now()
);

create or replace function public.set_author() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null then
    new.author := coalesce((select name from public.profiles where id = new.user_id), 'חבר');
  end if;
  return new;
end $$;

drop trigger if exists messages_author on public.messages;
create trigger messages_author before insert on public.messages
  for each row execute function public.set_author();

-- 3. עסקאות: של Asher (src = mine) ושל הבוט (src = bot)
create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  src text not null check (src in ('mine','bot')),
  kind text not null default 'open' check (kind in ('open','long','closed')),
  sym text not null,
  tv text,
  name text,
  side text not null default 'long' check (side in ('long','short')),
  date text,
  entry numeric not null,
  stop numeric,
  target numeric,
  last numeric,
  prev numeric,
  exit numeric,
  how text,
  note text,
  logo text,
  domain text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.trades add column if not exists logo text;
alter table public.trades add column if not exists domain text;

-- 4. היומן האישי של כל חבר
create table if not exists public.journal (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sym text not null,
  side text not null default 'long',
  entry numeric not null,
  stop numeric,
  target numeric,
  exit numeric,
  qty numeric,
  date date,
  mood text,
  note text,
  created_at timestamptz not null default now()
);

alter table public.journal add column if not exists qty numeric;

-- 5. תוכן שהמנהל מעדכן: חדשות, סקירה שבועית, רמות, שיעורים
create table if not exists public.content (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- הרשאות: כל אחד רואה רק את מה שמותר לו
alter table public.profiles enable row level security;
alter table public.messages enable row level security;
alter table public.trades enable row level security;
alter table public.journal enable row level security;
alter table public.content enable row level security;

drop policy if exists "profile: own or admin" on public.profiles;
create policy "profile: own or admin" on public.profiles for select using (id = auth.uid() or public.is_admin());
drop policy if exists "profile: update own" on public.profiles;
create policy "profile: update own" on public.profiles for update using (id = auth.uid() or public.is_admin());
-- חבר יכול לשנות רק את השם שלו. VIP ומנהל נקבעים רק בלוח הבקרה.
revoke update on public.profiles from authenticated;
grant update (name) on public.profiles to authenticated;

drop policy if exists "messages: read" on public.messages;
create policy "messages: read" on public.messages for select to authenticated using (true);
drop policy if exists "messages: write" on public.messages;
create policy "messages: write" on public.messages for insert to authenticated
  with check (user_id = auth.uid() and (kind = 'msg' or public.is_admin()));
drop policy if exists "messages: admin delete" on public.messages;
create policy "messages: admin delete" on public.messages for delete using (public.is_admin());

drop policy if exists "trades: vip read" on public.trades;
create policy "trades: vip read" on public.trades for select to authenticated using (true);
drop policy if exists "trades: admin write" on public.trades;
create policy "trades: admin write" on public.trades for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "journal: own" on public.journal;
create policy "journal: own" on public.journal for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "content: read" on public.content;
create policy "content: read" on public.content for select to authenticated using (true);
drop policy if exists "content: admin write" on public.content;
create policy "content: admin write" on public.content for all using (public.is_admin()) with check (public.is_admin());

-- צ'אט ועסקאות בזמן אמת
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.trades;
exception when duplicate_object then null; end $$;

-- מספר החברים: רק המנהל יכול לקרוא
create or replace function public.admin_stats() returns json
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'admins only';
  end if;
  return json_build_object(
    'members', (select count(*) from public.profiles),
    'vip', (select count(*) from public.profiles where vip),
    'today', (select count(*) from public.profiles where created_at >= date_trunc('day', now() at time zone 'Asia/Jerusalem') at time zone 'Asia/Jerusalem')
  );
end $$;
revoke execute on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

-- פניות פרטיות בין חבר למנהל
create table if not exists public.support (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  from_admin boolean not null default false,
  author text,
  body text not null check (char_length(body) <= 800),
  created_at timestamptz not null default now()
);
alter table public.support enable row level security;
drop policy if exists "support: own or admin read" on public.support;
create policy "support: own or admin read" on public.support for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "support: write" on public.support;
create policy "support: write" on public.support for insert to authenticated
  with check ((user_id = auth.uid() and not from_admin) or (public.is_admin() and from_admin));
create or replace function public.support_author() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.author := coalesce((select name from public.profiles where id = new.user_id), 'חבר');
  return new;
end $$;
drop trigger if exists support_author on public.support;
create trigger support_author before insert on public.support for each row execute function public.support_author();

-- חבר מביא חבר: קישור הזמנה אישי לכל חבר וספירת ההצטרפויות.
-- מריצים פעם אחת: Supabase > SQL Editor > New query > מדביקים הכול > Run. בטוח להריץ שוב.

alter table public.profiles add column if not exists ref_code text;
alter table public.profiles add column if not exists referred_by uuid references public.profiles(id) on delete set null;
update public.profiles set ref_code = substr(md5(id::text || random()::text), 1, 8) where ref_code is null;
alter table public.profiles alter column ref_code set default substr(md5(gen_random_uuid()::text), 1, 8);
create unique index if not exists profiles_ref_code_key on public.profiles (ref_code);

-- פרופיל חדש: שומר מי הזמין (לפי הקוד שבקישור)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := nullif(new.raw_user_meta_data->>'ref', ''); rid uuid;
begin
  if r is not null then
    select id into rid from public.profiles where ref_code = r or id::text = r limit 1;
  end if;
  insert into public.profiles (id, email, name, referred_by)
  values (new.id, new.email, split_part(new.email, '@', 1), rid)
  on conflict (id) do nothing;
  return new;
end $$;

-- למפרע: מי שנרשם דרך קישור לפני ההרצה הזו
update public.profiles p set referred_by = r.id
from auth.users u, public.profiles r
where u.id = p.id and p.referred_by is null and r.id <> p.id
  and nullif(u.raw_user_meta_data->>'ref', '') is not null
  and (r.ref_code = u.raw_user_meta_data->>'ref' or r.id::text = u.raw_user_meta_data->>'ref');

-- כל חבר רואה רק כמה הצטרפו דרכו (בלי שמות)
create or replace function public.my_referrals() returns json
language sql security definer stable set search_path = public as $$
  select json_build_object('total', count(*), 'vip', count(*) filter (where vip))
  from public.profiles where referred_by = auth.uid();
$$;
revoke execute on function public.my_referrals() from public, anon;
grant execute on function public.my_referrals() to authenticated;

-- רק המנהל: מביאי החברים המובילים
create or replace function public.admin_referrals() returns json
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  return coalesce((select json_agg(t) from (
    select r.name, count(*) as total, count(*) filter (where p.vip) as vip
    from public.profiles p join public.profiles r on r.id = p.referred_by
    group by r.id, r.name order by count(*) desc limit 30) t), '[]'::json);
end $$;
revoke execute on function public.admin_referrals() from public, anon;
grant execute on function public.admin_referrals() to authenticated;
