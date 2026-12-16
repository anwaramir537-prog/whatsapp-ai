// Order Agent core (Nasir, 2026-12-16): pure, testable logic for taking a
// WhatsApp order end to end. No DB, no network here — orderFlow.js is the
// adapter that loads state/products, calls transition(), and saves.
//
// Safety rules baked in:
// - Price/stock only ever come from the seller's own Products list.
//   An unmatched product is kept as plain text with NO price invented.
// - Discount / refund / payment disputes are never decided by the agent:
//   transition() returns action 'escalate' so the seller is alerted.
// - Incomplete details are re-asked, never guessed.

const QTY_WORDS = {
  ek: 1, aik: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4,
  four: 4, paanch: 5, panch: 5, five: 5, chhe: 6, six: 6, saat: 7, seven: 7,
  aath: 8, eight: 8, nau: 9, nine: 9, dus: 10, das: 10, ten: 10,
};

const ORDER_WORDS = /\b(order|book|booking|mangwana|mangwa|bhej)\b|آرڈر|بکنگ/i;
const WANT_WORDS = /\b(chahiye|chahye|lena hai|leina hai)\b/i;
const CANCEL = /\b(cancel|rehne dein|rehne do|nahi chahiye|nahin chahiye|band karein)\b/i;
const YES = /^(haan|han|ji|yes|theek|theek hai|ok|okay|confirm|bilkul|sahi hai|g)\b/i;
const NO = /^(nahi|nahin|no|galat|ghalat)\b/i;
const STATUS_QUERY = /\b(mera order|order status|order kahan|parcel kahan|delivery kab|order kab|tracking)\b/i;

// Money decisions the agent must never make alone.
const ESCALATION = [
  { reason: 'Customer discount maang raha hai.', re: /\b(discount|kam kar|kam karo|qeemat kam|price kam|offer lagao|sasta)\b/i },
  { reason: 'Customer refund maang raha hai.', re: /\b(refund|paisay wapis|paise wapis|paisay wapas|paise wapas|return karna|wapis karna)\b/i },
  { reason: 'Customer payment ki baat kar raha hai.', re: /\b(payment kar di|payment bhej|advance bhej|jazzcash|easypaisa|screenshot bhej)\b/i },
];

function needsEscalation(text) {
  const hit = ESCALATION.find((e) => e.re.test(String(text || '')));
  return hit ? hit.reason : null;
}

function isStatusQuery(text) {
  return STATUS_QUERY.test(String(text || ''));
}

function extractQuantity(text) {
  const t = String(text || '').toLowerCase();
  const digit = t.match(/\b(\d{1,2})\b(?!\s*(rupees|rs|%))/);
  if (digit) {
    const n = parseInt(digit[1], 10);
    if (n >= 1 && n <= 99) return n;
  }
  for (const [word, n] of Object.entries(QTY_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(t)) return n;
  }
  return null;
}

const FILLER = /\b(mujhe|mujhy|please|plz|order|book|booking|karna|karna hai|karein|karo|kar dein|kar do|mangwana|mangwa|bhej|do|dein|dena|chahiye|chahye|lena|hai|ye|yeh|wala|wali|piece|pieces|adad|ka|ki|ke)\b/gi;

function productHint(text) {
  const hint = String(text || '')
    .replace(/\b\d{1,2}\b/g, ' ')
    .replace(new RegExp(`\\b(${Object.keys(QTY_WORDS).join('|')})\\b`, 'gi'), ' ')
    .replace(FILLER, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return hint.length >= 3 ? hint : '';
}

// "2 kaale suit bhej do" / "order karna hai" / "ek piece chahiye"
function parseOrderIntent(text) {
  const t = String(text || '');
  const quantity = extractQuantity(t);
  const hint = productHint(t);
  const intent =
    ORDER_WORDS.test(t) ||
    (WANT_WORDS.test(t) && (quantity !== null || hint.length >= 3) && !/\b(price|qeemat|rate|maloomat|info)\b/i.test(t));
  return { intent, quantity, productHint: intent ? hint : '' };
}

function tokens(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
}

// Match against the seller's own product list only. Ambiguous tie -> null,
// so the agent asks instead of guessing.
function matchProduct(hint, products) {
  if (!hint || !Array.isArray(products) || !products.length) return null;
  const q = new Set(tokens(hint));
  let best = null, bestScore = 0, tied = false;
  for (const p of products) {
    const words = tokens(`${p.name} ${p.category || ''} ${p.keywords || ''}`);
    const score = words.filter((w) => q.has(w)).length;
    if (score > bestScore) { best = p; bestScore = score; tied = false; }
    else if (score === bestScore && score > 0) tied = true;
  }
  return best && bestScore >= 1 && !tied ? best : null;
}

// Pakistani mobile: 03xx-xxxxxxx or +92 3xx xxxxxxx -> "03xxxxxxxxx", else null.
function normalizePhone(text) {
  const digits = String(text || '').replace(/\D/g, '');
  let n = digits;
  if (n.startsWith('92') && n.length === 12) n = '0' + n.slice(2);
  return /^03\d{9}$/.test(n) ? n : null;
}

function makeOrderNumber(seed) {
  const base = String(seed || `${Date.now()}${Math.random()}`).replace(/[^a-z0-9]/gi, '');
  return `WA-${base.slice(-6).toUpperCase().padStart(6, '0')}`;
}

function blankState() {
  return { step: 'product', product: '', productId: null, unitPrice: null, quantity: null, name: '', address: '', phone: '' };
}

function nextMissing(state) {
  if (!state.product) return 'product';
  if (!state.quantity) return 'quantity';
  if (!state.name) return 'name';
  if (!state.address) return 'address';
  if (!state.phone) return 'phone';
  return 'confirm';
}

function askFor(step, state) {
  switch (step) {
    case 'product': return 'Bohat shukriya! Main aap ka order note kar leta hun. Aap konsi cheez order karna chahenge? Product ka naam likh dein.';
    case 'quantity': return `Theek hai, "${state.product}" note kar liya. Kitni quantity chahiye? Sirf number likh dein, masalan 1 ya 2.`;
    case 'name': return 'Ab apna naam likh dein, taake parcel par sahi naam likha jaye.';
    case 'address': return 'Shukriya. Ab apna mukammal address likh dein (ghar number, gali/mohalla, sheher), taake delivery asaan ho.';
    case 'phone': return 'Ab apna mobile number likh dein (masalan 03001234567), taake delivery wala rabta kar sake.';
    default: return '';
  }
}

function confirmText(state) {
  const lines = ['Order ki tafseel ye hai:', `Product: ${state.product}`, `Quantity: ${state.quantity}`];
  if (state.unitPrice) {
    lines.push(`Price: Rs. ${state.unitPrice} x ${state.quantity} = Rs. ${state.unitPrice * state.quantity}`);
  }
  lines.push(`Naam: ${state.name}`, `Address: ${state.address}`, `Phone: ${state.phone}`);
  lines.push('', 'Kya ye theek hai? Confirm karne ke liye "haan" likh dein, ya tabdeeli ke liye "nahi" likh dein.');
  return lines.join('\n');
}

function applyProduct(state, hint, products) {
  const matched = matchProduct(hint, products);
  if (matched) {
    if (matched.stock !== undefined && matched.stock !== null && Number(matched.stock) <= 0) {
      return { outOfStock: matched.name };
    }
    state.product = matched.name;
    state.productId = matched._id ? String(matched._id) : null;
    state.unitPrice = matched.price ? Number(matched.price) : null;
  } else {
    // Not in the seller's list: keep the customer's words, invent no price.
    state.product = hint;
    state.productId = null;
    state.unitPrice = null;
  }
  return {};
}

// Pure state machine. state=null means no active order.
// Returns { state, reply, action, order?, escalateReason? } or null when
// this message is not order-related (let FAQ/smart reply handle it).
function transition(state, text, { products = [] } = {}) {
  const clean = String(text || '').trim();
  const active = state && state.step && state.step !== 'done';

  const escalation = needsEscalation(clean);
  if (escalation && (active || ORDER_WORDS.test(clean) || /\b(refund|discount)\b/i.test(clean))) {
    return {
      state: active ? state : null,
      reply: 'Ji bilkul, ye baat main hamari team se confirm kar ke aap ko batata hun. Meharbani karke thora intezar karein, team jald jawab degi. Shukriya!',
      action: 'escalate',
      escalateReason: escalation,
    };
  }

  if (!active) {
    const parsed = parseOrderIntent(clean);
    if (!parsed.intent) return null;
    const next = blankState();
    if (parsed.quantity) next.quantity = parsed.quantity;
    if (parsed.productHint) {
      const r = applyProduct(next, parsed.productHint, products);
      if (r.outOfStock) {
        next.product = ''; next.unitPrice = null; next.productId = null;
        next.step = 'product';
        return { state: next, reply: `Maazrat, "${r.outOfStock}" ka stock filhal khatam hai. Aap koi aur cheez order karna chahenge? Product ka naam likh dein.`, action: null };
      }
    }
    next.step = nextMissing(next);
    const intro = next.product
      ? `Bohat shukriya! "${next.product}"${next.quantity ? ` x ${next.quantity}` : ''} note kar liya. `
      : '';
    return { state: next, reply: intro + askFor(next.step, next), action: null };
  }

  if (CANCEL.test(clean)) {
    return { state: { step: 'done' }, reply: 'Theek hai, order cancel kar diya hai. Jab bhi zaroorat ho, hum hazir hain. Shukriya!', action: 'cancel' };
  }

  const next = { ...blankState(), ...state };

  if (next.step === 'product') {
    const parsed = parseOrderIntent(clean);
    if (parsed.quantity && !next.quantity) next.quantity = parsed.quantity;
    const hint = parsed.productHint || clean;
    const r = applyProduct(next, hint, products);
    if (r.outOfStock) {
      next.product = ''; next.unitPrice = null; next.productId = null;
      return { state: next, reply: `Maazrat, "${r.outOfStock}" ka stock filhal khatam hai. Aap koi aur cheez order karna chahenge? Product ka naam likh dein.`, action: null };
    }
  } else if (next.step === 'quantity') {
    const q = extractQuantity(clean);
    if (!q) return { state: next, reply: 'Meharbani karke quantity sirf number mein likh dein, masalan 1 ya 2.', action: null };
    next.quantity = q;
  } else if (next.step === 'name') {
    if (clean.length < 2 || /^\d+$/.test(clean)) {
      return { state: next, reply: 'Meharbani karke apna sahi naam likh dein.', action: null };
    }
    next.name = clean;
  } else if (next.step === 'address') {
    if (clean.length < 12 || clean.split(/\s+/).length < 2) {
      return { state: next, reply: 'Address thora mukammal likh dein (ghar number, gali/mohalla, sheher), taake delivery mein mushkil na ho.', action: null };
    }
    next.address = clean;
  } else if (next.step === 'phone') {
    const phone = normalizePhone(clean);
    if (!phone) {
      return { state: next, reply: 'Ye number sahi nahi lag raha. Apna mobile number is tarah likh dein: 03001234567', action: null };
    }
    next.phone = phone;
  } else if (next.step === 'confirm') {
    if (YES.test(clean)) {
      const order = {
        customerName: next.name,
        product: next.product,
        quantity: next.quantity,
        phone: next.phone,
        address: next.address,
        unitPrice: next.unitPrice,
        total: next.unitPrice ? next.unitPrice * next.quantity : null,
        orderNumber: makeOrderNumber(),
      };
      return {
        state: { step: 'done' },
        reply: `Mubarak ho! Aap ka order confirm ho gaya hai. Aap ka order number hai: ${order.orderNumber}. Hamari team jald hi aap se rabta karke delivery ki tafseel bata degi. Shukriya!`,
        action: 'save_order',
        order,
      };
    }
    if (NO.test(clean)) {
      const fresh = blankState();
      return { state: fresh, reply: 'Koi baat nahi, dobara shuru karte hain. ' + askFor('product', fresh), action: null };
    }
    return { state: next, reply: 'Meharbani karke "haan" likh kar confirm karein, ya "nahi" likh kar dobara shuru karein.', action: null };
  }

  next.step = nextMissing(next);
  return {
    state: next,
    reply: next.step === 'confirm' ? confirmText(next) : askFor(next.step, next),
    action: null,
  };
}

module.exports = {
  parseOrderIntent, matchProduct, normalizePhone, makeOrderNumber,
  needsEscalation, isStatusQuery, extractQuantity, transition,
};
