// WARD · Founding 100 welcome email (free: Supabase Edge Function + Resend free plan).
// Called by a Supabase Database Webhook on INSERT into public.founding_applications.
// Secrets (Supabase > Edge Functions > Secrets): RESEND_API_KEY, WARD_HOOK_SECRET.
// The webhook must send the header  x-ward-hook: <WARD_HOOK_SECRET>.
// Sends only to the email typed in that new application row, once (idempotency key = row id).
// No prices, dates or promises in the text (Rania, 22 Dec 2026).

const FROM = "WARD · ورد <welcome@mail.wardworld.org>";
const REPLY_TO = "rania@wardworld.org";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function html(name: string) {
  const n = esc(name.trim().slice(0, 80));
  return `<!doctype html><html><body style="margin:0;background:#FBF8F0;font-family:Arial,Helvetica,sans-serif;color:#141210">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #C4A05A">
<tr><td align="center" style="padding:28px 24px 8px;font-family:Georgia,serif;font-size:30px;color:#6E1E2B">ورد · WARD</td></tr>
<tr><td style="padding:8px 28px 4px" dir="rtl" align="right">
<p style="font-size:17px;line-height:1.8;margin:0 0 12px">أهلاً ${n || ""}،</p>
<p style="font-size:16px;line-height:1.8;margin:0 0 12px">شكراً على تقديمك في ورد. استلمنا طلبك وبنراجعه دلوقتي، وهنرد عليكي قريباً.</p>
<p style="font-size:16px;line-height:1.8;margin:0 0 20px;color:#2F4A35">فريق ورد</p>
</td></tr>
<tr><td style="padding:0 28px"><hr style="border:0;border-top:1px solid #C4A05A;margin:0"></td></tr>
<tr><td style="padding:20px 28px 4px" dir="ltr" align="left">
<p style="font-size:16px;line-height:1.7;margin:0 0 12px">Hello ${n || "there"},</p>
<p style="font-size:16px;line-height:1.7;margin:0 0 12px">Thank you for applying to WARD. We have received your application and are reviewing it now. We will get back to you soon.</p>
<p style="font-size:16px;line-height:1.7;margin:0 0 20px;color:#2F4A35">The WARD team</p>
</td></tr>
<tr><td align="center" style="padding:12px 24px 24px;font-size:12px;color:#6b6259">
<a href="https://wardworld.org" style="color:#6E1E2B;text-decoration:none">wardworld.org</a><br>
You received this email because this address was entered in the Founding 100 application form. · وصلك هذا البريد لأن هذا العنوان كُتب في طلب الانضمام.
</td></tr></table></td></tr></table></body></html>`;
}

function text(name: string) {
  const n = name.trim().slice(0, 80);
  return `أهلاً ${n}،
شكراً على تقديمك في ورد. استلمنا طلبك وبنراجعه دلوقتي، وهنرد عليكي قريباً.
فريق ورد

Hello ${n || "there"},
Thank you for applying to WARD. We have received your application and are reviewing it now. We will get back to you soon.
The WARD team

wardworld.org`;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method", { status: 405 });
  const secret = Deno.env.get("WARD_HOOK_SECRET") ?? "";
  if (!secret || req.headers.get("x-ward-hook") !== secret) return new Response("forbidden", { status: 403 });

  let body: any;
  try { body = await req.json(); } catch { return new Response("bad json", { status: 400 }); }
  if (body?.type !== "INSERT" || body?.table !== "founding_applications") return new Response("ignored", { status: 200 });

  const r = body.record ?? {};
  const email = String(r.email ?? "").trim().toLowerCase();
  if (!/^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i.test(email) || email.length > 200) {
    return new Response("no email", { status: 200 });
  }
  const name = String(r.name ?? "");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `founding-welcome-${r.id ?? email}`,
    },
    body: JSON.stringify({
      from: FROM,
      to: [email],
      reply_to: REPLY_TO,
      subject: "شكراً على تقديمك في ورد · Thank you for applying to WARD",
      html: html(name),
      text: text(name),
    }),
  });
  const out = await res.text();
  console.log("resend", res.status, out.slice(0, 200));
  return new Response(res.ok ? "sent" : "send failed", { status: res.ok ? 200 : 502 });
});
