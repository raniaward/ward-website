// WARD · WhatsApp order confirmation (Supabase Edge Function + Meta WhatsApp Cloud API, no middle provider).
// BUILT 25 Dec 2026. SENDING IS OFF: nothing goes out until the secret WA_ENABLED is set to "true".
//
// Flow (as Rania asked, like Mai Pharmacy / Shopify stores):
//   1. Order placed  -> template "ward_order_confirm" with the buyer's name, order number, total, items + buttons Confirm / Cancel.
//   2. Confirm       -> "When would you like to receive it?" (she types a day / time)
//   3. Her reply     -> saved on the order, then a "Send location" request.
//   4. Location      -> saved on the order (map link for the seller), then "Your order is confirmed, the courier will contact you soon."
//   Cancel (only while the order is still "new") -> order cancelled, the shop sees it in the Seller Centre.
//
// Two callers, one URL:
//   - Supabase Database Webhook on public.orders INSERT, header x-ward-hook: <WARD_HOOK_SECRET>  -> step 1
//   - Meta webhook (GET verify + POST messages), signed with X-Hub-Signature-256                 -> steps 2-4
//
// Secrets (Supabase > Edge Functions > Secrets):
//   WA_ENABLED="true" to send (anything else = off) · WA_TOKEN (permanent system-user token) · WA_PHONE_ID (phone number id)
//   WA_APP_SECRET (Meta app secret, checks Meta's signature) · WA_VERIFY_TOKEN (any text, typed again in Meta's webhook setup)
//   WARD_HOOK_SECRET (already set) · optional WA_GRAPH_VERSION (default v23.0) · optional WA_TEMPLATE (default ward_order_confirm)
// Deploy: supabase functions deploy whatsapp-order --no-verify-jwt

const GRAPH = Deno.env.get("WA_GRAPH_VERSION") || "v23.0";
const TEMPLATE = Deno.env.get("WA_TEMPLATE") || "ward_order_confirm";
const SITE = "https://wardworld.org";
const env = (k: string) => Deno.env.get(k) ?? "";
const enabled = () => env("WA_ENABLED") === "true";
const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const aed = (n: unknown) => "AED " + Number(n || 0).toFixed(2);

const TXT = {
  askTime: (name: string) =>
    `شكراً ${name} 🌷 تم تأكيد طلبك.\nمتى يناسبك استلام الطلب؟ اكتبي اليوم والوقت (مثال: اليوم بعد ٥ مساءً).\n\nThank you, your order is confirmed. When would you like to receive it? Please type the day and time.`,
  askLocation:
    "تمام 👍 أرسلي موقعك الحالي من الزر بالأسفل ليصل المندوب بسهولة.\nPlease send your current location using the button below.",
  done: (ref: string) =>
    `تم تأكيد طلبك ${ref} ✅ سيتواصل معك مندوب الشحن قريباً.\nتتبّعي طلبك: ${SITE}/market/order.html?ref=${encodeURIComponent(ref)}\n\nYour order is confirmed. The courier will contact you soon.`,
  cancelled: (ref: string) => `تم إلغاء طلبك ${ref}. لو احتجتِ أي مساعدة ردّي على هذه الرسالة.\nYour order was cancelled.`,
  tooLate: (ref: string) => `طلبك ${ref} قيد التجهيز ولا يمكن إلغاؤه من هنا. ردّي على هذه الرسالة وسنساعدك.\nYour order is already being prepared; reply here and we will help.`,
};

async function db(path: string, init: RequestInit = {}): Promise<any> {
  const url = env("SUPABASE_URL"), srk = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: srk, Authorization: `Bearer ${srk}`, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers ?? {}) },
  });
  if (!r.ok) { console.error("db", path.split("?")[0], r.status, await r.text()); return null; }
  const t = await r.text();
  return t ? JSON.parse(t) : [];
}
const patchOrder = (id: number, body: Record<string, unknown>) =>
  db(`orders?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(body) });

async function wa(to: string, payload: Record<string, unknown>) {
  if (!enabled()) { console.log("WA off, not sent", payload.type); return false; }
  const r = await fetch(`https://graph.facebook.com/${GRAPH}/${env("WA_PHONE_ID")}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("WA_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to, ...payload }),
  });
  if (!r.ok) console.error("wa send failed", r.status, await r.text());
  return r.ok;
}
const text = (to: string, body: string) => wa(to, { type: "text", text: { preview_url: false, body } });

// Step 1: new order -> template with Confirm / Cancel.
async function onNewOrder(o: any) {
  const to = digits(o.buyer_phone);
  if (!to || !o.id) return { skipped: "no phone" };
  const items = (await db(`order_items?order_id=eq.${o.id}&select=title,qty`)) ?? [];
  const list = items.map((i: any) => `${i.title} ×${i.qty}`).join("، ").slice(0, 900) || "-";
  const name = String(o.buyer_name || "").split(" ")[0].slice(0, 60) || "عميلتنا";
  const ok = await wa(to, {
    type: "template",
    template: {
      name: TEMPLATE, language: { code: "ar" },
      components: [
        { type: "body", parameters: [name, o.ref, aed(o.total_paid), list].map((t) => ({ type: "text", text: String(t) })) },
        { type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: `confirm:${o.ref}` }] },
        { type: "button", sub_type: "quick_reply", index: "1", parameters: [{ type: "payload", payload: `cancel:${o.ref}` }] },
      ],
    },
  });
  if (ok) await patchOrder(o.id, { wa_state: "sent" });
  return { sent: ok, enabled: enabled() };
}

async function verifyMeta(raw: string, sig: string | null) {
  const secret = env("WA_APP_SECRET");
  if (!secret || !sig?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  const given = sig.slice(7);
  if (given.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

// The buyer's open order in a given step, matched on her WhatsApp number.
async function openOrder(from: string, states: string[]) {
  const rows = (await db(`orders?wa_state=in.(${states.join(",")})&select=id,ref,status,buyer_name,buyer_phone,wa_state&order=created_at.desc&limit=20`)) ?? [];
  return rows.find((r: any) => digits(r.buyer_phone) === from) ?? null;
}

// Steps 2-4: buyer replies on WhatsApp.
async function onMessage(m: any) {
  const from = digits(m.from);
  // Meta can resend a webhook: handle each message id once.
  const claim = await db("wa_events", { method: "POST", body: JSON.stringify({ wamid: m.id, kind: m.type }), headers: { Prefer: "return=minimal" } });
  if (claim === null) return; // already handled (primary key clash) or DB error

  if (m.type === "button" || m.type === "interactive") {
    const payload = String(m.button?.payload ?? m.interactive?.button_reply?.id ?? "");
    const [action, ref] = payload.split(":");
    if (!ref) return;
    const o = ((await db(`orders?ref=eq.${encodeURIComponent(ref)}&select=id,ref,status,buyer_name,buyer_phone`)) ?? [])[0];
    if (!o || digits(o.buyer_phone) !== from) return; // only the buyer herself can answer for her order
    if (action === "confirm") {
      await patchOrder(o.id, { wa_state: "asked_time", wa_confirmed_at: new Date().toISOString() });
      await text(from, TXT.askTime(String(o.buyer_name || "").split(" ")[0]));
    } else if (action === "cancel") {
      if (o.status !== "new") { await text(from, TXT.tooLate(o.ref)); return; }
      await patchOrder(o.id, { status: "cancelled", wa_state: "cancelled" });
      await text(from, TXT.cancelled(o.ref));
    }
    return;
  }

  if (m.type === "text") {
    const o = await openOrder(from, ["asked_time"]);
    if (!o) return;
    await patchOrder(o.id, { delivery_slot: String(m.text?.body ?? "").slice(0, 200), wa_state: "asked_location" });
    await wa(from, { type: "interactive", interactive: { type: "location_request_message", body: { text: TXT.askLocation }, action: { name: "send_location" } } });
    return;
  }

  if (m.type === "location") {
    const o = await openOrder(from, ["asked_location", "asked_time"]);
    if (!o) return;
    await patchOrder(o.id, {
      delivery_lat: Number(m.location?.latitude), delivery_lng: Number(m.location?.longitude),
      delivery_location_at: new Date().toISOString(), wa_state: "done",
    });
    await text(from, TXT.done(o.ref));
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // Meta webhook verification (one time, when the webhook is added in the Meta app).
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && env("WA_VERIFY_TOKEN") &&
      url.searchParams.get("hub.verify_token") === env("WA_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const raw = await req.text();

  // Caller 1: our own database webhook.
  const hook = req.headers.get("x-ward-hook");
  if (hook !== null) {
    if (!env("WARD_HOOK_SECRET") || hook !== env("WARD_HOOK_SECRET")) return new Response("forbidden", { status: 403 });
    let b: any; try { b = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
    if (b?.table !== "orders" || b?.type !== "INSERT") return Response.json({ ignored: true });
    return Response.json(await onNewOrder(b.record ?? {}));
  }

  // Caller 2: Meta.
  if (!(await verifyMeta(raw, req.headers.get("x-hub-signature-256")))) return new Response("forbidden", { status: 403 });
  let b: any; try { b = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
  for (const e of b?.entry ?? []) for (const c of e?.changes ?? []) for (const m of c?.value?.messages ?? []) {
    try { await onMessage(m); } catch (err) { console.error("message failed", String(err)); }
  }
  return new Response("ok"); // always 200 to Meta, or it keeps resending
});
