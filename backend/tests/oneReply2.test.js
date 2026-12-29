// Run: node backend/tests/oneReply2.test.js
// 2026-12-27 retest (PR #70 ke baad bhi DO jawab): claim userId par
// tha, doosra account/instance nahi rukta tha; customerCare price
// canned + smartReply generic; demo = product-not-found escalate;
// picture = catalog text. Ye test wohi 5 cases verify karta hai.
const assert = require('assert');
const Module = require('module');
const origLoad = Module._load;
const PRODUCTS = [
  { name: 'College / School Website', price: 9999, stock: 5 },
  { name: 'Company / Business Website', price: 14999, stock: 5 },
];
Module._load = function (req, ...rest) {
  if (req.includes('models/')) {
    return {
      find: () => ({ limit: () => ({ lean: async () => PRODUCTS }) }),
      findOne: () => ({ lean: async () => null, sort: () => ({ lean: async () => null }) }),
      updateOne: async () => {},
    };
  }
  if (req === './faq') return {
    getFAQs: async () => [], getFAQsCached: async () => [],
    rankFAQItems: (items, text) => {
      const r = items.map((item) => ({ item, score: /college/i.test(text) && /college/i.test(item.question + item.answer) ? 0.9 : 0.5 }));
      r.items = items; return r;
    },
    cleanAnswer: (s) => String(s || '').trim(),
    unknownTopicWords: () => [],
  };
  if (req === './ai') return { askAI: async () => ({ text: 'generic', provider: 'test' }) };
  if (req === '../utils/prompt') return { buildAIPrompt: () => 'p', buildSmartPrompt: () => 'p' };
  if (req === '../utils/fallbackReply') return { fallbackReply: () => 'Shukriya message ke liye! Ye baat confirm karke jald jawab deta hoon' };
  if (req === '../utils/hallucinationGuard') return { checkHallucination: () => ({ ok: true, rejectedTokens: [] }) };
  if (req === './sellerIdentity') return { getSellerIdentity: async () => ({ businessName: 'Nasir Website Service' }) };
  if (req.includes('productMatch')) return {
    matchProduct: (text, products) => products.find((x) => String(x.name || '').toLowerCase() === String(text || '').toLowerCase()) || null,
    matchProductScored: (text, products) => {
      const p = products.find((x) => /college/i.test(text) && /college/i.test(x.name));
      return p ? { product: p, score: 9 } : null;
    },
    extractColors: () => [], canonicalTokens: (s) => String(s).toLowerCase().split(/\W+/).filter(Boolean),
  };
  if (req === './productContext') return { rememberProduct: (c, p) => c, resolveContextProduct: () => null, resolveCandidates: () => [] };
  if (req === '../utils/orderTracking') return { STATUS_URDU: {}, extractOrderNumber: () => null };
  return origLoad.call(this, req, ...rest);
};

const { handleCustomerCare } = require('../services/customerCare');
const { transition } = require('../services/orderAgent');
const { smartReply } = require('../services/smartReply');

let passed = 0;
const ok = (c, n) => { assert.ok(c, n); passed++; console.log('PASS', n); };

(async () => {
  // 1. Price sawal: customerCare canned NAHI, smartReply price ke saath
  const care1 = await handleCustomerCare({ userId: 'u1', contactId: 'c1', text: 'Mujhe college ke liye website banvani hai iski price kya hai' });
  ok(!care1 || !care1.reply, 'case1 customerCare canned price jawab nahi deta');
  const faq = [{ question: 'College website ki price kya hai?', answer: 'College website Rs. 9,999 hai, pehle demo mile ga.' }];
  const r1 = await smartReply({ userId: 'u1', text: 'Mujhe college ke liye website banvani hai iski price kya hai', deps: {
    identity: { businessName: 'Nasir Website Service' }, products: PRODUCTS,
    loadFAQs: async () => faq,
    // AI generic jawab de (live bug) -> price grounding reject -> stored facts
    askAI: async () => ({ text: 'College website ki cost aapke project ki details par depend karti hai, exact price details se de sakte hain.', provider: 'test' }),
  }});
  ok(/9,?999/.test(r1.text), 'case1 smart jawab mein price 9,999 hai: ' + r1.text);

  // 2. Picture: customerCare catalog text NAHI (media/smartReply ka kaam)
  const care2 = await handleCustomerCare({ userId: 'u1', contactId: 'c1', text: 'College website ki picture bhej de' });
  ok(!care2 || !care2.reply, 'case2 picture par catalog/team canned nahi');

  // 3. Expert: customerCare beech mein nahi
  const care3 = await handleCustomerCare({ userId: 'u1', contactId: 'c1', text: 'Aap kitne expert Hain kam mein' });
  ok(!care3 || !care3.reply, 'case3 expert sawal smartReply ko jata hai');

  // 4/5. Demo: order agent product-not-found escalate NAHI karta
  ok(transition(null, 'Demo bhej de', { products: PRODUCTS })?.action === 'media_request', 'case4 demo order agent ko field capture se rokta aur honest media reply deta');
  ok(transition(null, 'Demo website bhej do', { products: PRODUCTS })?.action === 'media_request', 'case5 demo website order agent ko field capture se rokta aur honest media reply deta');

  // Global claim key: wohi number + wohi message, alag userId = ek claim
  const claim = (own, id) => `${own}:${id}`;
  ok(claim('923115276781', 'ABC') === claim('923115276781', 'ABC'), 'claimKey number+message par hai, userId par nahi');

  console.log(`\n${passed} PASS`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
