// Creates a Stripe Checkout session (POST) or verifies one (GET ?session_id=).
// Needs env var STRIPE_SECRET_KEY (use an sk_test_ key until you go live).
// Price is set here on the server so customers can't change it.
const PRICE_CENTS = 800; // $8 per drink
// Drinks with a different base price, by drink id
const DRINK_PRICE_CENTS = { reg: 700 };
const baseCents = (id) =>
  typeof id === 'string' && Object.prototype.hasOwnProperty.call(DRINK_PRICE_CENTS, id) ? DRINK_PRICE_CENTS[id] : PRICE_CENTS;
const EXTRA_MATCHA_CENTS = 100; // +$1 for extra matcha
const CREAM_TOP_CENTS = 50; // +$0.50 for cream top
const API = 'https://api.stripe.com/v1';

const json = (status, body) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const stripe = (path, key, params) =>
  fetch(API + path, {
    method: params ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      ...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: params ? params.toString() : undefined,
  }).then(r => r.json());

exports.handler = async (event) => {
  const key = process.env.STRIPE_SECRET_KEY || process.env.stripe_secret_key;
  if (!key) return json(500, { error: 'Payments are not configured yet.' });

  if (event.httpMethod === 'GET') {
    const id = (event.queryStringParameters || {}).session_id;
    if (!id || !/^cs_[A-Za-z0-9_]+$/.test(id)) return json(400, { error: 'Bad session' });
    const s = await stripe(`/checkout/sessions/${id}`, key);
    return json(200, { paid: s.payment_status === 'paid' });
  }

  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  let body;
  try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Bad request' }); }
  const items = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
  const name = String(body.name || '').slice(0, 30);
  if (!items.length || !name) return json(400, { error: 'Missing name or items' });

  const origin = event.headers.origin || `https://${event.headers.host}`;
  const p = new URLSearchParams();
  p.set('mode', 'payment');
  p.set('success_url', `${origin}/?paid=1&session_id={CHECKOUT_SESSION_ID}`);
  p.set('cancel_url', `${origin}/`);
  p.set('payment_intent_data[description]', `Vy's Cafe order for ${name}`);
  p.set('metadata[customer]', name);
  items.forEach((it, i) => {
    // Order details ride along on the session so the webhook can email them.
    p.set(`metadata[item_${i + 1}]`, `${String(it.name || 'Drink')} | ${String(it.detail || '')}`.slice(0, 480));
    p.set(`line_items[${i}][quantity]`, '1');
    p.set(`line_items[${i}][price_data][currency]`, 'usd');
    p.set(`line_items[${i}][price_data][unit_amount]`, String(baseCents(it.id) + (it.extraMatcha === true ? EXTRA_MATCHA_CENTS : 0) + (it.creamTop === true ? CREAM_TOP_CENTS : 0)));
    p.set(`line_items[${i}][price_data][product_data][name]`, String(it.name || 'Drink').slice(0, 100));
    if (it.detail) p.set(`line_items[${i}][price_data][product_data][description]`, String(it.detail).slice(0, 300));
  });

  const s = await stripe('/checkout/sessions', key, p);
  if (!s.url) return json(502, { error: (s.error && s.error.message) || 'Could not start checkout' });
  return json(200, { url: s.url });
};
