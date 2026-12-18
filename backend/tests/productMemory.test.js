// Product Conversation Memory tests (Nasir, 2026-12-18):
// black suit -> bot Kale Suit Rs.4500 -> "order karna hai" par bot
// usay product ka naam samajh raha tha. Ab recognized product
// per-customer context (Chat document, DB-backed) mein save hota hai.
// Run: node --test backend/tests/productMemory.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { transition } = require('../services/orderAgent');
const {
  rememberProduct, resolveContextProduct, isContextExpired, CONTEXT_TTL_MS,
} = require('../services/productContext');

const PRODUCTS = [
  { _id: 'p1', name: 'Kale Suit', price: 4500, stock: 20, category: 'kapray' },
  { _id: 'p2', name: 'Safed Shalwar Kameez', price: 3200, stock: 25, category: 'kapray' },
  { _id: 'p3', name: 'T-Shirt Plain', price: 1200, stock: 40, category: 'kapray' },
];
const KALE = PRODUCTS[0];
const SAFED = PRODUCTS[1];

function ctxFor(product, opts) {
  return rememberProduct(null, product, opts);
}

test('black suit context -> "order karna hai" Kale Suit ka order banta hai', () => {
  const ctx = ctxFor(KALE);
  const r = transition(null, 'order karna hai', { products: PRODUCTS, productContext: ctx });
  assert.equal(r.state.product, 'Kale Suit');
  assert.equal(r.state.unitPrice, 4500);
  assert.equal(r.state.step, 'quantity');
  assert.doesNotMatch(r.reply, /list mein nahi mila/);
});

test('"book kar dein" aur "haan chahiye" bhi context se samjhe jate hain', () => {
  for (const msg of ['book kar dein', 'haan chahiye', 'yehi wala']) {
    const r = transition(null, msg, { products: PRODUCTS, productContext: ctxFor(KALE) });
    assert.equal(r.state.product, 'Kale Suit', msg);
  }
});

test('Kale Suit -> "quantity 2" quantity set, agla step naam', () => {
  const r = transition(null, 'quantity 2', { products: PRODUCTS, productContext: ctxFor(KALE) });
  assert.equal(r.state.product, 'Kale Suit');
  assert.equal(r.state.quantity, 2);
  assert.equal(r.state.step, 'name');
});

test('Kale Suit -> seedha address, address note, quantity poochha jata hai', () => {
  const r = transition(null, 'House 12, Gali 3, Mohalla Islam Nagar, Lahore', {
    products: PRODUCTS, productContext: ctxFor(KALE),
  });
  assert.equal(r.state.product, 'Kale Suit');
  assert.match(r.state.address, /Lahore/);
  // House 12 ka 12 quantity nahi — quantity abhi maloom nahi, wohi poochhi jati hai
  assert.equal(r.state.quantity, null);
  assert.equal(r.state.step, 'quantity');
  assert.match(r.reply, /Kitni quantity/);
});

test('Kale Suit -> "actually white suit chahiye" context badal jata hai', () => {
  // White suit list mein Safed Shalwar Kameez se match hota hai
  // (safed + kapra category); explicit change par purana context saaf.
  const r = transition(null, 'actually safed shalwar kameez chahiye', {
    products: PRODUCTS, productContext: ctxFor(KALE),
  });
  assert.equal(r.state.product, 'Safed Shalwar Kameez');
  assert.deepEqual(r.productContext.candidates, ['Safed Shalwar Kameez']);
});

test('order ke beech product change, customer maloomat mix nahi hoti', () => {
  let r = transition(null, 'order karna hai', { products: PRODUCTS, productContext: ctxFor(KALE) });
  r = transition(r.state, '2', { products: PRODUCTS, productContext: r.productContext });
  assert.equal(r.state.step, 'name');
  r = transition(r.state, 'actually safed shalwar kameez chahiye', {
    products: PRODUCTS, productContext: r.productContext,
  });
  assert.equal(r.state.product, 'Safed Shalwar Kameez');
  assert.equal(r.state.quantity, 2);
  assert.equal(r.state.step, 'name');
});

test('do products discuss -> ambiguous follow-up par clarification', () => {
  let ctx = ctxFor(KALE);
  ctx = rememberProduct(ctx, SAFED); // doosra product bhi discuss hua
  const r = transition(null, 'order karna hai', { products: PRODUCTS, productContext: ctx });
  assert.match(r.reply, /Kale Suit/);
  assert.match(r.reply, /Safed Shalwar Kameez/);
  assert.match(r.reply, /Konsa order/);
  assert.equal(r.productContext.awaitingClarification, true);
  // Clarification ka jawab: sirf naam
  const r2 = transition(null, 'Kale Suit', { products: PRODUCTS, productContext: r.productContext });
  assert.equal(r2.state.product, 'Kale Suit');
  assert.equal(r2.state.quantity, 1); // clarification selection = aik piece, seedha naam
  assert.equal(r2.state.step, 'name');
});

test('bot ka apna reply kabhi order intent/confirmation nahi banta', () => {
  const botReply = 'Ji haan, Kale Suit available hai. Is ki price Rs. 4500 hai. Order karne ke liye "order karna hai" likh dein.';
  const r = transition(null, botReply, { products: PRODUCTS, productContext: ctxFor(KALE) });
  assert.equal(r.action, null);
  assert.equal(r.state, null); // naya order nahi bana
});

test('alag customers ka context alag rehta hai', () => {
  const ctxA = ctxFor(KALE);
  const ctxB = ctxFor(SAFED);
  const rA = transition(null, 'order karna hai', { products: PRODUCTS, productContext: ctxA });
  const rB = transition(null, 'order karna hai', { products: PRODUCTS, productContext: ctxB });
  assert.equal(rA.state.product, 'Kale Suit');
  assert.equal(rB.state.product, 'Safed Shalwar Kameez');
  // Bina context wale customer ko doosre ka product nahi milta
  const rNone = transition(null, 'order karna hai', { products: PRODUCTS, productContext: null });
  assert.equal(rNone.state.product, '');
  assert.equal(rNone.state.step, 'product');
});

test('context DB round-trip (restart/session reload) ke baad bhi rehta hai', () => {
  const ctx = ctxFor(KALE, { quantity: 2 });
  const reloaded = JSON.parse(JSON.stringify(ctx)); // Mongo save/load jaisa
  assert.equal(resolveContextProduct(reloaded, PRODUCTS).name, 'Kale Suit');
  const r = transition(null, 'order karna hai', { products: PRODUCTS, productContext: reloaded });
  assert.equal(r.state.product, 'Kale Suit');
  assert.equal(r.state.quantity, 2);
  assert.equal(r.state.step, 'name');
});

test('expire hua context ignore hota hai', () => {
  const past = Date.now() - CONTEXT_TTL_MS - 1000;
  const ctx = rememberProduct(null, KALE, { now: past });
  assert.equal(isContextExpired(ctx), true);
  const r = transition(null, 'order karna hai', { products: PRODUCTS, productContext: ctx });
  assert.equal(r.state.product, '');
  assert.equal(r.state.step, 'product');
});

test('context product list se ghayab ho to guess nahi hota', () => {
  const ctx = ctxFor(KALE);
  const withoutKale = PRODUCTS.filter((p) => p.name !== 'Kale Suit');
  const r = transition(null, 'order karna hai', { products: withoutKale, productContext: ctx });
  assert.equal(r.state.product, '');
});

test('purani atki state (step=product) + "order karna hai" loop nahi banta', () => {
  const stuck = { step: 'product', product: '', quantity: null, name: '', address: '', phone: '' };
  const r = transition(stuck, 'order karna hai', { products: PRODUCTS, productContext: ctxFor(KALE) });
  assert.equal(r.state.product, 'Kale Suit');
  assert.doesNotMatch(r.reply, /list mein nahi mila/);
});

test('poora flow context se order number tak, phir context saaf', () => {
  let r = transition(null, 'order karna hai', { products: PRODUCTS, productContext: ctxFor(KALE) });
  r = transition(r.state, '2', { products: PRODUCTS, productContext: r.productContext });
  r = transition(r.state, 'Ali Raza', { products: PRODUCTS, productContext: r.productContext });
  r = transition(r.state, 'House 12, Gali 3, Lahore', { products: PRODUCTS, productContext: r.productContext });
  r = transition(r.state, '0300 1234567', { products: PRODUCTS, productContext: r.productContext });
  assert.equal(r.state.step, 'confirm');
  assert.match(r.reply, /Rs\. 4500 x 2 = Rs\. 9000/);
  r = transition(r.state, 'haan', { products: PRODUCTS, productContext: r.productContext });
  assert.equal(r.action, 'save_order');
  assert.equal(r.order.product, 'Kale Suit');
  assert.equal(r.productContext, null);
});
