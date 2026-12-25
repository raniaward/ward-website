-- WARD · WhatsApp order confirmation (built 25 Dec 2026, SENDING OFF until Rania approves the Meta cost).
-- Flow: order placed -> template with Confirm / Cancel -> buyer confirms -> asks delivery time -> asks location -> final message.
-- Run once in Supabase > SQL Editor. Safe to re-run.

alter table public.orders
  add column if not exists wa_state text check (wa_state in ('sent','asked_time','asked_location','done','cancelled')),
  add column if not exists wa_confirmed_at timestamptz,
  add column if not exists delivery_slot text check (char_length(delivery_slot) <= 200),
  add column if not exists delivery_lat double precision,
  add column if not exists delivery_lng double precision,
  add column if not exists delivery_location_at timestamptz;

-- Every WhatsApp message id we have handled, so a resent Meta webhook is never processed twice.
create table if not exists public.wa_events (
  wamid text primary key,
  order_id bigint references public.orders(id) on delete set null,
  kind text,
  created_at timestamptz not null default now()
);
alter table public.wa_events enable row level security;  -- no policies: only the server (service_role) reads or writes it

grant select, insert, update, delete on public.wa_events to service_role;
grant select, update on public.orders to service_role;

create index if not exists orders_wa_state_idx on public.orders (wa_state) where wa_state in ('sent','asked_time','asked_location');
