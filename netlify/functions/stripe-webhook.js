// Stripe calls this after a successful payment; we then email the order to Vy.
// Env vars: STRIPE_WEBHOOK_SECRET (whsec_...), RESEND_API_KEY (re_...),
//           ORDER_EMAIL_TO (inbox that receives orders), optional ORDER_EMAIL_FROM.
const crypto = require('crypto');

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function verify(payload, header, secret) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  const t = parts.t;
  const sig = parts.v1;
  if (!t || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function buildEmail(session) {
  const md = session.metadata || {};
  const customer = md.customer || 'Guest';
  const items = Object.keys(md)
    .filter((k) => /^item_\d+$/.test(k))
    .sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)))
    .map((k) => {
      const [name, ...rest] = md[k].split(' | ');
      return { name, detail: rest.join(' | ') };
    });
  const paid = '$' + ((session.amount_total || 0) / 100).toFixed(2);
  const when = new Date((session.created || Date.now() / 1000) * 1000).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const n = items.length;

  const rows = items
    .map(
      (it, i) => `
    <tr><td style="padding:14px 0;border-bottom:1px solid #e8efe4;">
      <div style="font-size:16px;font-weight:600;color:#2f4a2b;">${i + 1}. ${esc(it.name)}</div>
      <div style="font-size:14px;color:#5d6b59;margin-top:4px;line-height:1.5;">${esc(it.detail)}</div>
    </td></tr>`
    )
    .join('');

  const html = `<!doctype html><html><body style="margin:0;background:#f4f7f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7f1;padding:24px 12px;"><tr><td align="center">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;">
      <tr><td style="background:#6a9462;padding:24px;text-align:center;">
        <div style="font-size:13px;letter-spacing:2px;color:#e3efdf;text-transform:uppercase;">New order</div>
        <div style="font-size:26px;font-weight:700;color:#ffffff;margin-top:4px;">Vy's Cafe 🍵</div>
      </td></tr>
      <tr><td style="padding:24px 28px 8px;">
        <div style="font-size:22px;font-weight:700;color:#2f4a2b;">${esc(customer)}</div>
        <div style="font-size:14px;color:#5d6b59;margin-top:4px;">${n} drink${n === 1 ? '' : 's'} · ${esc(when)}</div>
        <div style="display:inline-block;margin-top:12px;background:#e3efdf;color:#2f4a2b;font-weight:600;font-size:14px;padding:6px 12px;border-radius:999px;">${paid} paid ✓</div>
      </td></tr>
      <tr><td style="padding:8px 28px 24px;"><table width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr>
      <tr><td style="padding:16px 28px;background:#f4f7f1;text-align:center;font-size:12px;color:#8a9886;">Paid online through Stripe</td></tr>
    </table>
  </td></tr></table></body></html>`;

  const text = [
    `New order for ${customer} (${paid} paid)`,
    ...items.map((it, i) => `${i + 1}. ${it.name}: ${it.detail}`),
  ].join('\n');

  return { subject: `🍵 ${customer} · ${n} drink${n === 1 ? '' : 's'} · ${paid} paid`, html, text };
}

exports.handler = async (event) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET || process.env.stripe_webhook_secret;
  const resendKey = process.env.RESEND_API_KEY || process.env.resend_api_key;
  const to = process.env.ORDER_EMAIL_TO || process.env.order_email_to;
  if (!secret || !resendKey || !to) return { statusCode: 500, body: 'Not configured' };

  const payload = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  if (!verify(payload, event.headers['stripe-signature'], secret)) return { statusCode: 400, body: 'Bad signature' };

  const evt = JSON.parse(payload);
  if (evt.type !== 'checkout.session.completed' && evt.type !== 'checkout.session.async_payment_succeeded') {
    return { statusCode: 200, body: 'ignored' };
  }
  const session = evt.data.object;
  if (session.payment_status !== 'paid') return { statusCode: 200, body: 'unpaid' };

  const { subject, html, text } = buildEmail(session);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `order-${session.id}`,
    },
    body: JSON.stringify({
      from: process.env.ORDER_EMAIL_FROM || process.env.order_email_from || "Vy's Cafe <onboarding@resend.dev>",
      to: [to],
      subject,
      html,
      text,
    }),
  });
  if (!res.ok) {
    console.error('Resend failed', res.status, await res.text());
    return { statusCode: 500, body: 'Email failed' }; // Stripe retries automatically
  }
  return { statusCode: 200, body: 'ok' };
};

exports.buildEmail = buildEmail;
