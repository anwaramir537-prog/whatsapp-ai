// 2026-12-29 05:10 retest: queued demo messages + stored name "Hi".
// Transcript: shop website -> Online shop -> Wahab -> summary confirm
// -> "Iska demo bhej do website ka" / "Website ki picture bhejo"
// (deploy queue, 16 min purani) -> FAQ price jawab, poster nahi,
// "Wahab bhai" nahi. Phir "Website ke liye demo de de".
const assert = require('assert');
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req.endsWith('models/ProductMedia') || req.endsWith('models/FAQ')) return {};
  return origLoad.call(this, req, ...rest);
};
const { wantsMedia, requestedKind, pickMedia } = require('../services/productMedia');
const { createInboundGuard } = require('../utils/inboundGuard');
const { recoverCustomerName, addressFor, humanFirst, isValidCustomerName } = require('../utils/customerName');
const { transition } = require('../services/orderAgent');

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('PASS', name); };

// Media intent: exact transcript + nearby variants + Urdu script
for (const s of ['Iska demo bhej do website ka', 'Website ki picture bhejo', 'Website ke liye demo de de',
  'demo milega', 'demo send karo', 'demo hai', 'ڈیمو بھیج دو', 'تصویر بھیج دو', 'Demo bhej do', 'picture hai']) {
  t(`wantsMedia: ${s}`, () => assert.strictEqual(wantsMedia(s), true));
}
t('demo = image kind', () => assert.strictEqual(requestedKind('Website ke liye demo de de'), 'image'));
t('urdu video kind', () => assert.strictEqual(requestedKind('ویڈیو بھیج دو'), 'video'));
t('price sawal media nahi', () => assert.strictEqual(wantsMedia('online shop website ki price kya hai'), false));

// Queued live message deploy ke baad stale drop na ho; replay phir bhi band
t('16 min purani notify message process hogi', () => {
  const g = createInboundGuard();
  const now = Date.now();
  assert.strictEqual(g.shouldProcess({ userId: 'u', type: 'notify', key: { remoteJid: '1@s.whatsapp.net', id: 'A' }, messageTimestamp: (now - 16 * 60000) / 1000, nowMs: now }), true);
});
t('append replay phir bhi reject', () => {
  const g = createInboundGuard();
  assert.strictEqual(g.shouldProcess({ userId: 'u', type: 'append', key: { remoteJid: '1@s.whatsapp.net', id: 'B' }, messageTimestamp: Date.now() / 1000 }), false);
});
t('duplicate id reject', () => {
  const g = createInboundGuard(); const now = Date.now();
  const a = { userId: 'u', type: 'notify', key: { remoteJid: '1@s.whatsapp.net', id: 'C' }, messageTimestamp: now / 1000, nowMs: now };
  assert.strictEqual(g.shouldProcess(a), true);
  assert.strictEqual(g.shouldProcess(a), false);
});
t('3 ghante purani stale reject', () => {
  const g = createInboundGuard(); const now = Date.now();
  assert.strictEqual(g.shouldProcess({ userId: 'u', type: 'notify', key: { remoteJid: '1@s.whatsapp.net', id: 'D' }, messageTimestamp: (now - 3 * 3600000) / 1000, nowMs: now }), false);
});

// Naam recovery: stored "Hi" + orderState Wahab -> Wahab bhai
t('Hi stored + orderState Wahab recover', () => {
  const chat = { customerName: 'Hi', orderState: { step: 'confirm', name: 'Wahab', businessName: 'Wahab', product: 'Online Shop / E-commerce Website' } };
  assert.strictEqual(isValidCustomerName('Hi'), false);
  assert.strictEqual(recoverCustomerName(chat), 'Wahab');
  assert.strictEqual(addressFor(recoverCustomerName(chat)), 'Wahab bhai');
  assert.ok(humanFirst('tafseel ye hai', 'Wahab bhai').startsWith('Ji Wahab bhai'));
});
t('Nadia sister recovery', () => {
  const chat = { customerName: 'Hello', orderState: { name: 'Nadia' } };
  assert.strictEqual(addressFor(recoverCustomerName(chat)), 'Nadia sister');
});
t('business lamba naam customer naam nahi', () => {
  const chat = { customerName: '', orderState: { businessName: 'Wahab General Store Bagh' } };
  assert.strictEqual(recoverCustomerName(chat), '');
});

// Confirm state demo: orderAgent media_request + poster pick
const products = [
  { name: 'Online Shop / E-commerce Website', price: 14999 },
  { name: 'College / School Website', price: 9999 },
];
const media = [
  { name: 'Online Shop Website Poster', kind: 'image', keywords: ['online shop', 'ecommerce'] },
  { name: 'College Website Poster', kind: 'image', keywords: ['college'] },
  { name: 'Wrap AI Ad', kind: 'video', keywords: ['wrap ai', 'demo'] },
];
t('confirm state demo = media_request', () => {
  const state = { step: 'confirm', product: 'Online Shop / E-commerce Website', unitPrice: 14999, name: 'Wahab', businessName: 'Wahab', phone: '03350599238', service: true };
  const r = transition(state, 'Iska demo bhej do website ka', { products, faqText: 'demo pehle half advance' });
  assert.strictEqual(r.action, 'media_request');
});
t('online shop poster pick, ad video nahi', () => {
  const picked = pickMedia(media, 'Website ke liye demo de de', 'Online Shop / E-commerce Website');
  assert.strictEqual(picked.name, 'Online Shop Website Poster');
});
t('salon isolation: apna poster', () => {
  const salon = [{ name: 'Bridal Makeup', kind: 'image', keywords: ['bridal'] }, { name: 'Haircut', kind: 'image', keywords: ['haircut'] }];
  assert.strictEqual(pickMedia(salon, 'bridal demo bhej do', 'Bridal Makeup').name, 'Bridal Makeup');
});

console.log(`\n${pass} PASS`);
