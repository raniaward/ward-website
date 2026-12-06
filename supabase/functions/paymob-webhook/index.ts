// WARD: Paymob "transaction processed" webhook. Verifies the HMAC, logs every call,
// and marks the orders paid only when the signature, success flag and amount all match.
// Deploy: supabase functions deploy paymob-webhook --no-verify-jwt
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const env = (k: string) => Deno.env.get(k) ?? "";

// Paymob transaction HMAC: these fields, in this order, values concatenated, HMAC-SHA512 with the HMAC secret.
const HMAC_FIELDS = [
  "amount_cents", "created_at", "currency", "error_occured", "has_parent_transaction", "id",
  "integration_id", "is_3d_secure", "is_auth", "is_capture", "is_refunded", "is_standalone_payment",
  "is_voided", "order.id", "owner", "pending", "source_data.pan", "source_data.sub_type",
  "source_data.type", "success",
];

const pick = (o: Record<string, unknown>, path: string): unknown =>
  path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), o);

async function hmacOk(obj: Record<string, unknown>, received: string): Promise<boolean> {
  const secret = env("PAYMOB_HMAC_SECRET");
  if (!secret || !received) return false;
  const msg = HMAC_FIELDS.map((f) => { const v = pick(obj, f); return v === undefined || v === null ? "" : String(v); }).join("");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg)));
  const hex = Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== received.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ received.toLowerCase().charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");   // Paymob may ping with GET on redirect; nothing to do

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  let payload: Record<string, unknown> = {};
  try { payload = await req.json(); } catch { return new Response("bad json", { status: 400 }); }

  const obj = (payload.obj ?? {}) as Record<string, unknown>;
  const received = new URL(req.url).searchParams.get("hmac") ?? String(payload.hmac ?? "");
  const ok = await hmacOk(obj, received);

  const reference = String(
    pick(obj, "order.merchant_order_id") ?? pick(obj, "special_reference") ?? pick(obj, "payment_key_claims.extra.special_reference") ?? "",
  );
  const group = reference.split("-")[0] || null;
  const success = obj.success === true && obj.pending === false && obj.is_voided !== true && obj.is_refunded !== true;
  const amount = Number(obj.amount_cents ?? 0);
  const txn = String(obj.id ?? "");

  await db.from("payment_events").insert({
    checkout_group: group, paymob_txn_id: txn, success, amount_cents: amount, hmac_ok: ok, payload,
  });

  if (!ok) return new Response("invalid signature", { status: 401 });
  if (!success || !group) return new Response("noted");    // failed / pending / refund events are only logged

  const method = String(pick(obj, "source_data.type") ?? pick(obj, "source_data.sub_type") ?? "card").toLowerCase();
  const { error } = await db.rpc("mark_checkout_paid", { p_group: group, p_txn: txn, p_method: method, p_amount_cents: amount });
  if (error) {
    console.error("mark_checkout_paid failed", error);
    return new Response("not applied", { status: 200 });     // logged in payment_events; admin reviews; no Paymob retry storm
  }
  return new Response("paid");
});
