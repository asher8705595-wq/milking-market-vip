-- תמונות והקלטות בצ'אט. הקבצים פרטיים: רק חבר מחובר יכול לפתוח אותם. בטוח להריץ שוב.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat', 'chat', false, 4194304, array['image/jpeg','image/webp','audio/webm','audio/mp4','audio/ogg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "chat media: read" on storage.objects;
create policy "chat media: read" on storage.objects for select to authenticated using (bucket_id = 'chat');
-- כל חבר מעלה רק לתיקייה שלו
drop policy if exists "chat media: add own" on storage.objects;
create policy "chat media: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "chat media: delete own or admin" on storage.objects;
create policy "chat media: delete own or admin" on storage.objects for delete to authenticated
  using (bucket_id = 'chat' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- חבר יכול למחוק הודעה שלו, המנהל כל הודעה
drop policy if exists "messages: delete own" on public.messages;
create policy "messages: delete own" on public.messages for delete to authenticated using (user_id = auth.uid() and kind = 'msg');
