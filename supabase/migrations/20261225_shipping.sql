-- WARD · shipping details on orders (25 Dec 2026). Additive and safe to run twice. Existing functions are not touched.
-- The seller marks an accepted order as shipped with a delivery date, a courier and an optional tracking number.
-- No courier is contracted yet: a real courier's API later fills the same columns.
alter table public.orders add column if not exists courier text;
alter table public.orders add column if not exists tracking_no text;
alter table public.orders add column if not exists expected_delivery date;
alter table public.orders add column if not exists shipped_at timestamptz;

create or replace function public.ship_order(p_order bigint, p_date date, p_courier text default null, p_tracking text default null)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders%rowtype; today date := (now() at time zone 'Asia/Dubai')::date;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if auth.uid() is null or not (o.seller_id = auth.uid() or public.is_admin()) then raise exception 'not allowed'; end if;
  if o.status <> 'accepted' then raise exception 'accept the order first'; end if;
  if p_date is null or p_date < today or p_date > today + 60 then raise exception 'choose a delivery date within the next 60 days'; end if;
  update public.orders set status = 'shipped', shipped_at = now(), expected_delivery = p_date,
    courier = nullif(left(trim(p_courier), 60), ''), tracking_no = nullif(left(trim(p_tracking), 60), '')
  where id = p_order;
end $$;
revoke execute on function public.ship_order(bigint,date,text,text) from public, anon;
grant execute on function public.ship_order(bigint,date,text,text) to authenticated;

-- Buyer side: order number + phone, the same check as get_order.
create or replace function public.get_shipment(p_ref text, p_phone text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('courier', o.courier, 'tracking_no', o.tracking_no, 'expected_delivery', o.expected_delivery, 'shipped_at', o.shipped_at)
  from public.orders o where upper(o.ref) = upper(trim(p_ref)) and public._phone_match(o.buyer_phone, p_phone);
$$;
grant execute on function public.get_shipment(text,text) to anon, authenticated;
notify pgrst, 'reload schema';
