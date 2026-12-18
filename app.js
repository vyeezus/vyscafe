// ─── DRINK DATA ──────────────────────────────────────────────
// Base list: drinks-data.js. Which drinks are hidden: menu-config.json in the repo (edit via admin page → GitHub).
let DRINKS = {};

function cloneDrinks(base) {
  return JSON.parse(JSON.stringify(base));
}

function buildDrinksFromHidden(base, hiddenList) {
  const hidden = new Set(hiddenList || []);
  const out = {};
  for (const cat of Object.keys(base)) {
    out[cat] = (base[cat] || []).filter((d) => !hidden.has(d.id)).map((d) => ({ ...d }));
  }
  return out;
}

async function initMenu() {
  const base = window.BASE_DRINKS;
  if (!base) {
    console.error('BASE_DRINKS missing — load drinks-data.js before app.js');
    DRINKS = { matcha: [], jasmine: [], other_tea: [] };
    return;
  }
  let hidden = [];
  try {
    const res = await fetch(`menu-config.json?_=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const j = await res.json();
      hidden = Array.isArray(j.hidden) ? j.hidden : [];
    }
  } catch (_) {}
  DRINKS = buildDrinksFromHidden(cloneDrinks(base), hidden);
  renderDrinks();
}

const TOPPINGS = [
  { id: 'boba', label: 'Boba Pearls', icon: '⚫' },
  { id: 'lychee', label: 'Lychee Jelly', icon: '⚪' },
];

const ICE_LEVELS = ['Low', 'Regular', 'Extra'];
const SUGAR_LEVELS = ['No', 'Low', 'Regular', 'Extra'];

// ─── STATE ───────────────────────────────────────────────────
let cart = [];
let modal = { drink: null, sugar: 'Regular', toppings: [], milk: 'Oat', ice: 'Regular', qty: 1, creamTop: false };
let activeCategory = 'matcha';

// ─── DOM ─────────────────────────────────────────────────────
const grids = {
  matcha: document.getElementById('grid-matcha'),
  jasmine: document.getElementById('grid-jasmine'),
  other_tea: document.getElementById('grid-other-tea'),
};

const cartDrawer = document.getElementById('cart-drawer');
const cartOverlay = document.getElementById('cart-overlay');
const cartItems = document.getElementById('cart-items');
const cartCount = document.getElementById('cart-count');
const cartTotalEl = document.getElementById('cart-total-val');
const modalOverlay = document.getElementById('modal-overlay');
const sugarContainer = document.getElementById('sugar-container');
const toppingsContainer = document.getElementById('toppings-container');
const toppingsSection = document.getElementById('toppings-section');
const iceContainer = document.getElementById('ice-container');
const modalName = document.getElementById('modal-name');
const modalDesc = document.getElementById('modal-desc');
const modalIcon = document.getElementById('modal-icon');
const qtyNum = document.getElementById('qty-num');
const heroTitle = document.getElementById('hero-title');
const confirmOverlay = document.getElementById('confirm-overlay');
const toast = document.getElementById('toast');

// ─── RENDER DRINKS ───────────────────────────────────────────
const CUSTOM_IMAGES = {
  bs: './brown_sugar.png',
  ein: './matcha_einspanner_cup.jpg',
  reg: './regular_matcha_cup.jpg',
  str: './str_matcha_cup.jpg',
  bbm: './blueberry_matcha_cup.jpg',
  jas: './jas_matcha_cup.jpg',
  pan: './pandan_matcha_cup.jpg',
  map: './maple_matcha_cup.jpg',
  jstr: './strawberry_jasmine_clear.jpg',
  jman: './mango_jasmine_clear.jpg',
  jpas: './passionfruit_jasmine_clear.jpg',
  jgam: './green_apple_mango_jasmine_clear.jpg',
  tt: './thai_tea_clear.jpg',
  tg: './thai_green_tea_clear.jpg',
  jh: './honey_jasmine_clear.jpg',
  coc: './coconut_cloud_cup.jpg',
  ube: './ube_matcha_cup.jpg',
  bct: './banana_bread_matcha_v2.jpg',
};

/** Product photos with alpha — skip multiply so transparent PNGs render correctly */
const CUSTOM_IMG_NO_MULTIPLY = new Set([]);

function getSVG(id, large) {
  if (CUSTOM_IMAGES[id]) {
    const noMultiply = CUSTOM_IMG_NO_MULTIPLY.has(id);
    const blend = noMultiply ? '' : ' mix-blend-mode: multiply;';
    return `<img src="${CUSTOM_IMAGES[id]}?v=3538" style="width:${large ? 100 : 72}px;height:${large ? 120 : 86}px;object-fit:contain; transform: scale(1.75);${blend}" alt="Drink">`;
  }
  const svg = (typeof DRINK_SVGS !== 'undefined' && DRINK_SVGS[id]) || '';
  if (!svg) return `<div style="width:${large ? 100 : 72}px;height:${large ? 120 : 86}px;background:rgba(106,148,98,0.1);border-radius:12px;"></div>`;
  if (!large) {
    return svg.replace(/width="80"/, 'width="72"').replace(/height="96"/, 'height="86"');
  }
  return svg.replace(/width="80"/, 'width="100"').replace(/height="96"/, 'height="120"');
}

// Display only; the real price is set in netlify/functions/stripe-checkout.js
const PRICE_PER_DRINK = 8;
const PRICE_LABEL = '$' + PRICE_PER_DRINK;
// Drinks with a different base price (also set in netlify/functions/stripe-checkout.js)
const DRINK_PRICES = { reg: 7 };
const drinkBasePrice = (d) => (d && DRINK_PRICES[d.id] != null ? DRINK_PRICES[d.id] : PRICE_PER_DRINK);
const EXTRA_MATCHA_PRICE = 1; // also set in netlify/functions/stripe-checkout.js
const CREAM_TOP_PRICE = 0.5; // also set in netlify/functions/stripe-checkout.js
const itemPrice = (it) => drinkBasePrice(it.drink) + (it.extraMatcha ? EXTRA_MATCHA_PRICE : 0) + (it.creamTop ? CREAM_TOP_PRICE : 0);
const fmtPrice = (n) => '$' + (Number.isInteger(n) ? n : n.toFixed(2));

function renderDrinks() {
  Object.keys(DRINKS).forEach(cat => {
    const grid = grids[cat];
    if (!grid) return;
    grid.innerHTML = DRINKS[cat].map(d => `
      <div class="drink-card${d.unavailable ? ' unavailable' : ''}" data-id="${d.id}" data-cat="${cat}" tabindex="${d.unavailable ? '-1' : '0'}" role="button" aria-label="${d.unavailable ? d.name + ' (currently unavailable)' : 'Customize ' + d.name}"${d.unavailable ? ' aria-disabled="true"' : ''}>
        <div class="card-svg">${getSVG(d.id, false)}</div>
        <div class="card-body">
          <div class="card-name">${d.popular ? '<span class="tag-favorite"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L15 12L12 22L9 12L12 2Z M2 12L12 15L22 12L12 9L2 12Z"></path></svg></span>' : ''}${d.name}</div>
          ${d.seasonal || d.tag ? `<div class="card-badges">${d.seasonal ? '<div class="tag-seasonal">Seasonal</div>' : ''}${d.tag ? `<div class="tag-seasonal">${d.tag}</div>` : ''}</div>` : ''}
          ${d.unavailable ? '<div class="card-badges"><div class="tag-unavailable">Unavailable</div></div>' : ''}
          <div class="card-price">${fmtPrice(drinkBasePrice(d))}</div>
        </div>
        <div class="card-hint">${d.unavailable ? 'Currently unavailable' : 'Customize ✦'}</div>
      </div>`).join('');
    grid.querySelectorAll('.drink-card').forEach(card => {
      card.addEventListener('click', () => openModal(card.dataset.id, card.dataset.cat));
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') openModal(card.dataset.id, card.dataset.cat); });
    });
  });
}

// ─── TABS ────────────────────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    activeCategory = btn.dataset.cat;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.category-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('panel-' + activeCategory).classList.add('active');

    // Update Hero Title
    if (activeCategory === 'matcha') {
      heroTitle.innerHTML = '<em>matcha</em> menu';
    } else {
      heroTitle.innerHTML = '<em>beyond</em> matcha';
    }
  });
});

// ─── MODAL ───────────────────────────────────────────────────
function openModal(id, cat) {
  const drink = DRINKS[cat].find(d => d.id === id);
  if (!drink || drink.unavailable) return;
  modal = { drink, cat, sugar: 'Regular', toppings: [], milk: 'Oat', ice: 'Regular', qty: 1, extraMatcha: false, creamTop: false };

  modalName.textContent = drink.name;
  
  let extraDesc = '';
  if (['jas', 'pan'].includes(id) || drink.oatMilkNote) {
    extraDesc = ' (automatically comes with oat milk)';
  }
  modalDesc.textContent = drink.desc + extraDesc;
  
  modalIcon.innerHTML = getSVG(drink.id, true);
  qtyNum.textContent = '1';

  renderSugar();
  renderToppings(cat);
  renderMilk();
  renderIce();
  renderExtraMatcha(cat);
  renderCreamTop();
  updateAddBtn();

  modalOverlay.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  modalOverlay.classList.remove('open');
  document.body.style.overflow = '';
}

document.getElementById('modal-close').addEventListener('click', closeModal);
modalOverlay.addEventListener('click', e => { if (e.target === modalOverlay) closeModal(); });

// Sugar
// Only these drinks can be made with no sugar
const NO_SUGAR_OK = new Set(['reg', 'jas', 'pan']);

function renderSugar() {
  const levels = modal.drink && NO_SUGAR_OK.has(modal.drink.id) ? SUGAR_LEVELS : SUGAR_LEVELS.filter(l => l !== 'No');
  sugarContainer.innerHTML = levels.map(s => `
    <button class="milk-opt${s === 'Regular' ? ' selected' : ''}" data-sugar="${s}">${s}</button>`).join('');
  sugarContainer.querySelectorAll('[data-sugar]').forEach(btn => {
    btn.addEventListener('click', () => {
      modal.sugar = btn.dataset.sugar;
      sugarContainer.querySelectorAll('[data-sugar]').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });
}

// Toppings
function renderToppings(cat) {
  const isMatcha = cat === 'matcha';
  toppingsSection.style.display = isMatcha ? 'none' : '';

  if (isMatcha) return;

  toppingsContainer.innerHTML = TOPPINGS.map(t => `
    <button class="topping-chip" data-top="${t.id}" aria-pressed="false">
      <span>${t.icon}</span> ${t.label}
    </button>`).join('');
  toppingsContainer.querySelectorAll('.topping-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const top = btn.dataset.top;
      if (modal.toppings.includes(top)) {
        modal.toppings = modal.toppings.filter(t => t !== top);
        btn.classList.remove('selected');
      } else {
        modal.toppings.push(top);
        btn.classList.add('selected');
      }
    });
  });
}

// Milk
const milkSection = document.getElementById('milk-section');

/** Drinks that use oat milk but do not show the milk info block (tea / coconut / fixed recipes). */
const DRINK_IDS_WITHOUT_MILK = ['jstr', 'jman', 'jpas', 'jgam', 'jas', 'coc', 'pan', 'tt', 'tg'];

function drinkShowsMilkNote(drink) {
  if (!drink) return false;
  if (drink.hideMilk === true) return false;
  return !DRINK_IDS_WITHOUT_MILK.includes(drink.id);
}

function renderMilk() {
  const show = drinkShowsMilkNote(modal.drink);
  milkSection.style.display = show ? '' : 'none';
  if (!show) return;
  modal.milk = 'Oat';
}

// Ice Level
function renderIce() {
  iceContainer.innerHTML = ICE_LEVELS.map(lvl => `
    <button class="milk-opt${lvl === 'Regular' ? ' selected' : ''}" data-ice="${lvl}">${lvl}</button>`).join('');
  iceContainer.querySelectorAll('[data-ice]').forEach(btn => {
    btn.addEventListener('click', () => {
      modal.ice = btn.dataset.ice;
      iceContainer.querySelectorAll('[data-ice]').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });
}

// Extra Matcha (matcha drinks only)
const extraMatchaSection = document.getElementById('extra-matcha-section');
const extraMatchaDivider = document.getElementById('extra-matcha-divider');
const extraMatchaBtn = document.getElementById('extra-matcha-btn');

function renderExtraMatcha(cat) {
  const isMatcha = cat === 'matcha';
  extraMatchaSection.style.display = isMatcha ? '' : 'none';
  extraMatchaDivider.style.display = isMatcha ? '' : 'none';
  // Reset toggle
  modal.extraMatcha = false;
  extraMatchaBtn.classList.remove('selected');
  extraMatchaBtn.setAttribute('aria-pressed', 'false');
}

extraMatchaBtn.addEventListener('click', () => {
  modal.extraMatcha = !modal.extraMatcha;
  extraMatchaBtn.classList.toggle('selected', modal.extraMatcha);
  extraMatchaBtn.setAttribute('aria-pressed', String(modal.extraMatcha));
  updateAddBtn();
});

// Cream top (every drink except ones that already come with a cream top)
const DRINK_IDS_WITH_CREAM_TOP = new Set(['coc', 'ube', 'ein']);
const creamTopSection = document.getElementById('cream-top-section');
const creamTopDivider = document.getElementById('cream-top-divider');
const creamTopBtn = document.getElementById('cream-top-btn');

function renderCreamTop() {
  const show = !!modal.drink && !DRINK_IDS_WITH_CREAM_TOP.has(modal.drink.id);
  creamTopSection.style.display = show ? '' : 'none';
  creamTopDivider.style.display = show ? '' : 'none';
  modal.creamTop = false;
  creamTopBtn.classList.remove('selected');
  creamTopBtn.setAttribute('aria-pressed', 'false');
}

creamTopBtn.addEventListener('click', () => {
  modal.creamTop = !modal.creamTop;
  creamTopBtn.classList.toggle('selected', modal.creamTop);
  creamTopBtn.setAttribute('aria-pressed', String(modal.creamTop));
  updateAddBtn();
});

function updateAddBtn() {
  document.getElementById('add-to-order').textContent = 'Add to Order · ' + fmtPrice(itemPrice(modal));
}

document.getElementById('qty-minus').addEventListener('click', () => {
  if (modal.qty > 1) { modal.qty--; qtyNum.textContent = modal.qty; }
});
document.getElementById('qty-plus').addEventListener('click', () => {
  modal.qty++; qtyNum.textContent = modal.qty;
});

// Add to order
document.getElementById('add-to-order').addEventListener('click', () => {
  const { drink, cat, sugar, toppings, milk, ice, qty, extraMatcha, creamTop } = modal;
  const tops = toppings.map(t => TOPPINGS.find(x => x.id === t));
  for (let i = 0; i < qty; i++) {
    cart.push({ id: Date.now() + i, drink, sugar, toppings: tops, milk, ice, extraMatcha, creamTop: !!creamTop && !DRINK_IDS_WITH_CREAM_TOP.has(drink.id) });
  }
  closeModal();
  renderCart();
  showToast(`${drink.name} added!`);
});

// ─── CART ────────────────────────────────────────────────────
function renderCart() {
  const count = cart.length;
  cartCount.textContent = count;
  cartCount.classList.toggle('visible', count > 0);

  const orderNameSection = document.getElementById('cart-name-section');

  if (cart.length === 0) {
    cartItems.innerHTML = `<div class="cart-empty"><div class="empty-icon">🍃</div><p>Your order is empty</p></div>`;
    if (cartTotalEl) cartTotalEl.closest('.cart-total').style.display = 'none';
    if (orderNameSection) orderNameSection.style.display = 'none';
  } else {
    if (cartTotalEl) cartTotalEl.closest('.cart-total').style.display = 'flex';
    if (orderNameSection) orderNameSection.style.display = 'block';
    cartItems.innerHTML = cart.map(item => `
      <div class="cart-item" data-cart-id="${item.id}">
        <div class="cart-item-icon">${getSVG(item.drink.id, false)}</div>
        <div class="cart-item-info">
          <div class="cart-item-name">${item.drink.name} · ${fmtPrice(itemPrice(item))}</div>
          <div class="cart-item-detail">
            Sugar: ${item.sugar} · Ice: ${item.ice}
            ${item.extraMatcha ? '<br>+ Extra Matcha (+$1)' : ''}
            ${item.creamTop ? '<br>+ Cream top (+$0.50)' : ''}
            ${item.toppings.length ? '<br>+ ' + item.toppings.map(t => t.label).join(', ') : ''}
          </div>
        </div>
        <button class="cart-item-remove" data-remove="${item.id}" aria-label="Remove">✕</button>
      </div>`).join('');
    cartItems.querySelectorAll('.cart-item-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        cart = cart.filter(c => c.id !== parseInt(btn.dataset.remove));
        renderCart();
      });
    });
  }
  document.getElementById('place-order-btn').disabled = cart.length === 0;
  if (cartTotalEl) cartTotalEl.textContent = '$' + cart.reduce((sum, i) => sum + itemPrice(i), 0).toFixed(2);
}

function openCart() {
  cartDrawer.classList.add('open');
  cartOverlay.classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeCart() {
  cartDrawer.classList.remove('open');
  cartOverlay.classList.remove('open');
  document.body.style.overflow = '';
}

document.getElementById('cart-btn').addEventListener('click', openCart);
document.getElementById('cart-close').addEventListener('click', closeCart);
cartOverlay.addEventListener('click', closeCart);

document.getElementById('place-order-btn').addEventListener('click', async () => {
  const nameInput = document.getElementById('order-name');
  const customerName = nameInput ? nameInput.value.trim() : '';

  if (!customerName) {
    showToast("Please enter your name!");
    nameInput.focus();
    return;
  }

  const btn = document.getElementById('place-order-btn');
  btn.disabled = true;
  btn.textContent = 'Opening checkout...';
  try {
    const res = await fetch('/.netlify/functions/stripe-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: customerName,
        items: cart.map(i => ({
          id: i.drink.id,
          name: i.drink.name,
          extraMatcha: !!i.extraMatcha,
          creamTop: !!i.creamTop,
          detail: [
            `Sugar: ${i.sugar}`, `Ice: ${i.ice}`,
            i.extraMatcha ? 'Extra matcha' : '',
            i.creamTop ? 'Cream top' : '',
            ...i.toppings.map(t => t.label),
          ].filter(Boolean).join(', '),
        })),
      }),
    });
    const data = await res.json();
    if (!data.url) throw new Error(data.error || 'Checkout failed');
    window.location.href = data.url;
  } catch (err) {
    console.error(err);
    showToast('Could not start payment. Please try again.', 3500);
    btn.textContent = 'Pay & Place Order';
    btn.disabled = cart.length === 0;
  }
});

// Back from Stripe: confirm payment and show the thank-you (the order email is sent by the server webhook).
async function handlePaymentReturn() {
  const params = new URLSearchParams(location.search);
  const sessionId = params.get('session_id');
  if (params.get('paid') !== '1' || !sessionId) return;
  history.replaceState({}, '', location.pathname);
  if (localStorage.getItem('emailed_' + sessionId)) return;
  try {
    const res = await fetch('/.netlify/functions/stripe-checkout?session_id=' + encodeURIComponent(sessionId));
    const { paid } = await res.json();
    if (!paid) { showToast('Payment not completed.', 3500); return; }
    localStorage.setItem('emailed_' + sessionId, '1');
    confirmOverlay.classList.add('open');
  } catch (err) {
    console.error(err);
    showToast('Could not confirm payment. Check your email receipt.', 4000);
  }
}
document.getElementById('confirm-close').addEventListener('click', () => {
  confirmOverlay.classList.remove('open');
});

// ─── TOAST ───────────────────────────────────────────────────
let toastTimer;
function showToast(msg, durationMs = 2200) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), durationMs);
}

// ─── INIT ────────────────────────────────────────────────────
(async () => {
  await initMenu();
  renderDrinks();
  renderCart();
  handlePaymentReturn();
})();
