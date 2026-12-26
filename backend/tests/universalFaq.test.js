// Run: node backend/tests/universalFaq.test.js
// Universal Dynamic FAQ (2026-12-26 master prompt): ek hi backend,
// mukhtalif sellers ke mukhtalif datasets, code change kiye baghair.
// DB/AI stub hain — retrieval, isolation aur jawab ki sakht asal code se.
const assert = require('assert');
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req.includes('models/')) {
    return { find: () => ({ limit: () => ({ lean: async () => [] }) }), findOne: () => ({ lean: async () => null }) };
  }
  if (req === 'mongoose') {
    return {
      Schema: class { index() {} },
      model: () => ({ find: () => ({ limit: () => ({ lean: async () => [] }) }) }),
    };
  }
  return origLoad.call(this, req, ...rest);
};

const { rankFAQItems, splitIntents } = require('../services/faq');
const { smartReply, composeStoredFacts } = require('../services/smartReply');
const { parseFAQCSVWithReport } = require('../utils/csv');

const DATASETS = {
  website: [
    { question: 'College website ki price kya hai?', answer: 'College website Rs. 9,999 mein banegi.' },
    { question: 'Advance kitna dena hoga?', answer: 'Aadha advance dena hoga, baqi tayyar hone par.' },
    { question: 'Payment kaise karun?', answer: 'Payment JazzCash ya SadaPay se hogi.' },
    { question: 'Website kitne din mein tayyar hogi?', answer: 'Website 3 se 7 din mein tayyar ho jati hai.' },
  ],
  clothing: [
    { question: 'Kala suit ki price kya hai?', answer: 'Kala suit Rs. 4,500 ka hai.' },
    { question: 'Delivery kitne din mein hogi?', answer: 'Delivery 2 se 3 din mein ho jati hai.' },
    { question: 'Cash on delivery hai?', answer: 'Ji, cash on delivery available hai.' },
    { question: 'Size exchange ho sakta hai?', answer: 'Size 7 din ke andar exchange ho sakta hai.' },
  ],
  electronics: [
    { question: 'Mobile ki warranty kitni hai?', answer: 'Mobile par 1 saal ki warranty hai.' },
    { question: 'Installment par mil sakta hai?', answer: 'Installment 6 mahine tak available hai.' },
    { question: 'Delivery charges kitne hain?', answer: 'Delivery charges Rs. 250 hain.' },
  ],
  restaurant: [
    { question: 'Chicken karahi ki price kya hai?', answer: 'Chicken karahi Rs. 1,800 ki hai.' },
    { question: 'Home delivery hai?', answer: 'Ji, home delivery 45 minute mein ho jati hai.' },
    { question: 'Restaurant timing kya hai?', answer: 'Restaurant subah 11 se raat 12 baje tak khula hai.' },
  ],
};

let passed = 0;
const ok = (cond, name) => { assert.ok(cond, name); passed++; console.log('PASS', name); };

(async () => {
  // 1) Har dataset apne sawal ka sahi jawab retrieval mein laye
  ok(rankFAQItems(DATASETS.website, 'college ke liye banvani hai')[0].item.answer.includes('9,999'), 'website: college jumla -> college price');
  ok(rankFAQItems(DATASETS.clothing, 'kala suit kitne ka ha')[0].item.answer.includes('4,500'), 'clothing: suit price');
  ok(rankFAQItems(DATASETS.electronics, 'warranty kitni milti hai mobile par')[0].item.answer.includes('1 saal'), 'electronics: warranty');
  ok(rankFAQItems(DATASETS.restaurant, 'karahi ka rate batao')[0].item.answer.includes('1,800'), 'restaurant: karahi price');

  // 2) Spelling ghalti (fuzzy) — kisi dataset ki vocabulary hardcode nahi
  ok(rankFAQItems(DATASETS.clothing, 'delivry kitne din lagegi')[0].item.answer.includes('2 se 3 din'), 'spelling: delivry -> delivery');
  ok(rankFAQItems(DATASETS.restaurant, 'resturant timing kaya ha')[0].item.answer.includes('11 se raat 12'), 'spelling: resturant/kaya');

  // 3) Multiple intents ek message mein
  const multi = rankFAQItems(DATASETS.website, 'advance kitna hai aur payment kaisay karun');
  const multiText = multi.map((r) => r.item.answer).join(' ');
  ok(multiText.includes('Aadha advance') && multiText.includes('JazzCash'), 'multi-intent: advance + payment dono');
  ok(splitIntents('price kya hai aur delivery kitne din?').length === 2, 'splitIntents: 2 hisse');

  // 4) Follow-up context
  const follow = rankFAQItems(DATASETS.clothing, 'aur is ki delivery?', {
    history: [{ role: 'user', content: 'kala suit ki price kya hai' }],
  });
  ok(follow.some((r) => r.item.answer.includes('2 se 3 din')), 'follow-up: delivery context se mila');

  // 5) Cross-seller isolation: loader sirf usi seller ka data de,
  //    jawab mein dusre seller ka fact na aye (AI prompt bhi check)
  const store = { sellerA: DATASETS.clothing, sellerB: DATASETS.restaurant };
  let seenPrompt = '';
  const fakeAI = async ({ prompt }) => { seenPrompt = prompt; return 'Ji bhai, kala suit Rs. 4,500 ka hai aur delivery 2 se 3 din mein ho jati hai. Order karna hai to naam bhej dein.'; };
  const replyA = await smartReply({
    userId: 'sellerA', text: 'kala suit ki price aur delivery?',
    deps: { loadFAQs: async (id) => store[id] || [], askAI: fakeAI, identity: {}, products: [] },
  });
  ok(replyA.text.includes('4,500'), 'isolation: sellerA ko apna jawab');
  ok(!seenPrompt.includes('karahi') && !seenPrompt.includes('1,800'), 'isolation: sellerB ka data prompt mein nahi');

  // 6) AI down: ek-line rata jawab nahi, multi-fact mukammal jawab
  const downAI = async () => { throw new Error('quota exhausted'); };
  const replyDown = await smartReply({
    userId: 'sellerA', text: 'kala suit ki price aur delivery kitne din?',
    deps: { loadFAQs: async (id) => store[id] || [], askAI: downAI, identity: {}, products: [] },
  });
  ok(replyDown.text.includes('4,500') && replyDown.text.includes('2 se 3 din'), 'AI-down: dono facts mile');
  ok(replyDown.text.length > 60 && replyDown.text.includes('Aur kuch'), 'AI-down: ek-line rata jawab nahi');

  // 7) Missing info: data mein jawab na ho to fact invent na ho
  const missing = rankFAQItems(DATASETS.clothing, 'cricket match kab hai');
  ok(missing.length === 0 || missing[0].score < 0.12, 'missing: ghair-mutaliqa sawal relevant nahi');
  const factsEmpty = composeStoredFacts(missing, 'cricket');
  ok(factsEmpty === '', 'missing: stored facts khali, invent nahi');

  // 8) FAQ update: naya data purane ko override kare (loader fresh)
  store.sellerA = DATASETS.clothing.map((x) =>
    x.question.includes('Kala suit') ? { ...x, answer: 'Kala suit Rs. 3,999 ka hai.' } : x);
  const replyUpdated = await smartReply({
    userId: 'sellerA', text: 'kala suit ki price?',
    deps: { loadFAQs: async (id) => store[id] || [], askAI: downAI, identity: {}, products: [] },
  });
  ok(replyUpdated.text.includes('3,999') && !replyUpdated.text.includes('4,500'), 'update: nayi price, purani nahi');

  // 9) CSV ingestion: BOM + semicolon + sawal/jawab + rejected/duplicate
  const csv = '﻿sawal;jawab\nPrice kya hai?;Rs. 500 hai\nKhali jawab;\nPrice kya hai?;Rs. 600 hai\nDelivery?;2 din';
  const parsed = parseFAQCSVWithReport(Buffer.from(csv, 'utf8'));
  ok(parsed.items.length === 2 && parsed.rejected === 1 && parsed.duplicates === 1, 'csv: BOM/semicolon/sawal-jawab/rejected/duplicate report');
  const noHeader = parseFAQCSVWithReport(Buffer.from('Timing kya hai?,Subah 9 se raat 9\n"Delivery, charges?",Rs. 250', 'utf8'));
  ok(noHeader.items.length === 2 && noHeader.items[1].question === 'Delivery, charges?', 'csv: bina header + quoted comma');

  console.log(`\nuniversalFaq tests: ALL PASS (${passed})`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
