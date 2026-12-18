// 2026-12-18 live bugs: (1) 'black suit' Kale Suit se match nahi hua,
// (2) voice 4500 ghalat parhti thi, (3) bot apni baat ko order samajhta
// tha. Fix har seller ki sheet ke liye general hai.
const test = require('node:test');
const assert = require('node:assert');
const { matchProduct } = require('../utils/productMatch');
const { transition, isBotEcho } = require('../services/orderAgent');
const { sanitizeForSpeech, numberToUrduWords, spokenAmountsMatch } = require('../utils/spokenVersion');

const kapray = [
  { name: 'Kale Suit', price: 4500, stock: 20, category: 'Gents' },
  { name: 'Safed Shalwar Kameez', price: 3200, stock: 25 },
  { name: 'Ladies 3 Piece Suit', price: 5500, stock: 10 },
  { name: 'Neela Kurta', price: 2500, stock: 15 },
];
const electronics = [
  { name: 'Wireless Earbuds Pro', price: 3500, stock: 30, category: 'Audio' },
  { name: 'Fast Charger 65W', price: 1800, stock: 50 },
  { name: 'Smart Watch Series 8', price: 6500, stock: 12 },
];
const cosmetics = [
  { name: 'Gulabi Lipstick Matte', price: 850, stock: 40 },
  { name: 'Vitamin C Cream', price: 1200, stock: 25 },
  { name: 'Oud Perfume 50ml', price: 2800, stock: 8 },
];

test('black suit = Kale Suit (exact live case)', () => {
  assert.equal(matchProduct('black suit', kapray).name, 'Kale Suit');
  assert.equal(matchProduct('kala suit chahiye', kapray).name, 'Kale Suit');
  assert.equal(matchProduct('کالے سوٹ', kapray).name, 'Kale Suit');
  assert.equal(matchProduct('white shalwar kameez', kapray).name, 'Safed Shalwar Kameez');
  assert.equal(matchProduct('blue kurta', kapray).name, 'Neela Kurta');
  assert.equal(matchProduct('ladies suit', kapray).name, 'Ladies 3 Piece Suit');
});

test('doosri dukaanon ki sheet bhi chalti hai', () => {
  assert.equal(matchProduct('earbuds', electronics).name, 'Wireless Earbuds Pro');
  assert.equal(matchProduct('mobile charger', electronics).name, 'Fast Charger 65W');
  assert.equal(matchProduct('ghari', electronics).name, 'Smart Watch Series 8');
  assert.equal(matchProduct('pink lipstick', cosmetics).name, 'Gulabi Lipstick Matte');
  assert.equal(matchProduct('itar', cosmetics).name, 'Oud Perfume 50ml');
  assert.equal(matchProduct('cream', cosmetics).name, 'Vitamin C Cream');
});

test('spelling ghalti aur tie par guess nahi', () => {
  assert.equal(matchProduct('black sute', kapray).name, 'Kale Suit');
  assert.equal(matchProduct('suit', kapray), null); // do suit hain, poochho
  assert.equal(matchProduct('pizza', kapray), null);
});

test('order flow: black suit order note hota hai, escalate nahi', () => {
  const r = transition(null, 'Mujhe black suit chahiye', { products: kapray });
  assert.ok(r && r.state.product === 'Kale Suit');
  assert.notEqual(r.action, 'escalate');
});

test('bot ki apni baat order nahi banti', () => {
  const echoes = [
    'Ji haan, Kale Suit available hai. Is ki price Rs. 4500 hai. Order karne ke liye "order karna hai" likh dein.',
    'Maazrat, "جی ہاں کالے سوٹ اویلیبل ہے" hamari list mein nahi mila. Hamare paas ye hai: Kale Suit.',
    'Shukriya message ke liye! Ye baat confirm karke jald jawab deta hoon 🙏',
    'Maazrat, ye product hamari list mein samajh nahi aya. Main hamari team ko bata deta hun.',
  ];
  for (const e of echoes) {
    assert.equal(isBotEcho(e), true, e);
    const r = transition(null, e, { products: kapray });
    assert.ok(!r || (r.action !== 'save_order' && r.action !== 'escalate' && !r.order), e);
  }
});

test('voice price alfaaz mein: 4500 = چار ہزار پانچ سو روپے', () => {
  assert.equal(numberToUrduWords(4500), 'چار ہزار پانچ سو');
  assert.equal(numberToUrduWords(999), 'نو سو ننانوے');
  assert.equal(numberToUrduWords(125000), 'ایک لاکھ پچیس ہزار');
  const spoken = sanitizeForSpeech('Ji haan, Kale Suit available hai. Is ki price Rs. 4500 hai.');
  assert.ok(spoken.includes('چار ہزار پانچ سو روپے'), spoken);
  assert.ok(!/\d/.test(spoken), spoken);
  assert.equal(spokenAmountsMatch(spoken, 'قیمت چار ہزار پانچ سو روپے ہے'), true);
});
