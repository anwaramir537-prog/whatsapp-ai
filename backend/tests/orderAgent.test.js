// Order Agent v1 tests — run: node --test backend/tests/orderAgent.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseOrderIntent, normalizePhone, needsEscalation, isStatusQuery, transition,
} = require('../services/orderAgent');

const PRODUCTS = [
  { _id: 'p1', name: 'Kaala Suit', price: 2500, stock: 10, category: 'kapray', keywords: 'black suit' },
  { _id: 'p2', name: 'Safed Kurta', price: 1800, stock: 0, category: 'kapray', keywords: 'white kurta' },
];

test('intent: "2 kaale suit bhej do" pehchana jata hai', () => {
  const p = parseOrderIntent('2 kaale suit bhej do');
  assert.equal(p.intent, true);
  assert.equal(p.quantity, 2);
  assert.match(p.productHint, /kaale suit/);
});

test('intent: aam sawal order nahi banta', () => {
  assert.equal(parseOrderIntent('suit ki price kya hai?').intent, false);
  assert.equal(parseOrderIntent('Assalam o alaikum').intent, false);
  assert.equal(transition(null, 'Assalam o alaikum', { products: PRODUCTS }), null);
});

test('phone validation', () => {
  assert.equal(normalizePhone('0300-1234567'), '03001234567');
  assert.equal(normalizePhone('+92 300 1234567'), '03001234567');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone('04235781234'), null);
});

test('escalation: discount/refund par agent khud faisla nahi karta', () => {
  assert.ok(needsEscalation('discount do'));
  assert.ok(needsEscalation('mera refund chahiye'));
  const r = transition(null, 'discount do, phir order karoon ga', { products: PRODUCTS });
  assert.equal(r.action, 'escalate');
});

test('status query pehchani jati hai', () => {
  assert.equal(isStatusQuery('mera order kahan hai?'), true);
});

test('poora order: product+qty pehle message se, phir naam/address/phone/confirm', () => {
  let r = transition(null, '2 kaale suit bhej do', { products: PRODUCTS });
  assert.equal(r.state.step, 'name'); // product + quantity dono mil gaye
  assert.equal(r.state.unitPrice, 2500);

  r = transition(r.state, 'Ali Raza', { products: PRODUCTS });
  assert.equal(r.state.step, 'address');

  r = transition(r.state, 'ghar', { products: PRODUCTS }); // adhura address
  assert.equal(r.state.step, 'address');
  assert.match(r.reply, /mukammal/);

  r = transition(r.state, 'House 12, Gali 3, Lahore', { products: PRODUCTS });
  assert.equal(r.state.step, 'phone');

  r = transition(r.state, '12345', { products: PRODUCTS }); // ghalat phone
  assert.equal(r.state.step, 'phone');

  r = transition(r.state, '0300 1234567', { products: PRODUCTS });
  assert.equal(r.state.step, 'confirm');
  assert.match(r.reply, /Rs\. 2500 x 2 = Rs\. 5000/);

  r = transition(r.state, 'haan', { products: PRODUCTS });
  assert.equal(r.action, 'save_order');
  assert.equal(r.order.quantity, 2);
  assert.equal(r.order.total, 5000);
  assert.equal(r.order.phone, '03001234567');
  assert.match(r.order.orderNumber, /^WA-[A-Z0-9]{6}$/);
  assert.match(r.reply, new RegExp(r.order.orderNumber));
});

test('stock khatam ho to sach batata hai, order nahi leta', () => {
  const r = transition(null, '1 safed kurta bhej do', { products: PRODUCTS });
  assert.equal(r.state.step, 'product');
  assert.match(r.reply, /stock filhal khatam/);
  assert.equal(r.action, null);
});

test('list mein na ho to price invent nahi karta', () => {
  let r = transition(null, 'order karna hai', { products: PRODUCTS });
  assert.equal(r.state.step, 'product');
  r = transition(r.state, 'neeli topi', { products: PRODUCTS });
  assert.equal(r.state.step, 'quantity');
  r = transition(r.state, '3', { products: PRODUCTS });
  r = transition(r.state, 'Sara Khan', { products: PRODUCTS });
  r = transition(r.state, 'Flat 4, Block B, Karachi', { products: PRODUCTS });
  r = transition(r.state, '03211234567', { products: PRODUCTS });
  assert.equal(r.state.step, 'confirm');
  assert.doesNotMatch(r.reply, /Rs\./); // koi banayi hui price nahi
  r = transition(r.state, 'haan', { products: PRODUCTS });
  assert.equal(r.order.total, null);
  assert.equal(r.order.unitPrice, null);
});

test('cancel aur confirm par "nahi" dobara shuru karta hai', () => {
  let r = transition(null, 'order karna hai', { products: PRODUCTS });
  r = transition(r.state, 'cancel', { products: PRODUCTS });
  assert.equal(r.action, 'cancel');
});
