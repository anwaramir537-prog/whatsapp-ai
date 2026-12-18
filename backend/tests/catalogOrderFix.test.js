// 2026-12-18 live transcript fixes: collection/color/photo par website
// deflection, "Lawan suit" par AI ka khud order confirm + payment, aur
// "kala suit order karna hai" price-loop.
const test = require('node:test');
const assert = require('node:assert');
const { catalogReply, colorReply, photoReply, CATALOG, COLOR_Q, PHOTO_Q, EXPLICIT_ORDER } = require('../utils/catalogReply');
const { transition } = require('../services/orderAgent');
const { rememberProduct } = require('../services/productContext');
const { buildAIPrompt, buildSmartPrompt } = require('../utils/prompt');

const PRODUCTS = [
  { _id: 'p1', name: 'Kale Suit', price: 4500, stock: 20, category: 'kapray', description: 'Kala rang, cotton' },
  { _id: 'p2', name: 'Ladies Lawn Suit', price: 3800, stock: 15, category: 'kapray', description: 'Gulabi aur safed rang' },
  { _id: 'p3', name: 'Safed Shalwar Kameez', price: 3200, stock: 25, category: 'kapray', description: '' },
];

test('collection dikhao: WhatsApp par naam+price list, website nahi', () => {
  assert.equal(CATALOG.test('Collection dikhao'), true);
  const r = catalogReply('Collection dikhao', PRODUCTS);
  assert.match(r, /Kale Suit — Rs\. 4500/);
  assert.match(r, /Ladies Lawn Suit — Rs\. 3800/);
  assert.doesNotMatch(r, /https?:|website/i);
});

test('kaun si product available / kya sell: catalog intent', () => {
  for (const t of ['Aapke pass kaun si product available Hain', 'Aap kaya sell karte Hain']) {
    assert.equal(CATALOG.test(t), true, t);
    assert.match(catalogReply(t, PRODUCTS), /Kale Suit/);
  }
});

test('suit ki photo bhejo: suit list naam+price ke saath', () => {
  assert.equal(PHOTO_Q.test('Suit ki photo bhejo na'), true);
  const r = photoReply('Suit ki photo bhejo na', PRODUCTS);
  assert.match(r, /Kale Suit — Rs\. 4500/);
  assert.match(r, /Ladies Lawn Suit — Rs\. 3800/);
  assert.doesNotMatch(r, /https?:|website/i);
});

test('color sawal: rang sirf naam/description se, ghalat product nahi', () => {
  assert.equal(COLOR_Q.test('Color kaun-kaun se maujud Hain aapke pass'), true);
  const r = colorReply('Color kaun-kaun se maujud Hain aapke pass', PRODUCTS, null);
  assert.match(r, /Kale Suit.*rang: kala/);
  assert.match(r, /Ladies Lawn Suit.*rang: safed, gulabi/);
  assert.doesNotMatch(r, /https?:|website/i);
  // Context product ke rang darj na hon to invent nahi
  const r2 = colorReply('is ke color kaun se hain', PRODUCTS, { name: 'T-Shirt Plain', price: 1200, stock: 40, description: '' });
  assert.match(r2, /darj nahi hain/);
  assert.doesNotMatch(r2, /T-Shirt Plain — Rs\. 1200 mein ye rang/);
});

test('kala suit order karna hai: explicit order, flow naam se shuru, loop nahi', () => {
  assert.equal(EXPLICIT_ORDER.test('Kala suit order karna hai'), true);
  const r = transition(null, 'Kala suit order karna hai', { products: PRODUCTS });
  assert.equal(r.state.product, 'Kale Suit');
  assert.equal(r.state.quantity, 1);
  assert.equal(r.state.step, 'name');
  assert.match(r.reply, /naam likh dein/);
  assert.doesNotMatch(r.reply, /order karna hai" likh dein/);
});

test('ambiguity ke baad "Lawan suit": Lawn match, naam manga, confirm/payment nahi', () => {
  let ctx = rememberProduct(null, PRODUCTS[0]);
  ctx = rememberProduct(ctx, PRODUCTS[1]);
  const amb = transition(null, 'Order karna hai', { products: PRODUCTS, productContext: ctx });
  assert.match(amb.reply, /Konsa order/);
  const r = transition(null, 'Lawan suit', { products: PRODUCTS, productContext: amb.productContext });
  assert.equal(r.state.product, 'Ladies Lawn Suit');
  assert.equal(r.state.quantity, 1);
  assert.equal(r.state.step, 'name');
  assert.match(r.reply, /naam likh dein/);
  assert.doesNotMatch(r.reply, /confirm|JazzCash|SadaPay|payment/i);
  assert.equal(r.action, null);
});

test('poora order summary+haan ke baghair confirm nahi hota', () => {
  let r = transition(null, 'Lawan suit order karna hai', { products: PRODUCTS });
  r = transition(r.state, 'Nargis Baby', { products: PRODUCTS, productContext: r.productContext });
  assert.equal(r.state.step, 'address');
  r = transition(r.state, 'House 12, Gali 3, Lahore', { products: PRODUCTS, productContext: r.productContext });
  assert.equal(r.state.step, 'phone');
  r = transition(r.state, '0300 1234567', { products: PRODUCTS, productContext: r.productContext });
  assert.equal(r.state.step, 'confirm');
  assert.match(r.reply, /Ladies Lawn Suit/);
  assert.match(r.reply, /Rs\. 3800 x 1 = Rs\. 3800/);
  assert.match(r.reply, /"haan"/);
  assert.equal(r.action, null); // summary par order save nahi
  r = transition(r.state, 'haan', { products: PRODUCTS, productContext: r.productContext });
  assert.equal(r.action, 'save_order');
});

test('AI prompt: order confirm/payment mana, collection website par nahi', () => {
  for (const prompt of [
    buildAIPrompt({ userMessage: 'Lawan suit', products: PRODUCTS }),
    buildSmartPrompt({ userMessage: 'Collection dikhao', products: PRODUCTS }),
  ]) {
    assert.match(prompt, /Order kabhi khud confirm mat karo/);
    assert.match(prompt, /payment \(JazzCash\/SadaPay\/advance\) kabhi mat maango/);
    assert.match(prompt, /website par mat bhejo/);
  }
});
