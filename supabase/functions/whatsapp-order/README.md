# WARD · WhatsApp order confirmation

Status: **built, sending OFF** (25 Dec 2026). Nothing is sent and nothing is charged until `WA_ENABLED=true`.

## The flow
1. Order placed → WhatsApp template with the buyer's name, order number, total, items, and the buttons **Confirm Order / Cancel Order**.
2. Confirm → asks for the day and time she wants it delivered (she types it).
3. Her reply → saved on the order, then a **Send location** button.
4. Location → saved (the seller sees a Google Maps link in the Seller Centre), then: "Your order is confirmed, the courier will contact you soon."
- Cancel works only while the order is still `new`; after the shop accepts it, she is told to reply for help.

## Cost (check Meta's own rate card before switching on)
Meta charges per delivered message, by the recipient's country (+971 = UAE).
Third-party sources (Oct 2026) list UAE **utility ≈ US$0.0157 ≈ AED 0.058**. Since 1 Oct 2026 utility messages are charged even inside the 24-hour window, and service replies are free for the first 1,000 per number a month.
Each confirmed order uses about 4 messages (1 template + 3 replies). With direct Cloud API there is no provider subscription.

## Template to submit in Meta (WhatsApp Manager → Message templates)
- Name: `ward_order_confirm` · Category: **Utility** · Language: **Arabic (ar)**
- Body:
  ```
  أهلاً بك يا {{1}} 🌷
  طلبك رقم {{2}} من ورد جاهز للتأكيد.
  • القيمة الإجمالية: {{3}}
  • تفاصيل الطلب: {{4}}
  يرجى الضغط على (تأكيد الطلب).
  شكراً لثقتك بورد.
  ```
- Sample values: Rania · W261225-FDE8D · AED 28.00 · Test product ×1
- Buttons: Quick reply **تأكيد الطلب · Confirm Order**, Quick reply **إلغاء الطلب · Cancel Order** (in this order).

## Switching on (Rania's approval needed: it costs money)
1. Meta Business verification for WARD LLC, a WhatsApp Business Account, and a phone number for the API.
2. A payment method on the WhatsApp Business Account.
3. Template above approved.
4. Run `supabase/migrations/20261225_whatsapp.sql`.
5. Deploy: `supabase functions deploy whatsapp-order --no-verify-jwt`.
6. Secrets: `WA_TOKEN`, `WA_PHONE_ID`, `WA_APP_SECRET`, `WA_VERIFY_TOKEN`, then `WA_ENABLED=true`.
7. Meta app → WhatsApp → Configuration → Webhook URL `https://ungagrjhdahwgrhsinwi.supabase.co/functions/v1/whatsapp-order`, the same verify token, subscribe to **messages**.
8. Supabase → Database Webhooks → new hook on `public.orders` INSERT → this function, header `x-ward-hook: <WARD_HOOK_SECRET>`.
9. Test with the Test Store (product 162).
