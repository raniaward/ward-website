-- Homepage forms (gifting, corporate, seller help, partners, waitlist, investors) saved in the database too,
-- so no request is lost if an email goes missing. The email (Web3Forms) still goes out as before.
create table if not exists public.site_leads (
  id bigint generated always as identity primary key,
  form text not null check (form in ('gifting','corporate','sellerhelp','partners','waitlist','investors')),
  data jsonb not null,
  status text not null default 'new' check (status in ('new','contacted','done','spam')),
  admin_notes text check (char_length(admin_notes) <= 2000),
  created_at timestamptz not null default now()
);
alter table public.site_leads enable row level security;
drop policy if exists "admin leads read" on public.site_leads;
create policy "admin leads read" on public.site_leads for select using (public.is_admin());
drop policy if exists "admin leads update" on public.site_leads;
create policy "admin leads update" on public.site_leads for update using (public.is_admin());
grant select, update on public.site_leads to authenticated;
grant select, insert, update, delete on public.site_leads to service_role;

-- The only way in from the website: checked size, known form, simple flood limit.
create or replace function public.submit_lead(p_form text, p_data jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if p_form not in ('gifting','corporate','sellerhelp','partners','waitlist','investors') then raise exception 'unknown form'; end if;
  if jsonb_typeof(p_data) <> 'object' or octet_length(p_data::text) > 6000 then raise exception 'form too large'; end if;
  if (select count(*) from public.site_leads where created_at > now() - interval '10 minutes') >= 60 then
    raise exception 'too many requests, please try again shortly';
  end if;
  insert into public.site_leads (form, data) values (p_form, p_data - 'access_key' - 'botcheck' - 'redirect' - 'from_name') returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_lead(text, jsonb) from public;
grant execute on function public.submit_lead(text, jsonb) to anon, authenticated;
