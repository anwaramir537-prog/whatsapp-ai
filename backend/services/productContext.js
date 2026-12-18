// Product conversation memory (Nasir, 2026-12-18): customer pehle
// "black suit chahiye" bole, bot Kale Suit ki price bataye, phir
// customer sirf "order karna hai" bole — bot ko yaad hona chahiye ke
// baat Kale Suit ki ho rahi thi. Ye context Chat document mein
// (userId + contactId) save hota hai, is liye server restart ke baad
// bhi rehta hai aur har customer ka context alag hota hai.
//
// Safety: context mein sirf product ka naam/id rakha jata hai; price
// aur stock hamesha seller ki maujooda Products list se dobara liye
// jate hain. Context wala product list se ghayab ho to context ignore.

const CONTEXT_TTL_MS = 24 * 60 * 60 * 1000; // 24 ghantay, phir expire

function contextExpiry(now = Date.now()) {
  return new Date(now + CONTEXT_TTL_MS).toISOString();
}

function isContextExpired(context, now = Date.now()) {
  if (!context || !context.product) return true;
  const exp = context.expiresAt ? new Date(context.expiresAt).getTime() : NaN;
  if (!Number.isFinite(exp)) return true;
  return exp <= now;
}

// Naya recognized product context mein dalo. explicitChange ("actually
// white suit chahiye") par purane candidates saaf; warna recent
// candidates yaad rakho taake ambiguity par clarification ho sake.
function rememberProduct(context, product, { explicitChange = false, quantity = null, now = Date.now() } = {}) {
  const prev = !explicitChange && !isContextExpired(context, now) ? context : null;
  const names = [];
  const push = (n) => { if (n && !names.includes(n)) names.push(n); };
  if (prev) {
    for (const c of prev.candidates || []) push(c);
    push(prev.product);
  }
  push(product.name);
  return {
    product: product.name,
    productId: product._id ? String(product._id) : null,
    quantity: quantity || (prev && prev.product === product.name ? prev.quantity || null : null),
    candidates: names.slice(-3),
    updatedAt: new Date(now).toISOString(),
    expiresAt: contextExpiry(now),
  };
}

// Context ka product seller ki maujooda list mein hai ya nahi.
// Price/stock list se hi aye ga, context se kabhi nahi.
function resolveContextProduct(context, products, now = Date.now()) {
  if (isContextExpired(context, now) || !Array.isArray(products)) return null;
  return products.find((p) => p && p.name === context.product) || null;
}

function resolveCandidates(context, products, now = Date.now()) {
  if (isContextExpired(context, now) || !Array.isArray(products)) return [];
  const names = [...new Set([...(context.candidates || []), context.product].filter(Boolean))];
  return names
    .map((n) => products.find((p) => p && p.name === n))
    .filter(Boolean);
}

module.exports = {
  CONTEXT_TTL_MS, contextExpiry, isContextExpired,
  rememberProduct, resolveContextProduct, resolveCandidates,
};
