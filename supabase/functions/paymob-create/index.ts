// WARD: create a Paymob payment (cards, Apple Pay, Tabby, Tamara: whatever integration IDs are set)
// and return the Paymob checkout link. Amounts are read from the database, never from the browser.
// Deploy: supabase functions deploy paymob-create --no-verify-jwt
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const PAYMOB_BASE = "https://uae.paymob.com";                    // UAE region
const CHECKOUT_BASE = "https://uae.checkout.paymob.com/";        // Unified Checkout (UAE)

const env = (k: string) => Deno.env.get(k) ?? "";
const cors = {
  "Access-Control-Allow-Origin": env("SITE_URL") || "https://wardworld.org",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

const digits = (s: string) => (s ?? "").replace(/\D/g, "");
const samePhone = (a: string, b: string) => digits(b).length >= 7 && digits(a).slice(-9) === digits(b).slice(-9);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  try {
    const { ref, phone } = await req.json();
    if (!ref || !phone) return json({ error: "ref and phone are required" }, 400);

    const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
    const { data: first } = await db.from("orders").select("checkout_group, buyer_phone").eq("ref", String(ref).toUpperCase()).maybeSingle();
    if (!first?.checkout_group || !samePhone(first.buyer_phone, phone)) return json({ error: "order not found" }, 404);
    const checkout_group = first.checkout_group;

    const { data: settings } = await db.from("ward_settings").select("online_payments_enabled").eq("id", 1).single();
    if (!settings?.online_payments_enabled) return json({ error: "online payment is not available yet" }, 403);

    const { data: orders, error } = await db
      .from("orders")
      .select("id, ref, buyer_name, buyer_phone, buyer_email, emirate, total_paid, payment_method, payment_status")
      .eq("checkout_group", checkout_group);
    if (error) throw error;
    if (!orders?.length) return json({ error: "order not found" }, 404);
    if (!samePhone(orders[0].buyer_phone, phone)) return json({ error: "order not found" }, 404);
    if (orders.some((o) => o.payment_method !== "card")) return json({ error: "not an online-payment order" }, 400);
    if (orders.every((o) => o.payment_status === "paid")) return json({ error: "already paid" }, 409);

    const amountCents = orders.reduce((sum, o) => sum + Math.round(Number(o.total_paid) * 100), 0);

    // Card, Tabby, Tamara (and Apple Pay if enabled): one Paymob integration ID each, set as secrets.
    const methods = ["PAYMOB_INTEGRATION_CARD", "PAYMOB_INTEGRATION_APPLE_PAY", "PAYMOB_INTEGRATION_TABBY", "PAYMOB_INTEGRATION_TAMARA"]
      .map((k) => Number(env(k)))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (!methods.length) return json({ error: "payment methods not configured" }, 500);

    const [fname, ...rest] = (orders[0].buyer_name || "WARD Customer").trim().split(/\s+/);
    const site = env("SITE_URL") || "https://wardworld.org";

    const body = {
      amount: amountCents,
      currency: "AED",
      payment_methods: methods,
      items: orders.map((o) => ({
        name: `WARD order ${o.ref}`,
        amount: Math.round(Number(o.total_paid) * 100),
        quantity: 1,
        description: `WARD order ${o.ref}`,
      })),
      billing_data: {
        first_name: fname || "WARD",
        last_name: rest.join(" ") || "Customer",
        phone_number: orders[0].buyer_phone,
        email: orders[0].buyer_email || "no-email@wardworld.org",
        country: "AE",
        state: orders[0].emirate || "NA",
        city: orders[0].emirate || "NA",
        street: "NA", building: "NA", floor: "NA", apartment: "NA",
      },
      special_reference: `${checkout_group}-${Date.now()}`,   // must be unique per attempt; group is recovered from the prefix
      notification_url: `${env("SUPABASE_URL")}/functions/v1/paymob-webhook`,
      redirection_url: `${site}/market/order.html?ref=${encodeURIComponent(orders[0].ref)}&paid=1`,
    };

    const res = await fetch(`${PAYMOB_BASE}/v1/intention/`, {
      method: "POST",
      headers: { Authorization: `Token ${env("PAYMOB_SECRET_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const out = await res.json();
    if (!res.ok || !out.client_secret) {
      console.error("Paymob intention failed", res.status, out);
      return json({ error: "payment provider error" }, 502);
    }

    await db.from("orders").update({ paymob_intention_id: String(out.id ?? "") }).eq("checkout_group", checkout_group);

    const url = `${CHECKOUT_BASE}?publicKey=${encodeURIComponent(env("PAYMOB_PUBLIC_KEY"))}&clientSecret=${encodeURIComponent(out.client_secret)}`;
    return json({ checkout_url: url });
  } catch (e) {
    console.error(e);
    return json({ error: "server error" }, 500);
  }
});
