-- WARD patch 3 (6 Dec 2026): Paymob online payments (cards, Apple Pay, Tabby, Tamara through Paymob).
-- Does not touch place_order; see section 6 for the two manual edits (no discounts, WARD pays the fee).
-- Safe to run more than once.

-- ===== 1. Master switch: online payment stays OFF until the WARD LLC bank account + Paymob live keys exist =====
alter table public.ward_settings add column if not exists online_payments_enabled boolean not null default false;

-- ===== 2. Payment columns on orders =====
alter table public.orders add column if not exists paymob_intention_id text;
alter table public.orders add column if not exists paymob_txn_id text;
alter table public.orders add column if not exists paymob_method text;      -- card / tabby / tamara / apple_pay ... as Paymob reports it
alter table public.orders add column if not exists paid_at timestamptz;
alter table public.orders add column if not exists checkout_group text;     -- one Paymob payment can cover several shop orders from one cart

-- ===== 3. Payment log (every webhook is kept, valid or not) =====
create table if not exists public.payment_events (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  checkout_group text,
  paymob_txn_id text,
  success boolean,
  amount_cents bigint,
  hmac_ok boolean not null,
  payload jsonb not null
);
alter table public.payment_events enable row level security;
drop policy if exists "admin payment events" on public.payment_events;
create policy "admin payment events" on public.payment_events for select using (public.is_admin());
grant select on public.payment_events to authenticated;

-- ===== 4. Mark paid (called only by the webhook with the service key) =====
create or replace function public.mark_checkout_paid(p_group text, p_txn text, p_method text, p_amount_cents bigint)
returns int language plpgsql security definer set search_path = public as $$
declare expected bigint; n int;
begin
  select coalesce(sum(round(total_paid * 100)), 0)::bigint into expected
    from public.orders where checkout_group = p_group and payment_method = 'card';
  if expected = 0 then raise exception 'unknown checkout group'; end if;
  if expected <> p_amount_cents then raise exception 'amount mismatch: expected % got %', expected, p_amount_cents; end if;
  update public.orders
     set payment_status = 'paid', paymob_txn_id = p_txn, paymob_method = p_method, paid_at = now()
   where checkout_group = p_group and payment_method = 'card' and payment_status = 'pending';
  get diagnostics n = row_count;   -- 0 means already paid (webhook repeated): fine
  return n;
end $$;
revoke all on function public.mark_checkout_paid(text,text,text,bigint) from public, anon, authenticated;

-- ===== 5. One cart = one checkout group (all shop orders created by one place_order call share it) =====
create or replace function public.set_checkout_group() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.checkout_group is null then
    new.checkout_group := 'WC' || txid_current()::text;
  end if;
  return new;
end $$;
drop trigger if exists set_checkout_group on public.orders;
create trigger set_checkout_group before insert on public.orders
  for each row execute function public.set_checkout_group();

-- ===== 6. TWO MANUAL EDITS in the LIVE place_order (not done here, because the live version differs from the schema file):
--  a) No plan discounts (decided 6 Dec): replace  greatest(rate-plan_off,0)  with  rate  (and drop plan_off).
--  b) WARD pays the payment fee (decided 6 Dec): seller_net must NOT subtract the gateway fee,
--     and ward_net must subtract it:  seller_net = charge-comm-vat ;  ward_net = comm+vat+hand-gwi-gwd
-- Test one order before and after: commission % equals the category rate; seller_net has no card fee taken off.

-- Show the payment provider's real fee as WARD's cost from now on (placeholder until the Paymob contract).
update public.ward_settings set gateway_pct = 3.045 where id = 1 and gateway_pct = 2.9;
