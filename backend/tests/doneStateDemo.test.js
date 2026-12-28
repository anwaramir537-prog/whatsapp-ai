// 2026-12-29 01:57 real WhatsApp FAIL (PR #77 ke baad): booking
// WA-161961 confirm ke baad "College website ka demo bhej do" x2 aur
// "College website ki picture bhej do" par khamoshi — na poster, na
// text. Wajah class: distinctive lafz tamam media (ad video samet)
// mein ginna jata tha, is liye 'college' aam lafz ban kar explicit
// maang ko null kar deta tha; duplicate/tied poster bhi null tha.
const { transition } = require('../services/orderAgent');
const { pickMedia } = require('../services/productMedia');
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };

const PRODUCTS = [
  { name: 'College / School Website', price: 9999, category: 'website service' },
  { name: 'Hotel Website', price: 9999, category: 'website service' },
];
// Mushkil asal-jaisi media: generic poster naam, ad video ke
// keywords mein bhi college/website, duplicate college poster.
const MEDIA = [
  { name: 'Wrap AI Ad Video', kind: 'video', keywords: ['wrap ai', 'demo', 'video', 'college website'] },
  { name: 'Website Demo Poster', kind: 'image', keywords: ['college', 'demo'] },
  { name: 'Website Demo Poster', kind: 'image', keywords: ['college', 'demo'] },
  { name: 'Website Demo Poster', kind: 'image', keywords: ['hotel', 'demo'] },
  { name: 'Welcome - Nasir', kind: 'image', keywords: ['welcome', 'nasir'] },
];

// Exact sequence: booking done state, phir demo maang variants.
const done = { step: 'done', product: 'College / School Website', lastProduct: 'College / School Website', lastOrderNumber: 'WA-161961' };
for (const msg of ['College website ka demo bhej do', 'College website ki picture bhej do', 'Demo bhej do', 'college ka poster bhejo']) {
  const r = transition({ ...done }, msg, { products: PRODUCTS });
  ok(r && r.action === 'media_request', `done-state media_request: ${msg}`);
  const p = pickMedia(MEDIA, msg, r.mediaProduct || done.lastProduct);
  ok(p && p.kind === 'image' && (p.keywords || []).includes('college'),
    `done-state college poster image, ad video/khamoshi nahi: ${msg} -> ${p && p.name}`);
  ok(r.reply && r.reply.length > 10, `poster na mile to honest text mojood: ${msg}`);
}

// Explicit naam bina context bhi poster; shared lafz akela nahi.
ok(pickMedia(MEDIA, 'College website ka demo bhej do', '')?.kind === 'image', 'explicit college bina context = image');
ok(pickMedia(MEDIA, 'website ki picture bhejo', '') === null, 'akela shared website = random poster nahi');
ok(pickMedia(MEDIA, 'college website ki video bhejo', 'College / School Website')?.name === 'Wrap AI Ad Video',
  'saaf video maang par hi video (college keyword wali ad)');

// Non-web seller isolation: salon demo, promo video ke hote hue.
const salon = [
  { name: 'Salon Promo', kind: 'video', keywords: ['salon', 'bridal makeup', 'demo'] },
  { name: 'Bridal Makeup Look', kind: 'image', keywords: ['bridal', 'makeup'] },
  { name: 'Haircut Style', kind: 'image', keywords: ['haircut'] },
];
ok(pickMedia(salon, 'bridal makeup ki picture bhejo', '')?.name === 'Bridal Makeup Look', 'salon explicit picture sahi');
ok(pickMedia(salon, 'Demo bhej do', 'Bridal Makeup Service')?.name === 'Bridal Makeup Look', 'salon done-context demo sahi');
ok(pickMedia(salon, 'picture bhejo', 'Kala Suit') === null, 'doosre seller context salon media nahi uthata');

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
