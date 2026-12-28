// 2026-12-28 06:56 real WhatsApp retest FAIL sequence.
const { transition, resumePrompt, isMediaRequest } = require('../services/orderAgent');
const { pickMedia, wantsMedia } = require('../services/productMedia');
const { serviceAddressAsk } = require('../utils/addressGuard');
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };

const PRODUCTS = [
  { name: 'College / School Website', price: 9999, category: 'website service' },
  { name: 'Hotel Website', price: 9999, category: 'website service' },
  { name: 'Online Shop Website', price: 14999, category: 'website service' },
];
const MEDIA = [
  { name: 'College Website Poster', kind: 'image', keywords: ['college', 'school'], caption: 'College website demo' },
  { name: 'Hotel Website Poster', kind: 'image', keywords: ['hotel'], caption: 'Hotel demo' },
  { name: 'Wrap AI Ad', kind: 'video', keywords: ['wrap ai'], caption: 'Wrap AI ad' },
];
const history = 'Mujay college website ha College website sirf Rs 9,999 mein banegi Price kaya ha';

// Demo/picture variants: intent + poster from history context, no silence
for (const msg of ['Demo ki picture to bhejo','Demo ki picture bhejo','Demo picture bhej do','Website ki picture bhej do','Demo bhej do','Yar website demo bajo']) {
  ok(wantsMedia(msg) && isMediaRequest(msg), `media intent: ${msg}`);
  const picked = pickMedia(MEDIA, msg, '', history);
  ok(picked && picked.name === 'College Website Poster', `college poster history context: ${msg} -> ${picked && picked.name}`);
  const r = transition(null, msg, { products: PRODUCTS });
  ok(r && r.action === 'media_request', `transition media_request (khamoshi nahi): ${msg}`);
}
// No context at all: honest ask, not null/silence
const noCtx = transition(null, 'Demo bhej do', { products: PRODUCTS });
ok(noCtx && /konsi/i.test(noCtx.reply), 'context na ho to konsi picture poochho');
// Mujay college website ha -> service flow, no address
const svc = transition(null, 'Mujay college website ha', { products: PRODUCTS, faqText: 'demo pehle aadha advance' });
ok(svc && svc.state && svc.state.service && /9,999/.test(svc.reply) && !/address/i.test(svc.reply), `college service flow: ${svc && svc.reply}`);
// AI compose address guard
ok(serviceAddressAsk('naam, mobile number aur address bhej dein', 'Mujay college website ha', PRODUCTS), 'service address guard reject');
ok(!serviceAddressAsk('price Rs 9,999 hai, demo dikhayenge', 'price kaya ha', PRODUCTS), 'normal jawab guard pass');
// Old booking never resent in media caption
ok(resumePrompt({ step: 'done', lastOrderNumber: 'WA-986871' }) === '', 'purani booking resume caption mein nahi');
// Physical seller isolation: suit picture still media, address flow intact elsewhere
const suit = pickMedia([{ name: 'Kale Suit', kind: 'image', keywords: ['suit'] }], 'suit ki picture bhejo', '');
ok(suit && suit.name === 'Kale Suit', 'physical seller media isolation');

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
