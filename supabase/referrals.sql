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
