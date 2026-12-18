-- הקמה מלאה: טבלאות ואחריהן תוכן התחלתי. מריצים פעם אחת ב-SQL Editor.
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

-- תוכן התחלתי: העסקאות, החדשות, הסקירה השבועית והרמות מ-10.12
-- מריצים אחרי schema.sql

insert into public.content (key, value) values ('news', '[{"c": "aq", "ic": "FED", "title": "הפד העלה את הריבית ל-4.00%–4.25%", "text": "ההעלאה השנייה השנה, פה אחד 12 מול 0. התחזיות של חברי הוועדה מראות לפחות שתי העלאות נוספות ב-2027.", "src": "Reuters, Al Jazeera · 9.12"}, {"c": "co", "ic": "CPI", "title": "מדד המחירים: 3.7% בשנה, ליבה 2.9%", "text": "המדד ירד ב-0.1% בחודש בזכות הדלק, אבל הליבה עלתה 0.2%. בדיוק לפי התחזית.", "src": "CNBC, BLS · 10.12"}, {"c": "mi", "ic": "AVGO", "title": "Broadcom היכתה את התחזיות", "text": "הכנסות של 35.4 מיליארד דולר ברבעון, עלייה של 97%, ותחזית של 38.7 מיליארד לרבעון הבא.", "src": "Broadcom, Benzinga · 9.12"}, {"c": "co", "ic": "NVDA", "title": "Nvidia הגישה את הדוח הרבעוני באיחור", "text": "בדוח נחשפה חקירה של ה-SEC. המניה ב-127.5 דולר, ירידה של 18% מתחילת דצמבר.", "src": "CNBC, TradingView · 10.12"}, {"c": "co", "ic": "SPX", "title": "וול סטריט נפתחה בירידה", "text": "ה-S&P 500 ירד בפתיחה ב-0.7% והנאסד״ק ב-0.8%, אחרי שהאינפלציה חיזקה את ההימור על העלאות נוספות.", "src": "Reuters · 10.12"}]'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now();
insert into public.content (key, value) values ('week', '{"title": "סקירה שבועית · 7–10.12", "market": ["הפד העלה את הריבית ל-4.00%–4.25% ורמז על עוד העלאות ב-2027", "מדד המחירים לנובמבר: 3.7% בשנה, ליבה 2.9%, לפי הצפי", "Nvidia ירדה 18% מתחילת דצמבר; Broadcom היכתה תחזיות עם צמיחה של 97%", "הזהב עלה ביום הפד עד 3,881 וירד עד 3,747.8; נאסד״ק נדחה מ-27,058 ושבר את 26,330"], "next": [["ג׳ 15.12 · 15:30", "מדד מחירי היצרן (PPI)"], ["ד׳ 16.12 · 15:30", "מכירות קמעונאיות"], ["ה׳ 17.12", "החלטות ריבית: הבנק האירופי ובנק אנגליה"], ["ו׳ 18.12", "החלטת ריבית ביפן ופקיעת חוזים רבעונית"], ["השבוע", "דוחות: Oracle, Micron, Nike, Accenture"]], "trades": ["בוט: SN הגיעה ליעד (+2R); DLTR ו-BOX חצי ב-TP1 וחצי בכניסה (+0.5R כל אחת); MWH, COIN ו-ELVN בסטופ (−1R כל אחת)", "בוט: נפתחו AHR ו-AXTA בלונג ו-MDB בשורט", "העסקאות של Asher5690: TTWO ו-CHKP פתוחות, BITX בטווח ארוך"], "levels": {"gold": [["התנגדות", "3,826 / 3,881"], ["קו החזרה", "3,806"], ["תמיכה", "3,750"], ["אזור FVG", "3,700–3,730"]], "nq": [["התנגדות", "26,822 / 27,058"], ["קו החזרה", "26,640"], ["תמיכה", "26,330"], ["יעד", "26,208"]]}}'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now();
insert into public.content (key, value) values ('futures', '[{"id": "nq", "name": "נאסד״ק 100", "sym": "NQ / MNQ", "price": "26,375", "chg": -2.1, "note": "נדחה מ-27,031 אחרי מדד המחירים ושבר את 26,330", "levels": [["27,058", "שיא תגובת הפד"], ["26,822", "התנגדות"], ["26,640", "קו החזרה"], ["26,375", "עכשיו", 1], ["26,330", "שפל אחר הצהריים"], ["26,208", "יעד"]], "main": "השפל של 26,330 נשבר (עד 26,273). היעד הבא 26,208.", "alt": "חזרה מעל 26,640 מחזירה את 26,822."}, {"id": "gold", "name": "זהב", "sym": "GC", "price": "3,760.3", "chg": -2.6, "note": "ירד אחרי הפד והאינפלציה, נוגע בשפל של היום", "levels": [["3,881", "שיא תגובת הפד"], ["3,826", "התנגדות"], ["3,806", "קו החזרה"], ["3,760", "עכשיו", 1], ["3,750", "שפל היום"], ["3,700–3,730", "אזור FVG"]], "main": "סגירת שעה מתחת ל-3,750 פותחת את 3,740 ואת אזור ה-FVG ב-3,700–3,730.", "alt": "חזרה מעל 3,806 מחזירה את 3,826."}]'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now();
insert into public.content (key, value) values ('lessons', '[["01", "5 סימנים שאתה סוחר מתוך רגש"], ["03", "מה זה סטופ לוס? 3 דברים"], ["04", "4 טעויות שכל מתחיל עושה בגרף"], ["05", "מה זה FVG? בשלושה שלבים"], ["06", "מה זה נזילות בגרף?"], ["07", "תמיכה והתנגדות: 3 כללים"], ["08", "יומן מסחר: 4 דברים לרשום"], ["09", "שגרת בוקר של סוחר"], ["10", "מה זה יחס סיכוי-סיכון?"]]'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now();
insert into public.content (key, value) values ('tracks', '[{"t": "ICT מאפס", "d": "נזילות, FVG, שבירת מבנה, OTE", "c": "mi", "ic": "M6 4v16M6 8H4v6h2M12 6v14M12 10h-2v5h2M18 3v15M18 6h-2v7h2"}, {"t": "ICT על חוזים: NQ וזהב", "d": "איך הבוט קורא את החוזים, חלונות זמן, MNQ", "c": "aq", "ic": "M3 17l5-6 4 4 9-9"}, {"t": "וייקוף", "d": "ספרינג, SOS, LPS ושלבי השוק", "c": "go", "ic": "M3 18c3 0 3-8 6-8s3 5 6 5 3-9 6-9"}, {"t": "ניהול סיכונים", "d": "יחס 1:3, סטופ וגודל פוזיציה", "c": "co", "ic": "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"}, {"t": "פסיכולוגיה של מסחר", "d": "משמעת, פחד וחמדנות", "c": "bl", "ic": "M12 4a5 5 0 1 0 0 10a5 5 0 1 0 0-10M9 21h6M10 17h4"}]'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now();
insert into public.content (key, value) values ('spark', '{"gold": [3806.5, 3800, 3803.9, 3806.2, 3807.9, 3796.9, 3793.6, 3811.5, 3799.7, 3794, 3793, 3792.2, 3787.9, 3786.4, 3783.6, 3775.4, 3786.3, 3769.6, 3776.9, 3801.9, 3806.3, 3780.6, 3777.4, 3794.3, 3800.3, 3806.7, 3805.5, 3802.1, 3801.4, 3804, 3817.7, 3823.1, 3811.3, 3805.6, 3810.7, 3815.4, 3876.7, 3858.8, 3847.3, 3840, 3784.5, 3804.5, 3801.1, 3819, 3804.1, 3807.1, 3788.5, 3793.1, 3783.4, 3801.3, 3804.4, 3799.5, 3806.1, 3788.8, 3758.2, 3760.3], "nq": [26700.3, 26683.3, 26644.8, 26603, 26693.5, 26676.8, 26588, 26624.8, 26515.8, 26584.8, 26707, 26672.8, 26702.5, 26716, 26685.3, 26582.5, 26611.8, 26643.5, 26436, 26462, 26435.8, 26443, 26429, 26506, 26507, 26430.8, 26485.5, 26440.8, 26553.3, 26604, 26869.5, 26864, 26732.8, 26724.8, 26803.5, 26729.3, 26885.3, 26928, 27000, 26808, 26436.8, 26598, 26593.8, 26633, 26598.3, 26657.3, 26594.8, 26538.5, 26560.8, 26634.5, 26664.3, 26666.3, 26543.5, 26931, 26359, 26375]}'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now();
insert into public.content (key, value) values ('pending', '["BANC שורט 16.15", "FNB שורט 16.60", "BIIB לונג 276", "TENB לונג 53.40", "BAH לונג 92.50", "DG לונג 130.60"]'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now();

insert into public.trades (src, kind, sym, tv, name, side, date, entry, stop, target, last, prev, exit, how, note) values
('mine','open','TTWO','NASDAQ:TTWO','Take-Two','long','15.11',228,206,285,224.93,240.51,null,null,'כניסה ב-225 והוספה ב-231 (ממוצע 228). הסטופ קודם מ-183 ל-206.'),
('mine','open','CHKP','NASDAQ:CHKP','Check Point','long','27.11',166,145,null,172.35,175.39,null,null,'יעד פתוח.'),
('mine','long','BITX','CBOE:BITX','Bitcoin 2x ETF','long','27.11',9.59,null,null,5.8,6.51,null,null,'טווח ארוך, בלי סטופ. גודל פוזיציה קטן.'),
('mine','closed','RKLB','NASDAQ:RKLB','Rocket Lab','long','27.11',44,40,55,57.31,58.06,55,'יעד',null),
('mine','closed','NVTS','NASDAQ:NVTS','Navitas','long','1.12',8.15,7,null,7.02,7.33,7,'סטופ',null),
('bot','open','MDB','NASDAQ:MDB','MongoDB','short','10.12',276,299,207,261.01,270.65,null,null,'וייקוף SOW/LPSY · ציון 8/10'),
('bot','open','AHR','NYSE:AHR','American Healthcare REIT','long','10.12',60.8,59,66.2,60.85,61.1,null,null,'וייקוף SOS/LPS · ציון 7/10'),
('bot','open','AXTA','NYSE:AXTA','Axalta','long','10.12',38.1,36.9,41.7,37.49,39.01,null,null,'וייקוף SOS/LPS · ציון 7/10'),
('bot','closed','SN',null,'SharkNinja','long','7.12',241,null,null,null,null,266.2,'יעד · +2R',null),
('bot','closed','DLTR',null,'Dollar Tree','long','9.12',145.1,null,null,null,null,145.1,'חצי ב-TP1, חצי בכניסה · +0.5R',null),
('bot','closed','BOX',null,'Box','long','9.12',48.3,null,null,null,null,48.3,'חצי ב-TP1, חצי בכניסה · +0.5R',null),
('bot','closed','COIN',null,'Coinbase','short','9.12',98,null,null,null,null,104.5,'סטופ · −1R',null),
('bot','closed','MWH',null,'MWH','long','8.12',29.3,null,null,null,null,27.6,'סטופ · −1R',null),
('bot','closed','ELVN',null,'Enliven','long','10.12',52.8,null,null,null,null,49.4,'סטופ · −1R',null);

insert into public.messages (author, kind, body) values ('Asher5690','msg', '{"text": "ברוכים הבאים לאפליקציה של חולבים את השוק! כאן הצ''אט, העסקאות, האקדמיה והבוט."}'::jsonb);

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
