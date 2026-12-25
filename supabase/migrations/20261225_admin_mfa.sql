-- Admin two-step login enforced in the database, not only on the page.
-- Once the admin has a verified authenticator app, admin rights need a session that passed the 6-digit code (aal2).
-- Before she sets one up nothing changes, so nobody is locked out.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
     and (coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
          or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'));
$$;
