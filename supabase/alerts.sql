-- התראות מחיר: כל חבר רואה ומנהל רק את שלו. בטוח להריץ שוב.
create table if not exists public.price_alerts (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  sym text not null check (sym ~ '^[A-Z0-9.-]{1,10}$'),
  price numeric not null check (price > 0 and price < 100000000),
  dir text not null check (dir in ('up','down')),
  created_at timestamptz not null default now(),
  hit_at timestamptz,
  hit_price numeric
);
create index if not exists price_alerts_open on public.price_alerts (sym) where hit_at is null;
create index if not exists price_alerts_user on public.price_alerts (user_id);
alter table public.price_alerts enable row level security;
revoke all on public.price_alerts from anon, authenticated;
grant select, insert, delete on public.price_alerts to authenticated;
drop policy if exists "alerts: own" on public.price_alerts;
create policy "alerts: own" on public.price_alerts for select to authenticated using (user_id = auth.uid());
drop policy if exists "alerts: add own" on public.price_alerts;
create policy "alerts: add own" on public.price_alerts for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "alerts: remove own" on public.price_alerts;
create policy "alerts: remove own" on public.price_alerts for delete to authenticated using (user_id = auth.uid());

-- עד 20 התראות פעילות לחבר. את רגע הפגיעה רק השרת כותב.
create or replace function public.alert_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.hit_at := null; new.hit_price := null; new.created_at := now();
  perform pg_advisory_xact_lock(hashtext('alerts:' || new.user_id));
  if (select count(*) from public.price_alerts where user_id = new.user_id and hit_at is null) >= 20 then raise exception 'too many alerts'; end if;
  delete from public.price_alerts where user_id = new.user_id and hit_at < now() - interval '30 days';
  return new;
end $$;
drop trigger if exists alert_before on public.price_alerts;
create trigger alert_before before insert on public.price_alerts for each row execute function public.alert_before();

-- רק שמות המניות שמחכות להתראה, בלי מי ובלי מחיר, כדי שהשרת ידע לאילו מניות להביא מחיר
create or replace function public.alert_symbols() returns text[]
language sql security definer stable set search_path = public as $$
  select coalesce(array_agg(s), '{}') from (select sym s from public.price_alerts where hit_at is null group by sym order by count(*) desc, sym limit 80) x $$;
revoke execute on function public.alert_symbols() from public;
grant execute on function public.alert_symbols() to anon, authenticated;
