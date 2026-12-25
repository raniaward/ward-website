-- 1) Review photos: only for a delivered order. Path must be r/<order ref>/<file>.
create or replace function public.review_upload_ok(p_ref text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.orders where ref = p_ref and status = 'delivered'
                 and coalesce(delivered_at, created_at) > now() - interval '90 days');
$$;
grant execute on function public.review_upload_ok(text) to anon, authenticated;

drop policy if exists "review photos upload" on storage.objects;
create policy "review photos upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'review-images' and (storage.foldername(name))[1] = 'r'
              and public.review_upload_ok((storage.foldername(name))[2]));

-- 2) After WARD approves a shop, the seller can't change the licence number or business type herself.
create or replace function public.guard_seller() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() or session_user <> 'authenticator' then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'pending'; new.plan := 'starter';
    new.accepted_terms_at := now();
    update public.profiles set role = 'seller' where id = new.id and role = 'buyer';
  else
    new.status := old.status; new.plan := old.plan; new.id := old.id;
    if old.status = 'approved' then new.licence_no := old.licence_no; new.entity := old.entity; end if;
  end if;
  return new;
end $$;
