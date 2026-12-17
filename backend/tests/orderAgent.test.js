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

test('phone: har format qabool (loop bug fix 2026-12-17)', () => {
  for (const input of [
    '03001234567', '0300-1234567', '0300 123 4567', '+92 300 1234567',
    '923001234567', '0092 300 1234567', '۰۳۰۰۱۲۳۴۵۶۷', '٠٣٠٠١٢٣٤٥٦٧',
    'mera number 03001234567 hai', 'ghar 12, mera number +92-300-1234567 hai',
    'sifar teen sifar sifar aik do teen char paanch chhe saat', '3001234567',
  ]) assert.equal(normalizePhone(input), '03001234567', input);
  assert.equal(normalizePhone('0300123456'), null);
  assert.equal(normalizePhone('koi number nahi'), null);
});

function toPhoneStep() {
  let r = transition(null, '2 kaale suit bhej do', { products: PRODUCTS });
  r = transition(r.state, 'Ali Raza', { products: PRODUCTS });
  r = transition(r.state, 'House 12, Gali 3, Lahore', { products: PRODUCTS });
  assert.equal(r.state.step, 'phone');
  return r.state;
}

test('phone loop breaker: 2nd dafa text ki hidayat, 3rd dafa park + escalate', () => {
  let state = toPhoneStep();
  let r = transition(state, '123', { products: PRODUCTS });
  assert.match(r.reply, /sahi nahi lag raha/);
  r = transition(r.state, 'abc', { products: PRODUCTS });
  assert.match(r.reply, /text mein likh/);
  assert.equal(r.action, null);
  r = transition(r.state, 'xyz', { products: PRODUCTS });
  assert.equal(r.action, 'park_order');
  assert.equal(r.state.step, 'pending_contact');
  assert.equal(r.order.status, 'pending_contact');
  assert.match(r.escalateReason, /pending_contact/);
  // Park ke baad aam message loop nahi banata, FAQ ko milta hai.
  assert.equal(transition(r.state, 'price kya hai?', { products: PRODUCTS }), null);
  // Sahi number aye to wahin se confirm.
  const resumed = transition(r.state, 'mera number 0300 1234567 hai', { products: PRODUCTS });
  assert.equal(resumed.state.step, 'confirm');
  assert.equal(resumed.state.phone, '03001234567');
  assert.equal(resumed.state.phoneAttempts, 0);
});
