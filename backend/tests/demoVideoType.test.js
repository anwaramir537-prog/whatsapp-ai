// 2026-12-29 real WhatsApp FAIL: "Mujay college website ha" ke baad
// "Demo bhej do" par college poster ki jagah Wrap AI ad video chali
// gayi. Wajah: ad media ka aam keyword "demo" akela full score le
// kar context wale poster ko hara raha tha, aur demo maang par type
// (image/video) ki koi pabandi nahi thi.
const { transition } = require('../services/orderAgent');
const { pickMedia, requestedKind } = require('../services/productMedia');
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };

const PRODUCTS = [
  { name: 'College / School Website', price: 9999, category: 'website service' },
  { name: 'Hotel Website', price: 9999, category: 'website service' },
];
// Asal account jaisi media: ad video par aam keywords (demo/video),
// posters par category keywords + "website demo".
const MEDIA = [
  { name: 'Wrap AI Ad Video', kind: 'video', keywords: ['wrap ai', 'demo', 'video', 'website demo'] },
  { name: 'College Website Poster', kind: 'image', keywords: ['college', 'school', 'website demo'] },
  { name: 'Hotel Website Poster', kind: 'image', keywords: ['hotel', 'website demo'] },
  { name: 'Dukaan Website Poster', kind: 'image', keywords: ['dukaan', 'store', 'website demo'] },
];

// Exact sequence: pehle college context, phir generic demo maang.
const svc = transition(null, 'Mujay college website ha', { products: PRODUCTS, faqText: 'demo pehle aadha advance' });
ok(svc && svc.state && /college/i.test(svc.state.product || ''), 'sequence step1: college context bana');
const demo = transition(svc.state, 'Demo bhej do', { products: PRODUCTS });
ok(demo && demo.action === 'media_request', 'sequence step2: demo media_request');
const picked = pickMedia(MEDIA, 'Demo bhej do', demo.mediaProduct || svc.state.product);
ok(picked && picked.name === 'College Website Poster' && picked.kind === 'image', `sequence: college poster image, ad video nahi -> ${picked && picked.name}`);

// History context (order state na ho tab bhi).
const hist = 'Mujay college website ha College website sirf Rs 9,999 mein banegi';
ok(pickMedia(MEDIA, 'Demo bhej do', '', hist)?.name === 'College Website Poster', 'history context: college poster');
for (const msg of ['Demo ki picture bhejo', 'Demo picture bhej do', 'Website ka demo bhej do', 'Yar website demo bajo', 'college ka poster bhejo']) {
  const p = pickMedia(MEDIA, msg, 'College / School Website');
  ok(p && p.kind === 'image' && p.name === 'College Website Poster', `demo/picture = image poster: ${msg} -> ${p && p.name}`);
}

// Type-aware: video sirf saaf video maang par, woh bhi naam/context se.
ok(requestedKind('Demo bhej do') === 'image', 'requestedKind: demo = image');
ok(requestedKind('video bhejo') === 'video', 'requestedKind: video = video');
ok(pickMedia(MEDIA, 'Wrap AI ki video bhejo', '')?.name === 'Wrap AI Ad Video', 'saaf Wrap AI video maang = ad video');
ok(pickMedia(MEDIA, 'Wrap AI ka demo video bhejo', '')?.name === 'Wrap AI Ad Video', 'Wrap AI demo video = ad video');
ok(pickMedia(MEDIA, 'college website ki video bhejo', 'College / School Website') === null, 'college video na ho to ad video nahi, honest fallback (null)');
ok(pickMedia(MEDIA, 'Demo bhej do', '') === null, 'bina context demo = random media nahi');
ok(pickMedia([MEDIA[0]], 'Demo bhej do', 'College / School Website') === null, 'sirf ad video ho to demo par video nahi');

// Naam wali maang ab bhi sahi poster.
ok(pickMedia(MEDIA, 'hotel ki picture bhejo', '')?.name === 'Hotel Website Poster', 'hotel picture = hotel poster');
ok(pickMedia(MEDIA, 'website ki picture bhejo', 'Hotel Website')?.name === 'Hotel Website Poster', 'shared lafz website + hotel context = hotel poster');

// Non-web seller isolation: salon ki apni media, demo keyword wali
// promo video ke hote hue bhi picture maang par salon image hi.
const salonMedia = [
  { name: 'Salon Promo', kind: 'video', keywords: ['salon', 'demo', 'video'] },
  { name: 'Bridal Makeup Look', kind: 'image', keywords: ['bridal', 'makeup', 'demo'] },
  { name: 'Haircut Style', kind: 'image', keywords: ['haircut'] },
];
ok(pickMedia(salonMedia, 'Demo bhej do', 'Bridal Makeup Service')?.name === 'Bridal Makeup Look', 'salon demo = bridal image, promo video nahi');
ok(pickMedia(salonMedia, 'picture bhejo', 'Kala Suit') === null, 'doosre seller ka context salon media nahi uthata');
ok(pickMedia(salonMedia, 'salon ki video bhejo', '')?.name === 'Salon Promo', 'salon video saaf maang par promo video');

// Physical seller: suit picture, demo keyword wali video ke saath.
const suitMedia = [
  { name: 'Shop Ad', kind: 'video', keywords: ['demo', 'video'] },
  { name: 'Kala Suit Photo', kind: 'image', keywords: ['kala suit', 'suit'] },
];
ok(pickMedia(suitMedia, 'suit ki picture bhejo', '')?.name === 'Kala Suit Photo', 'physical seller suit picture sahi');

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
