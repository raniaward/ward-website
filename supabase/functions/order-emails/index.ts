// WARD · order emails (Supabase Edge Function + Resend, free plan).
// Called by Supabase Database Webhooks on public.orders: INSERT (new order) and UPDATE (status change).
// Secrets (Supabase > Edge Functions > Secrets): RESEND_API_KEY, WARD_HOOK_SECRET.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
// Each webhook must send the header  x-ward-hook: <WARD_HOOK_SECRET>.
// Sends: new order -> seller (alert) + buyer (if she gave an email); accepted/shipped/delivered -> buyer.
// UNVERIFIED column names: buyer email is read from buyer_email or email. Check once in Table Editor.
// NOT DEPLOYED YET (22 Dec 2026). Deploy: supabase functions deploy order-emails --no-verify-jwt

const FROM = "WARD · ورد <orders@mail.wardworld.org>";
const REPLY_TO = "rania@wardworld.org";
const SITE = "https://wardworld.org";

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const aed = (n: unknown) => "AED " + Number(n || 0).toFixed(2);

function wrap(ar: string, en: string) {
  return `<!doctype html><html><body style="margin:0;background:#FBF8F0;font-family:Arial,Helvetica,sans-serif;color:#141210">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F0"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #C4A05A">
<tr><td align="center" style="padding:24px 20px 6px;font-family:Georgia,serif;font-size:28px;color:#6E1E2B">ورد · WARD</td></tr>
<tr><td style="padding:8px 26px" dir="rtl" align="right"><div style="font-size:16px;line-height:1.8">${ar}</div></td></tr>
<tr><td style="padding:0 26px"><hr style="border:0;border-top:1px solid #C4A05A;margin:0"></td></tr>
<tr><td style="padding:14px 26px 6px" dir="ltr" align="left"><div style="font-size:15px;line-height:1.7">${en}</div></td></tr>
<tr><td align="center" style="padding:10px 20px 22px;font-size:12px;color:#6b6259"><a href="${SITE}" style="color:#6E1E2B;text-decoration:none">wardworld.org</a></td></tr>
</table></td></tr></table></body></html>`;
}
const btn = (href: string, label: string) =>
  `<p style="margin:16px 0"><a href="${href}" style="background:#6E1E2B;color:#fff;padding:11px 22px;text-decoration:none;display:inline-block">${label}</a></p>`;

async function send(to: string, subject: string, html: string, key: string, idem: string) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": idem },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject, html }),
  });
  return r.ok;
}

const STATUS: Record<string, [string, string]> = {
  accepted: ["أكّد المتجر طلبك ويجهّزه الآن.", "The shop has confirmed your order and is preparing it."],
  shipped: ["طلبك في الطريق إليكِ.", "Your order is on its way."],
  delivered: ["تم تسليم طلبك. نتمنى أن يعجبك، ويسعدنا تقييمك.", "Your order has been delivered. We hope you love it, and we would value your review."],
  cancelled: ["تم إلغاء طلبك. للاستفسار ردّي على هذا البريد.", "Your order was cancelled. Reply to this email if you have a question."],
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const secret = Deno.env.get("WARD_HOOK_SECRET") ?? "";
  if (!secret || req.headers.get("x-ward-hook") !== secret) return new Response("forbidden", { status: 403 });
  const key = Deno.env.get("RESEND_API_KEY") ?? "";
  if (!key) return new Response("no key", { status: 500 });

  let body: any;
  try { body = await req.json(); } catch { return new Response("bad json", { status: 400 }); }
  if (body?.table !== "orders") return new Response("ignored", { status: 200 });
  const o = body.record ?? {}, old = body.old_record ?? {};
  const buyer = String(o.buyer_email ?? o.email ?? "").trim().toLowerCase();
  const okEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  const track = `${SITE}/market/order.html?ref=${encodeURIComponent(o.ref ?? "")}`;
  const sent: string[] = [];

  if (body.type === "INSERT") {
    // seller alert
    const url = Deno.env.get("SUPABASE_URL"), srk = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (url && srk && o.seller_id) {
      const r = await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(o.seller_id)}&select=email,full_name`, {
        headers: { apikey: srk, Authorization: `Bearer ${srk}` },
      });
      const p = r.ok ? (await r.json())[0] : null;
      if (p?.email && okEmail(p.email)) {
        const html = wrap(
          `<p>وصلك طلب جديد على ورد 🌷</p><p>رقم الطلب: <b>${esc(o.ref)}</b><br>العميلة: ${esc(o.buyer_name)}<br>الإجمالي: ${aed(o.total_paid)}</p><p>افتحي مركز البائعات لتأكيد الطلب.</p>${btn(`${SITE}/market/seller.html`, "مركز البائعات")}`,
          `<p>You have a new order on WARD.</p><p>Order <b>${esc(o.ref)}</b> · ${esc(o.buyer_name)} · ${aed(o.total_paid)}</p><p>Open the Seller Centre to confirm it.</p>`);
        if (await send(p.email, `New order ${o.ref} · طلب جديد`, html, key, `seller-${o.id}`)) sent.push("seller");
      }
    }
    if (okEmail(buyer)) {
      const html = wrap(
        `<p>شكراً لطلبك من ورد 🌷</p><p>رقم الطلب: <b>${esc(o.ref)}</b><br>الإجمالي: ${aed(o.total_paid)}</p><p>سيتواصل معك المتجر عبر واتساب لتأكيد التوصيل.</p>${btn(track, "تتبّع طلبي")}`,
        `<p>Thank you for your order.</p><p>Order <b>${esc(o.ref)}</b> · ${aed(o.total_paid)}</p><p>The shop will contact you on WhatsApp to confirm delivery.</p>`);
      if (await send(buyer, `Your WARD order ${o.ref} · طلبك من ورد`, html, key, `buyer-new-${o.id}`)) sent.push("buyer");
    }
  } else if (body.type === "UPDATE" && o.status && o.status !== old.status && STATUS[o.status] && okEmail(buyer)) {
    const [ar, en] = STATUS[o.status];
    const html = wrap(`<p>${ar}</p><p>رقم الطلب: <b>${esc(o.ref)}</b></p>${btn(track, "تتبّع طلبي")}`, `<p>${en}</p><p>Order <b>${esc(o.ref)}</b></p>`);
    if (await send(buyer, `Order ${o.ref}: ${o.status} · تحديث طلبك`, html, key, `buyer-${o.status}-${o.id}`)) sent.push("buyer-" + o.status);
  }
  return new Response(JSON.stringify({ sent }), { status: 200, headers: { "Content-Type": "application/json" } });
});
