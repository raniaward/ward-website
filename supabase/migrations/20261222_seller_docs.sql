-- WARD · private bucket for seller verification documents (trade licence + Emirates ID)
-- Run once in Supabase > SQL Editor. Files live at seller-docs/<seller user id>/<kind>-<time>.<ext>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('seller-docs', 'seller-docs', false, 5242880, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- a signed-in seller can upload and list only inside her own folder
create policy "seller docs: own upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'seller-docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "seller docs: own list" on storage.objects for select to authenticated
  using (bucket_id = 'seller-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
-- no update/delete policy for sellers: uploaded documents can't be replaced silently; admin can delete in the dashboard
