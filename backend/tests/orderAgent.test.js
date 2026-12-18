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

test('list mein na ho to order nahi banta, clarification milti hai (2026-12-18)', () => {
  let r = transition(null, 'order karna hai', { products: PRODUCTS });
  assert.equal(r.state.step, 'product');
  r = transition(r.state, 'neeli topi', { products: PRODUCTS });
  assert.equal(r.state.step, 'product');
  assert.equal(r.state.product, '');
  assert.match(r.reply, /list mein nahi mila/);
  assert.match(r.reply, /Kaala Suit/);
  // Doosri dafa bhi garbage -> seller escalate, order phir bhi nahi.
  r = transition(r.state, 'stars pe bhejo number', { products: PRODUCTS });
  assert.equal(r.action, 'escalate');
  assert.equal(r.state.step, 'escalated');
  assert.equal(r.order, undefined);
});

test('seller ki product list khaali ho to escalate, invent nahi', () => {
  const r = transition(null, '2 kaale suit bhej do', { products: [] });
  assert.equal(r.action, 'escalate');
  assert.equal(r.order, undefined);
});

test('garbage naam/address reject, 2 koshishon par park + alert (WA-524005 bug)', () => {
  let r = transition(null, '1 kaala suit bhej do', { products: PRODUCTS });
  assert.equal(r.state.step, 'name');
  r = transition(r.state, 'nargis baby record airport', { products: PRODUCTS });
  assert.equal(r.state.step, 'name');
  assert.equal(r.state.name, '');
  r = transition(r.state, 'Shukriya message ke liye confirm kar dein', { products: PRODUCTS });
  assert.equal(r.action, 'park_order');
  assert.equal(r.state.step, 'pending_contact');
  assert.match(r.escalateReason, /naam/);
  // Park ke baad sahi naam aye to flow wahin se aage.
  r = transition(r.state, 'Nargis Bibi', { products: PRODUCTS });
  assert.equal(r.state.step, 'address');
  r = transition(r.state, 'Shukriya message ke liye yeh baat confirm kar ke jaldi jawab deta hoon', { products: PRODUCTS });
  assert.equal(r.state.step, 'address');
  assert.equal(r.state.address, '');
  r = transition(r.state, 'House 5, Gali 2, Multan', { products: PRODUCTS });
  assert.equal(r.state.step, 'phone');
});

test('forwarded bot summary naya order nahi banti', () => {
  const summary = 'Order ki tafseel ye hai:\nProduct: stars pe bhejo number\nQuantity: 1\nNaam: nargis baby record airport\nAddress: Shukriya message ke liye\nPhone: 03455101283\n\nKya ye theek hai? Confirm karne ke liye "haan" likh dein';
  // Order nahi banta; graceful jawab milta hai taake fallback loop na ho.
  const r1 = transition(null, summary, { products: PRODUCTS });
  assert.ok(r1 && !r1.order && r1.action === null && r1.state === null);
  const confirmMsg = 'Mubarak ho! Aap ka order confirm ho gaya hai. Aap ka order number hai: WA-524005. Hamari team jald hi aap se rabta karegi.';
  const r2 = transition(null, confirmMsg, { products: PRODUCTS });
  assert.ok(r2 && !r2.order && r2.action === null && r2.state === null);
});

test('idempotency: confirm ke baad dobara haan/summary par naya order nahi', () => {
  let r = transition(null, '1 kaala suit bhej do', { products: PRODUCTS });
  r = transition(r.state, 'Ali Raza', { products: PRODUCTS });
  r = transition(r.state, 'House 12, Gali 3, Lahore', { products: PRODUCTS });
  r = transition(r.state, '03001234567', { products: PRODUCTS });
  r = transition(r.state, 'haan', { products: PRODUCTS });
  assert.equal(r.action, 'save_order');
  const done = r.state;
  const again = transition(done, 'haan', { products: PRODUCTS });
  assert.equal(again.action, null);
  assert.match(again.reply, /pehle hi confirm/);
  assert.match(again.reply, new RegExp(done.lastOrderNumber));
  const echo = transition(done, 'Mubarak ho! Aap ka order confirm ho gaya hai. Aap ka order number hai: WA-524005.', { products: PRODUCTS });
  assert.equal(echo.action, null);
  assert.doesNotMatch(echo.reply, /naam likh|address likh/);
});

test('confirm par garbage state dobara validate hoti hai', () => {
  const garbage = { step: 'confirm', product: 'stars pe bhejo number', quantity: 1, name: 'nargis baby record airport', address: 'Shukriya message ke liye confirm kar ke jawab deta hoon', phone: '03455101283', unitPrice: null };
  const r = transition(garbage, 'haan', { products: PRODUCTS });
  assert.notEqual(r.action, 'save_order');
  assert.equal(r.order, undefined);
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

test('round2: Naam Ok aur address product-jumla reject (2026-12-18 live bug)', () => {
  const { isSaneName, isSaneAddress } = require('../services/orderAgent');
  assert.equal(isSaneName('Ok', 'Kale suit'), false);
  assert.equal(isSaneName('haan'), false);
  assert.equal(isSaneName('Ali'), true);
  assert.equal(isSaneName('Ali Raza', 'Kaala Suit'), true);
  assert.equal(isSaneAddress('Mujhe Kale suit chieay'), false);
  assert.equal(isSaneAddress('House 12, Gali 3, Lahore'), true);
  // Poora flow: Ok naam par rukay, product-jumla address par rukay.
  let r = transition(null, 'Mujhe Kale suit chieay 2', { products: PRODUCTS });
  if (!r.state.product) r = transition(r.state, 'kaala suit', { products: PRODUCTS });
  r = transition(r.state, 'Ok', { products: PRODUCTS });
  assert.equal(r.state.step, 'name');
  assert.equal(r.state.name, '');
  r = transition(r.state, 'Ali Raza', { products: PRODUCTS });
  assert.equal(r.state.step, 'address');
  r = transition(r.state, 'Mujhe Kale suit chieay', { products: PRODUCTS });
  assert.equal(r.state.step, 'address');
  assert.equal(r.state.address, '');
  // Purani garbage state confirm screen se bhi wapas jaye.
  const garbage = { step: 'confirm', product: 'Kaala Suit', quantity: 2, name: 'Ok', address: 'Mujhe Kale suit chieay', phone: '03109278378', unitPrice: 2500 };
  const g = transition(garbage, 'haan', { products: PRODUCTS });
  assert.notEqual(g.action, 'save_order');
  assert.equal(g.state.step, 'name');
});

test('khaali Products list: fresh aur purani state dono par summary kabhi nahi (2026-12-18)', () => {
  // Fresh exact case: dashboard Products & Stock (0).
  const fresh = transition(null, 'Mujhe Kale suit chieay', { products: [] });
  assert.equal(fresh.action, 'escalate');
  assert.equal(fresh.state.step, 'escalated');
  assert.equal(fresh.order, undefined);
  assert.doesNotMatch(fresh.reply, /Order ki tafseel/);
  assert.match(fresh.reply, /team se confirm/);
  assert.match(fresh.escalateReason, /Products list khaali/);

  // Purani active state (guardrail se pehle bani) naam wale step par:
  // khaali list par naam/address lene ke bajaye foran escalate.
  const stale = { step: 'name', product: 'Kale suit', quantity: 2, name: '', address: '', phone: '' };
  const s = transition(stale, 'Ali Raza', { products: [] });
  assert.equal(s.action, 'escalate');
  assert.equal(s.order, undefined);
  assert.doesNotMatch(s.reply, /Order ki tafseel/);

  // Purani confirm state, sahi naam/address/phone ke bawajood:
  // khaali list par summary/confirm kabhi nahi.
  const staleConfirm = { step: 'confirm', product: 'Kale suit', quantity: 2, name: 'Ali Raza', address: 'House 12, Gali 3, Lahore', phone: '03109278378', unitPrice: null };
  const c = transition(staleConfirm, 'haan', { products: [] });
  assert.equal(c.action, 'escalate');
  assert.equal(c.order, undefined);
  assert.doesNotMatch(c.reply, /order confirm ho gaya/);
});

test('soft name: Nargis Baby / Ali / Nargis Bibi qabool, Ok/haan reject (2026-12-18)', () => {
  const { isSaneName } = require('../services/orderAgent');
  assert.equal(isSaneName('Nargis Baby', 'Kaala Suit'), true);
  assert.equal(isSaneName('Ali', 'Kaala Suit'), true);
  assert.equal(isSaneName('Nargis Bibi', 'Kaala Suit'), true);
  assert.equal(isSaneName('Ok', 'Kaala Suit'), false);
  assert.equal(isSaneName('haan', 'Kaala Suit'), false);
  assert.equal(isSaneName('Ali123', 'Kaala Suit'), false);
  assert.equal(isSaneName('Kaala Suit', 'Kaala Suit'), false);
  assert.equal(isSaneName('Shukriya message ke liye confirm kar dein', 'Kaala Suit'), false);
  // Exact live case: pehle ghalat naam, phir 'nargis baby' — order
  // address par jaye, park/escalate bilkul na ho.
  let r = transition(null, '1 kaala suit bhej do', { products: PRODUCTS });
  assert.equal(r.state.step, 'name');
  r = transition(r.state, 'nargis record', { products: PRODUCTS });
  assert.equal(r.state.step, 'name');
  r = transition(r.state, 'nargis baby', { products: PRODUCTS });
  assert.equal(r.state.step, 'address');
  assert.equal(r.state.name, 'nargis baby');
  assert.equal(r.action, null);
  assert.equal(r.escalateReason, undefined);
});

test('soft name: mukhtalif naam qabool, jawab wale alfaaz reject', () => {
  const { isSaneName } = require('../services/orderAgent');
  for (const name of ['Ali','Fatima Bibi','Nargis Baby','Ahmed Raza Khan','Fatima','Chotu','Billo Rani','Muhammad Ahmed Raza Khan','Ayesha','Haji Sahib'])
    assert.equal(isSaneName(name, 'Kaala Suit'), true, name);
  for (const bad of ['Ok','haan','theek hai','theek','yes','ji','shukriya','order','Ali123','mujhe chahiye'])
    assert.equal(isSaneName(bad, 'Kaala Suit'), false, bad);
  // Har naam flow ko address tak le jaye, escalation na ho.
  for (const name of ['Fatima Bibi','Ahmed Raza Khan','Chotu']) {
    let r = transition(null, '1 kaala suit bhej do', { products: PRODUCTS });
    r = transition(r.state, name, { products: PRODUCTS });
    assert.equal(r.state.step, 'address', name);
    assert.equal(r.action, null, name);
  }
});
