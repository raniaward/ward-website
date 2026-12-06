# WARD × Paymob setup (cards, Apple Pay, Tabby, Tamara)
Prepared 6 Dec 2026. Everything is built and **switched OFF**. When the WARD LLC bank account and Paymob account are live, Rania (or the CTO) pastes the keys and flips one switch.

## What is in this package
| File | What it does |
|---|---|
| supabase/migrations/20261206_paymob.sql | Adds the master switch (off), payment columns, payment log, checkout groups and `mark_checkout_paid`. Section 6 lists two manual edits to the live place_order: **no plan discounts** and **WARD pays the payment fee** (decisions of 6 Dec) |
| supabase/functions/paymob-create | Reads the order total from the database, creates the Paymob payment, returns the checkout link |
| supabase/functions/paymob-webhook | Checks Paymob's HMAC signature, logs every call, marks orders paid only if signature + success + amount match |
| market/cart.html (already live) | Shows "Pay online" only when the switch is on; sends the buyer to Paymob after the order is placed |

## Step 1: now (no bank needed)
1. Back up the database. Run `20261206_paymob.sql` in Supabase → SQL editor.
2. Deploy both functions:
   `supabase functions deploy paymob-create --no-verify-jwt`
   `supabase functions deploy paymob-webhook --no-verify-jwt`
3. Make the two manual edits to the live `place_order` (section 6 of the SQL file).
4. Add a "Payment received" badge on My Order / seller orders when `payment_status = 'paid'`.

## Step 2: when the bank account opens (about 5 minutes)
1. Paymob UAE merchant dashboard → Developers: copy **Secret key, Public key, HMAC secret**, and the **integration ID** of each method (Card, Apple Pay, Tabby, Tamara).
2. Supabase → Edge Functions → Secrets:
   - `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_HMAC_SECRET`
   - `PAYMOB_INTEGRATION_CARD`, `PAYMOB_INTEGRATION_APPLE_PAY`, `PAYMOB_INTEGRATION_TABBY`, `PAYMOB_INTEGRATION_TAMARA` (leave any method blank if not approved yet; it is skipped)
   - `SITE_URL` = https://wardworld.org
3. In Paymob, set the transaction callback URL of each integration to:
   `https://<project>.supabase.co/functions/v1/paymob-webhook`
4. **Test mode first** (test keys + test integration IDs): one card payment, one failed card, one Tabby test. Check `payment_events` and that the order shows Paid.
5. Swap to live keys, then: `update ward_settings set online_payments_enabled = true where id = 1;`

## Safety rules built in
- Amount always comes from the database, never from the browser.
- Webhook without a valid HMAC is rejected (logged, not applied).
- Amount must equal the order total in fils, or nothing is marked paid.
- Repeated webhooks are harmless (already-paid orders are skipped).
- Secret keys live only in Supabase secrets, never in GitHub (the site repo is public).

## Must check before going live (UNVERIFIED in this build)
- Endpoint `https://uae.paymob.com/v1/intention/` and the request fields: confirm against Paymob UAE's Postman collection with test keys.
- The HMAC field list matches Paymob's published transaction-callback HMAC; confirm with one test payment (`hmac_ok = true` in `payment_events`).
- Where Paymob returns our reference in the callback (`order.merchant_order_id` vs `special_reference`): check the first test payload in `payment_events` and adjust one line if needed.
- **Tabby and Tamara each approve the merchant separately** (trade licence, bank account) and charge their own fees, usually higher than cards. Paymob UAE offers Tabby; confirm Tamara is available through Paymob, otherwise it needs its own integration.

## Decisions applied (Decisions Log, 6 Dec 2026)
Commission 8–15% by category, same for every plan · WARD absorbs the payment fee · payouts every 14 days, hold until delivery + 7 days · returns policy page = returns.html.
