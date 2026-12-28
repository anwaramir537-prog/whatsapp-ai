// 2026-12-28 retest (PR #73 ke baad): demo/picture har stage par,
// field capture request-phrase reject, seller number customer nahi,
// confirm prompt sirf ek.
const assert = require('assert');
const { transition, isMediaRequest, isSaneBusinessName } = require('../services/orderAgent');
const { pickMedia, wantsMedia } = require('../services/productMedia');

let pass = 0;
function ok(cond, name) { assert(cond, name); pass++; console.log('PASS', name); }

const sellerA = [
  { name: 'Company / Business Website', price: 14999, stock: 99 },
  { name: 'College / School Website', price: 9999, stock: 99 },
  { name: 'Dukaan / General Store Website', price: 6999, stock: 99 },
];
const faqText = 'Pehle demo bana kar dikhayenge, pasand aye to paisay. Aadha advance, baqi tayyar hone par.';
const sellerB = [{ name: 'Kala Suit', price: 3500, stock: 10 }];
const OWN = '923115276781@s.whatsapp.net'; // seller connected/demo number
const SENDER = '923001234567@s.whatsapp.net'; // asal customer
const opts = { products: sellerA, faqText, senderPhone: SENDER, ownPhone: OWN };

// --- Exact sequence ---
let r = transition(null, 'Mujhe college ki website banvani hai', opts);
ok(r.state.step === 'business' && /9,999/.test(r.reply), 'college website: price + business naam maanga');

r = transition(r.state, 'Demo bhej de please', opts);
ok(r.action === 'media_request' && r.mediaProduct === 'College / School Website', 'demo maang media_request, college context');
ok(r.state.step === 'business' && !r.state.businessName, 'demo maang field capture nahi kha gayi');
ok(/Apna naam ya apne business ka naam/.test(r.reply), 'poster na mile to resume prompt saath');

r = transition(r.state, 'National Science College Bagh', opts);
ok(r.state.step === 'confirm', 'business naam ke baad seedha confirm (sender number maujood)');
ok(/Naam\/Business: National Science College Bagh/.test(r.reply), 'summary mein asal college naam');
ok(/WhatsApp: 03001234567/.test(r.reply) && !/03115276781/.test(r.reply), 'summary WhatsApp = sender, seller number nahi');
ok((r.reply.match(/haan/g) || []).length === 1, 'confirm prompt sirf ek');

const unclear = transition(r.state, 'acha zara sochta hun', opts);
ok(unclear === null, 'confirm par doosra prompt nahi (smartReply jawab dega)');

r = transition(r.state, 'Demo ki picture to bhejo', opts);
ok(r.action === 'media_request' && r.state.step === 'confirm', 'confirm stage par picture maang, state confirm hi');

r = transition(r.state, 'Haan sahi hai', opts);
ok(r.action === 'save_order' && r.order.phone === '03001234567' && r.order.total === 9999, 'booking save, phone sender ka');
ok(r.state.step === 'done' && r.state.lastProduct === 'College / School Website', 'done state mein lastProduct yaad');

r = transition(r.state, 'Demo ki picture bhejo', opts);
ok(r.action === 'media_request' && r.mediaProduct === 'College / School Website', 'booking ke baad bhi demo picture (college context)');

// --- Field capture rejects ---
ok(!isSaneBusinessName('Demo bhej de please'), 'business naam: demo request reject');
ok(!isSaneBusinessName('price kya hai'), 'business naam: price sawal reject');
ok(!isSaneBusinessName('03001234567'), 'business naam: number reject');
ok(isSaneBusinessName('National Science College Bagh'), 'business naam: asal college qabool');
ok(isSaneBusinessName('Wahab Traders'), 'business naam: dukaan naam qabool');

// --- Seller number kabhi customer nahi (sender na mile to poochho) ---
let n = transition(null, 'Mujhe college ki website banvani hai', { products: sellerA, faqText, ownPhone: OWN });
n = transition(n.state, 'Wahab College', { products: sellerA, faqText, ownPhone: OWN });
ok(n.state.step === 'phone', 'sender na mile to number poochha jata hai');
n = transition(n.state, '03115276781', { products: sellerA, faqText, ownPhone: OWN });
ok(n.state.step === 'phone' && !n.state.phone && /hamara apna number/.test(n.reply), 'seller/demo number customer number nahi bana');
n = transition(n.state, '03219876543', { products: sellerA, faqText, ownPhone: OWN });
ok(n.state.step === 'confirm' && /WhatsApp: 03219876543/.test(n.reply), 'customer ka apna number summary mein');

// Purani state mein seller number ho to saaf
let stale = transition(
  { step: 'confirm', product: 'College / School Website', service: true, businessName: 'Wahab College', phone: '03115276781', unitPrice: 9999, quantity: 1 },
  'haan', { products: sellerA, faqText, ownPhone: OWN });
ok(stale && stale.state.step === 'phone' && !stale.state.phone, 'purani state ka seller number saaf, dobara poochha');

// --- Media matching (poster context se) ---
const mediaItems = [
  { name: 'College Website Poster', kind: 'image', keywords: ['college', 'school', 'website demo'] },
  { name: 'Hotel Website Poster', kind: 'image', keywords: ['hotel', 'website demo'] },
  { name: 'Dukaan Website Poster', kind: 'image', keywords: ['dukaan', 'store', 'website demo'] },
];
ok(wantsMedia('Demo bhej de please'), 'wantsMedia: demo request');
ok(wantsMedia('Demo ki picture bhejo'), 'wantsMedia: demo picture');
ok(pickMedia(mediaItems, 'Demo ki picture bhejo', 'College / School Website').name === 'College Website Poster', 'generic demo picture + college context = college poster');
ok(pickMedia(mediaItems, 'Demo bhej de please', 'College / School Website').name === 'College Website Poster', 'demo bhej de + college context = college poster');
ok(pickMedia(mediaItems, 'hotel ki picture bhejo', '').name === 'Hotel Website Poster', 'naam wali picture = hotel poster');
ok(pickMedia(mediaItems, 'Demo ki picture bhejo', '') === null, 'bina context generic = random poster nahi');
ok(isMediaRequest('tasveer bhej do') && !isMediaRequest('price kya hai'), 'isMediaRequest sahi pehchan');

// --- Physical seller B isolation ---
let b = transition(null, 'Mujhe kala suit chahiye', { products: sellerB, ownPhone: OWN });
b = transition(b.state, '2', { products: sellerB, ownPhone: OWN });
b = transition(b.state, 'Ali Raza', { products: sellerB, ownPhone: OWN });
ok(b.state.step === 'address', 'seller B address step');
const bp = transition(b.state, 'suit ki picture bhejo', { products: sellerB, ownPhone: OWN });
ok(bp.action === 'media_request' && bp.state.step === 'address' && !bp.state.address, 'seller B picture maang address nahi kha gayi');
b = transition(b.state, 'House 12, Gali 3, Mohalla Islam Nagar, Lahore', { products: sellerB, ownPhone: OWN });
ok(b.state.step === 'phone', 'seller B flow resume: address ke baad phone');
const suitMedia = [{ name: 'Kala Suit Photo', kind: 'image', keywords: ['kala suit', 'suit'] }];
ok(pickMedia(suitMedia, 'picture bhejo', 'Kala Suit').name === 'Kala Suit Photo', 'seller B context media match');

console.log(`\n${pass} PASS`);

// --- Universal: non-web service sellers (salon/tailor/clinic) ---
// Seller koi bhi FAQ dal sakta hai; demo/advance/website assumption nahi.
const salon = [
  { name: 'Bridal Makeup Service', price: 15000, stock: 99, category: 'salon' },
  { name: 'Haircut Service', price: 800, stock: 99, category: 'salon' },
];
let u = transition(null, 'Mujhe bridal makeup service chahiye', { products: salon, faqText: 'Bridal makeup booking 3 din pehle karein.', senderPhone: SENDER, ownPhone: OWN });
ok(u.state.service === true && /15,000/.test(u.reply), 'salon service pehchani, price seller ki list se');
ok(!/quantity|parcel|delivery|address|demo|advance|website/i.test(u.reply), 'salon intro mein demo/advance/website assumption nahi');
u = transition(u.state, 'picture bhejo', { products: salon, senderPhone: SENDER, ownPhone: OWN });
ok(u.action === 'media_request' && u.mediaProduct === 'Bridal Makeup Service' && u.state.step === 'business', 'salon picture maang media, field nahi kha gayi');
const salonMedia = [
  { name: 'Bridal Makeup Look', kind: 'image', keywords: ['bridal', 'makeup'] },
  { name: 'Haircut Style', kind: 'image', keywords: ['haircut'] },
];
ok(pickMedia(salonMedia, 'picture bhejo', 'Bridal Makeup Service').name === 'Bridal Makeup Look', 'salon poster seller ki apni media se, context match');
ok(pickMedia(salonMedia, 'picture bhejo', 'Kala Suit') === null, 'doosre seller ka context salon media nahi uthata (isolation)');
u = transition(u.state, 'Fatima Noor', { products: salon, senderPhone: SENDER, ownPhone: OWN });
ok(u.state.step === 'confirm' && /Naam\/Business: Fatima Noor/.test(u.reply), 'salon customer naam summary mein');
u = transition(u.state, 'haan', { products: salon, senderPhone: SENDER, ownPhone: OWN });
ok(u.action === 'save_order' && u.order.total === 15000 && !/demo|delivery/i.test(u.reply), 'salon booking confirm, demo/delivery dawa nahi');

const tailor = [{ name: 'Suit Stitching', price: 2500, stock: 99, category: 'tailor service' }];
let t = transition(null, 'Mujhe suit stitching chahiye', { products: tailor, senderPhone: SENDER, ownPhone: OWN });
ok(t.state.service === true && !/parcel|quantity/i.test(t.reply), 'tailor stitching service, parcel flow nahi');

const clinic = [{ name: 'Dental Checkup Appointment', price: 2000, stock: 99, category: 'clinic' }];
let c = transition(null, 'Mujhe dental checkup appointment chahiye', { products: clinic, senderPhone: SENDER, ownPhone: OWN });
ok(c.state.service === true && /2,000/.test(c.reply), 'clinic appointment service pehchani');

console.log(`\nTOTAL ${pass} PASS`);
