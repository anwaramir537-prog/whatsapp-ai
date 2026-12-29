// Backend integration harness (2026-12-29, Nasir: "Test bi kar
// backend ma" + "honestly teek kar as a developer").
// Dono asal failed sequences service-level pipeline se replay:
// inbound -> naam capture/address -> order state machine -> media
// pick -> outbound (image ya honest text, khamoshi kabhi nahi).
// Full backend boot Mongo/Baileys auth ke baghair mumkin nahi, is
// liye ye harness wohi pure services chalata hai jo WhatsApp layer
// chalati hai; TTS-hang queue test us khamoshi ki jad ko cover
// karta hai jo summary/booking ke baad demo par ayi thi.
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req.endsWith('models/ProductMedia') || req.endsWith('models/FAQ')) return {};
  return origLoad.call(this, req, ...rest);
};
const { transition } = require('../services/orderAgent');
const { pickMedia, wantsMedia } = require('../services/productMedia');
const { extractCustomerName, addressFor, humanFirst, isValidCustomerName, nameAskFor, todayPKT } = require('../utils/customerName');
const { createContactQueue, createInboundGuard, claimUpsertMessages } = require('../utils/inboundGuard');
const { withTimeout } = require('../utils/withTimeout');
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };

const PRODUCTS = [
  { name: 'College / School Website', price: 9999, category: 'website service' },
  { name: 'Hotel / Guest House Website', price: 9999, category: 'website service' },
  { name: 'Restaurant / Bakery Website', price: 7999, category: 'website service' },
  { name: 'Online Shop / E-commerce Website', price: 14999, category: 'website service' },
  { name: 'Dukaan / General Store Website', price: 6999, category: 'website service' },
  { name: 'Mobile Shop Website', price: 7999, category: 'website service' },
];
const MEDIA = [
  { name: 'Wrap AI Ad Video', kind: 'video', keywords: ['wrap ai', 'demo', 'video'] },
  { name: 'Online Shop Website Poster', kind: 'image', keywords: ['online shop', 'ecommerce', 'demo'] },
  { name: 'College Website Poster', kind: 'image', keywords: ['college', 'demo'] },
  { name: 'Mobile Shop Website Poster', kind: 'image', keywords: ['mobile shop', 'demo'] },
];
const PHONE = '03350599238';

// --- Naam/address: "Ji Hi" ki jad ---
ok(nameAskFor({ customerName: '', nameAskedAt: null }, todayPKT()).includes('naam kya hai'),
  'fresh welcome naam poochhta hai');
ok(extractCustomerName('Hi', { asked: true }) === '', '"Hi" naam nahi banta');
ok(extractCustomerName('Assalamualaikum', { asked: true }) === '', 'salam naam nahi banta');
ok(!isValidCustomerName('Hi') && addressFor('Hi') === '', 'purana stored "Hi" invalid, address khaali');
ok(extractCustomerName('mera naam Hi hai') === '', 'explicit introduction mein bhi greeting Hi naam nahi');
ok(extractCustomerName('my name is Hello') === '', 'English greeting bhi naam ke tor par save nahi hoti');
ok(extractCustomerName('my name is Hello') === '', 'English greeting bhi naam ke tor par save nahi hoti');
ok(nameAskFor({ customerName: 'Hi', nameAskedAt: new Date() }, todayPKT()).includes('naam'), 'same-day invalid stored Hi bhi self-heal hota hai');
ok(nameAskFor({ customerName: 'Hi', nameAskedAt: new Date(Date.now()-86400000) }, todayPKT()).includes('naam'),
  'stored Hi par naam dobara poochha jata hai (self-heal)');
ok(extractCustomerName('Wahab', { asked: true }) === 'Wahab', 'Wahab capture');
ok(addressFor('Wahab') === 'Wahab bhai', 'Wahab bhai');
ok(addressFor('Nadia') === 'Nadia sister', 'Nadia sister');
ok(addressFor('Noor') === 'Noor', 'ambiguous Noor neutral');
ok(humanFirst('Tafseel ye hai:', addressFor('Wahab')).startsWith('Ji Wahab bhai,'),
  'summary "Ji Wahab bhai" se, "Ji Hi" kabhi nahi');

// --- Sequence 2 (04:55): shop liye -> online shop -> Wahab -> demo ---
const out = [];
let r = transition(null, 'Mujhe shop ke liye website banani hai', { products: PRODUCTS, senderPhone: PHONE });
out.push(r.reply);
ok(/Online Shop/.test(r.reply) && /Mobile Shop/.test(r.reply),
  `shop liye par tied candidates poochhe: ${r.reply.slice(0, 80)}`);
r = transition(r.state, 'Online shop', { products: PRODUCTS, senderPhone: PHONE });
out.push(r.reply);
ok(r.state.step === 'business' && /Online Shop/.test(r.state.product) && /naam|business/i.test(r.reply), 'online shop clarification resolves to seller product and asks name/business');
const addr = addressFor(extractCustomerName('Wahab', { asked: true }));
r = transition(r.state, 'Wahab', { products: PRODUCTS, senderPhone: PHONE });
const summary = humanFirst(r.reply, addr);
out.push(summary);
ok(r.state.step === 'confirm' && summary.startsWith('Ji Wahab bhai,'), `confirm summary Wahab bhai: ${summary.split('\n')[0]}`);
ok(!out.join(' ').includes('Ji Hi'), 'poori sequence mein "Ji Hi" nahi');
// Confirm state mein demo: image outbound + resume, khamoshi nahi.
for (const msg of ['Iska demo bhej do website ka', 'Website ki picture bhejo', 'Website ke liye demo de de']) {
  ok(wantsMedia(msg), `media maang pehchani: ${msg}`);
  const m = transition({ ...r.state }, msg, { products: PRODUCTS, senderPhone: PHONE });
  const picked = pickMedia(MEDIA, msg, m.mediaProduct || r.state.product);
  ok(m.action === 'media_request' && picked && picked.kind === 'image' && /Online Shop/.test(picked.name),
    `confirm-state demo = online shop poster image: ${msg} -> ${picked && picked.name}`);
  ok(/haan/.test(m.resume || ''), 'demo ke baad confirm resume (haan) wapas');
  ok(m.reply.length > 10, 'poster na mile to honest text mojood, khamoshi nahi');
}
// Demo ke baad haan = booking, state kharab nahi.
r = transition(r.state, 'haan', { products: PRODUCTS, senderPhone: PHONE });
ok(r.action === 'save_order' && /confirm/.test(r.reply), 'demo ke baad haan par booking confirm');

// --- Sequence 1 (01:57): college booking WA-161961 ke baad demo ---
r = transition(null, 'Mujhe college website banvani hai', { products: PRODUCTS, senderPhone: PHONE });
ok(/9,999/.test(r.reply), 'college Rs9,999');
r = transition(r.state, 'Wahab', { products: PRODUCTS, senderPhone: PHONE });
r = transition(r.state, 'Theek hai', { products: PRODUCTS, senderPhone: PHONE });
ok(r.action === 'save_order', 'college booking confirm');
const done = { ...r.state, step: 'done', lastProduct: 'College / School Website', lastOrderNumber: 'WA-161961' };
for (const msg of ['College website ka demo bhej do', 'College website ki picture bhej do', 'Demo bhej do']) {
  const m = transition({ ...done }, msg, { products: PRODUCTS });
  const picked = pickMedia(MEDIA, msg, m.mediaProduct || done.lastProduct);
  ok(picked && picked.kind === 'image' && /College/.test(picked.name),
    `booking ke baad demo = college poster, ad video/khamoshi nahi: ${msg}`);
}

// --- TTS hang queue ko nahi rokta (khamoshi ki jad) ---
(async () => {
  const batchGuard = createInboundGuard();
  const batchMessages = [
    { key: { id: 'batch-1', remoteJid: 'contact@s.whatsapp.net' }, messageTimestamp: Date.now() / 1000 },
    { key: { id: 'batch-2', remoteJid: 'contact@s.whatsapp.net' }, messageTimestamp: Date.now() / 1000 },
  ];
  const claimedBatch = claimUpsertMessages({ userId: 'seller', type: 'notify', messages: batchMessages, guard: batchGuard });
  ok(claimedBatch.length === 2, 'Baileys upsert ke tamam inbound messages claim hote hain');
  ok(claimUpsertMessages({ userId: 'seller', type: 'notify', messages: batchMessages, guard: batchGuard }).length === 0,
    'upsert batch replay duplicate messages skip karta hai');

  const q = createContactQueue();
  const order = [];
  const hang = new Promise(() => {}); // latka hua TTS fetch
  const j1 = q.enqueue('c1', async () => {
    try { await withTimeout(hang, 60, 'tts'); } catch { order.push('tts-timeout'); }
  });
  const j2 = q.enqueue('c1', async () => { order.push('demo-reply'); });
  await Promise.all([j1, j2]);
  ok(order.join(',') === 'tts-timeout,demo-reply', 'latka TTS agli message (demo) ko nahi rokta');
  const aiQueue = createContactQueue();
  const aiOrder = [];
  const aiHang = new Promise(() => {});
  const a1 = aiQueue.enqueue('c2', async () => {
    try { await withTimeout(aiHang, 60, 'smart reply'); } catch { aiOrder.push('ai-timeout'); }
  });
  const a2 = aiQueue.enqueue('c2', async () => { aiOrder.push('next-customer-message'); });
  await Promise.all([a1, a2]);
  ok(aiOrder.join(',') === 'ai-timeout,next-customer-message', 'latka AI compose agli customer message ko nahi rokta');

  // Non-web seller isolation.
  const salon = [
    { name: 'Salon Promo', kind: 'video', keywords: ['salon', 'demo'] },
    { name: 'Bridal Makeup Look', kind: 'image', keywords: ['bridal', 'makeup'] },
  ];
  ok(pickMedia(salon, 'Demo bhej do', 'Bridal Makeup Service')?.name === 'Bridal Makeup Look',
    'salon seller apni media, website poster nahi');

  console.log(`\n${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})();
