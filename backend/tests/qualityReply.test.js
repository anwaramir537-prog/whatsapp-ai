// Run: node backend/tests/qualityReply.test.js
// 2026-12-27 quality retest (PR #71 ke baad): ek jawab to aya lekin
// kabhi generic team dawa, kabhi canned, picture par availability
// escalate, demo par canned. Wajah: wohi number do account par,
// khaali account claim jeet raha tha + interceptors + sakht facts
// hadd + generic AI par guard nahi tha. Ye test wohi 5 + pehle 5
// cases, AI fail/generic honay par bhi smart jawab verify karta hai.
const assert = require('assert');
const Module = require('module');
const origLoad = Module._load;
const PRODUCTS = [
  { name: 'College / School Website', price: 9999, stock: 5 },
  { name: 'Hotel / Guest House Website', price: 9999, stock: 5 },
  { name: 'Restaurant / Bakery Website', price: 7999, stock: 5 },
  { name: 'Dukaan / General Store Website', price: 6999, stock: 5 },
  { name: 'Company / Business Website', price: 14999, stock: 5 },
  { name: 'Personal / Portfolio Website', price: 4999, stock: 5 },
];
const FAQ = [
  { question: 'College ki website ki price kya hai?', answer: 'College Website discount mein sirf Rs. 9,999 mein banegi.' },
  { question: 'AP kitna expert hain is kaam mein?', answer: 'Hum website banane mein mahir hain, pehle demo dekh kar faisla karein.' },
  { question: 'Tajurba kitna hai aap ka?', answer: 'Tajurba kaam se nazar aye ga, pehle demo bana kar dikhayenge.' },
  { question: 'Pehle demo dikhao ge ya paisay pehle?', answer: 'Pehle demo bana kar dikhayenge, pasand aye to paisay dein.' },
  { question: 'Website ka demo bhej do', answer: 'Ji, demo pehle mile ga taake aap dekh kar faisla karein. Business ka naam bhej dein.' },
  { question: 'Design konsa banata ho?', answer: 'Modern mobile-friendly design hoga, aap ke business ke rang ke hisaab se.' },
  { question: 'kis qusom ki website ha', answer: 'College, hotel, restaurant, dukaan, clinic, mobile shop, company sab ki website banate hain.' },
  { question: 'Ma na karobar ki website banani ha', answer: 'Zaroor bhai, karobar ki website Rs. 14,999 hai, pehle demo bana kar dikhayenge.' },
  { question: 'Is website ka rate kaya ha', answer: 'Rate type par hai: dukaan 6,999, college/hotel 9,999, company 14,999.' },
];
Module._load = function (req, ...rest) {
  if (req.includes('models/')) {
    return {
      find: () => ({ limit: () => ({ lean: async () => PRODUCTS }) }),
      findOne: () => ({ lean: async () => null, sort: () => ({ lean: async () => null }) }),
      updateOne: async () => {},
    };
  }
  if (req === './ai') return { askAI: async () => { throw new Error('ai down'); } };
  if (req === '../utils/prompt') return { buildAIPrompt: () => 'p', buildSmartPrompt: () => 'p' };
  if (req === '../utils/fallbackReply') return { fallbackReply: () => 'Shukriya message ke liye! Ye baat confirm karke jald jawab deta hoon 🙏' };
  if (req === './sellerIdentity') return { getSellerIdentity: async () => ({ businessName: 'Nasir Website Service' }) };
  if (req === './productContext') return { rememberProduct: (c, p) => c, resolveContextProduct: () => null, resolveCandidates: () => [] };
  if (req === '../utils/orderTracking') return { STATUS_URDU: {}, extractOrderNumber: () => null };
  return origLoad.call(this, req, ...rest);
};

const { smartReply } = require('../services/smartReply');
const { transition } = require('../services/orderAgent');
const { handleCustomerCare } = require('../services/customerCare');
const { pickMedia } = require('../services/productMedia');
const { choosePrimaryAccount, isPrimaryAccount } = require('../utils/primaryAccount');

let passed = 0;
const ok = (c, n) => { assert.ok(c, n); passed++; console.log('PASS', n); };
const CANNED = /Shukriya message ke liye|availability main hamari team|confirm karke jald jawab/;
const deps = (askAI) => ({
  identity: { businessName: 'Nasir Website Service' },
  products: PRODUCTS,
  loadFAQs: async () => FAQ,
  askAI,
});
const aiDown = async () => { throw new Error('provider down'); };
const aiGenericTeam = async () => ({ text: 'College website ke liye hamare paas experienced web developers ki team hai. Exact kitne experts hain, iski tasdeeq karke aapko jald batata hun 🙂.', provider: 'test' });
const aiGenericPrice = async () => ({ text: 'College website ki cost aapke project ki details par depend karti hai, exact price details se de sakte hain.', provider: 'test' });

(async () => {
  // Duplicate number: khaali account kabhi primary nahi
  const cands = [
    { userId: 'empty', faqCount: 0, productCount: 0, mediaCount: 0, createdAt: '2026-01-01' },
    { userId: 'rich', faqCount: 518, productCount: 23, mediaCount: 8, createdAt: '2026-06-01' },
  ];
  ok(choosePrimaryAccount(cands).userId === 'rich', 'primary = data wala account');
  ok(!isPrimaryAccount('empty', cands) && isPrimaryAccount('rich', cands), 'khaali duplicate claim nahi karega');

  // Retest case 1: expert, AI generic team dawa -> reject, FAQ jawab
  let r = await smartReply({ userId: 'rich', text: 'Aap is kam mein kitne expert hai', deps: deps(aiGenericTeam) });
  ok(/mahir|demo/i.test(r.text) && !/team|tasdeeq/i.test(r.text) && !CANNED.test(r.text), 'case1 expert smart, team dawa nahi: ' + r.text);

  // Case 2: college price, AI down -> stored facts price
  r = await smartReply({ userId: 'rich', text: 'Mujhe college ki website banvani hai iski price kya hai', deps: deps(aiDown) });
  ok(/9,?999/.test(r.text) && !CANNED.test(r.text), 'case2 price 9,999 canned nahi: ' + r.text);
  r = await smartReply({ userId: 'rich', text: 'Mujhe college ki website banvani hai iski price kya hai', deps: deps(aiGenericPrice) });
  ok(/9,?999/.test(r.text), 'case2 generic AI reject, price aya: ' + r.text);

  // Case 3: picture -> order/care intercept nahi, media pick hota hai
  ok(transition(null, 'College website ki mujhe picture bhej de', { products: PRODUCTS })?.action === 'media_request', 'case3 picture media_request, order/escalate nahi');
  ok(transition(null, 'College website ki mujhe picture bhej de', { products: [] })?.action === 'media_request', 'case3 khaali products par bhi media_request, escalate/khamoshi nahi');
  const care = await handleCustomerCare({ userId: 'rich', contactId: 'c', text: 'College website ki mujhe picture bhej de' });
  ok(!care || !care.reply, 'case3 care canned nahi');
  const media = [
    { name: 'College Website', kind: 'image', keywords: ['college', 'school'], data: Buffer.from('x') },
    { name: 'Hotel Website', kind: 'image', keywords: ['hotel'], data: Buffer.from('y') },
  ];
  ok(pickMedia(media, 'College website ki mujhe picture bhej de')?.name === 'College Website', 'case3 college tasveer pick hui');

  // Case 4: expert dobara, AI down -> wohi FAQ jawab (consistent)
  r = await smartReply({ userId: 'rich', text: 'Aap is kam mein kitne expert Hain', deps: deps(aiDown) });
  ok(/mahir/i.test(r.text) && !CANNED.test(r.text), 'case4 expert consistent: ' + r.text);

  // Case 5: demo, AI down -> demo jawab canned nahi
  r = await smartReply({ userId: 'rich', text: 'Website ka demo bhej do', deps: deps(aiDown) });
  ok(/demo/i.test(r.text) && !CANNED.test(r.text), 'case5 demo smart: ' + r.text);
  ok(transition(null, 'Website ka demo bhej do', { products: [] })?.action === 'media_request', 'case5 demo media_request, order/khamoshi nahi');

  // Pehle 5 sawal, AI down par bhi smart
  const earlier = [
    ['kis qusom ki website ha', /college/i],
    ['Ma na karobar ki website banani ha', /14,?999/],
    ['Is website ka rate kaya ha', /9,?999|14,?999|6,?999/],
    ['Design Konsa banata ho', /design/i],
    ['AP Katna expert Hain is Kam ma', /mahir|demo/i],
  ];
  for (const [q, re] of earlier) {
    r = await smartReply({ userId: 'rich', text: q, deps: deps(aiDown) });
    ok(re.test(r.text) && !CANNED.test(r.text), `earlier "${q}": ${r.text}`);
  }

  console.log(`\n${passed} PASS`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
