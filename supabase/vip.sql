-- המנהל נותן או מוריד VIP לכל חבר, בלי תשלום. בטוח להריץ שוב.
create or replace function public.admin_set_vip(uid uuid, yes boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if not public.is_admin() then raise exception 'admins only'; end if;
  select vip into was from public.profiles where id = uid for update;
  if not found then raise exception 'no such member'; end if;
  update public.profiles set vip = coalesce(yes, false) where id = uid;
  if yes and not coalesce(was, false) then
    insert into public.push_queue (key, audience, user_id, title, body, url)
    values ('vip:' || uid || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 'one', uid, 'קיבלת VIP 💎', 'כל הקורסים והבוט פתוחים לך עכשיו.', '#academy')
    on conflict (key) do nothing;
  end if;
  return coalesce(yes, false);
end $$;
revoke execute on function public.admin_set_vip(uuid, boolean) from public, anon;
grant execute on function public.admin_set_vip(uuid, boolean) to authenticated;
