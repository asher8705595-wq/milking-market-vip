-- איפוס סיסמה באישור מנהל, למי שהמייל לא מגיע אליו. בטוח להריץ שוב.
-- הסוד נשאר רק במכשיר של החבר. המנהל מקליד את המספר שהחבר אומר לו, ולא רואה סיסמה או קישור.
create table if not exists public.reset_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  secret_hash text not null,
  code text not null,
  tries int not null default 0,
  status text not null default 'wait' check (status in ('wait','ok','done','no')),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid
);
create index if not exists reset_requests_user on public.reset_requests (user_id, created_at);
alter table public.reset_requests enable row level security;
revoke all on public.reset_requests from anon, authenticated;

create or replace function public.admin_resets() returns json
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  return coalesce((select json_agg(json_build_object('id', r.id, 'name', p.name, 'email', p.email, 'at', r.created_at) order by r.created_at desc)
    from public.reset_requests r join public.profiles p on p.id = r.user_id
    where r.status = 'wait' and r.tries < 5 and r.created_at > now() - interval '2 hours'), '[]'::json);
end $$;

-- מחזיר ok, bad (מספר לא נכון) או gone (הבקשה נגמרה)
create or replace function public.admin_reset_answer(rid uuid, num text, yes boolean) returns text
language plpgsql security definer set search_path = public as $$
declare r public.reset_requests;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select * into r from public.reset_requests where id = rid for update;
  if r.id is null or r.status <> 'wait' or r.tries >= 5 or r.created_at < now() - interval '2 hours' then return 'gone'; end if;
  if not yes then update public.reset_requests set status = 'no' where id = rid; return 'ok'; end if;
  if exists (select 1 from public.profiles where id = r.user_id and role = 'admin') then return 'gone'; end if;
  if r.code is distinct from btrim(num) then
    update public.reset_requests set tries = tries + 1 where id = rid; return 'bad';
  end if;
  update public.reset_requests set status = 'ok', approved_at = now(), approved_by = auth.uid() where id = rid;
  return 'ok';
end $$;
revoke execute on function public.admin_resets() from public, anon;
revoke execute on function public.admin_reset_answer(uuid, text, boolean) from public, anon;
grant execute on function public.admin_resets() to authenticated;
grant execute on function public.admin_reset_answer(uuid, text, boolean) to authenticated;
