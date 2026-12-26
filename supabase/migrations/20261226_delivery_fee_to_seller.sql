-- Rania, 26 Dec 2026: while sellers deliver themselves, the delivery fee the buyer pays goes to the seller.
-- (Pricing sheet: seller self-delivery = AED 0 fulfilment fee to WARD; delivery is paid by the buyer, never taken from the seller.)
-- Effect: seller_net now includes delivery_fee, so total_paid = seller_net + ward_net.
--   Card orders: WARD pays the seller seller_net (product share + delivery).
--   Cash on delivery: the seller keeps the cash and transfers only ward_net to WARD.
-- When a WARD partner courier delivers, drop this trigger so the fee goes to the courier.
create or replace function public.orders_delivery_to_seller() returns trigger
language plpgsql set search_path = public as $$
begin
  new.seller_net := coalesce(new.seller_net, 0) + coalesce(new.delivery_fee, 0);
  return new;
end $$;
drop trigger if exists orders_delivery_to_seller on public.orders;
create trigger orders_delivery_to_seller before insert on public.orders
  for each row execute function public.orders_delivery_to_seller();
-- Orders placed before this rule and not yet paid out (only the test orders so far)
update public.orders set seller_net = seller_net + delivery_fee
  where payout_status = 'unpaid' and delivery_fee > 0
    and abs(total_paid - (seller_net + ward_net + delivery_fee)) < 0.01;
