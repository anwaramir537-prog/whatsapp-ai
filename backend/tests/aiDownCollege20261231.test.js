// 2026-12-31 19:18 retest: AI compose fail -> stored-facts ne
// "Kis business ki website banwani hai?" do dafa stitch kar diya,
// halanke customer ne college bata diya tha.
const Module = require('module'); const orig = Module._load;
Module._load = function (r, ...a) { if (r.includes('models/')) return {}; return orig.call(this, r, ...a); };
const items = require('../../faq_v5.json');
const { rankFAQItems } = require('../services/faq');
const { composeStoredFacts } = require('../services/smartReply');
const { pickMedia } = require('../services/productMedia');
let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : fail++; console.log(cond ? 'PASS' : 'FAIL', name); };
for (const q of ['College website ki details share karin', 'Yaar college ki website banvani hai']) {
  const facts = composeStoredFacts(rankFAQItems(items, q, { limit: 12 }), q);
  check(q + ' -> price fact', facts.includes('9,999'));
  check(q + ' -> no kis business repeat', !/kis business/i.test(facts));
  check(q + ' -> no truncated', !facts.includes('(FSc'));
}
const media = [
  { name: 'Restaurant Website Demo', kind: 'video', keywords: [] },
  { name: 'College Website Poster', kind: 'image', keywords: [] },
  { name: 'Online Shop Poster', kind: 'image', keywords: [] },
  { name: 'Clinic Website Poster', kind: 'image', keywords: [] },
  { name: 'Restaurant Website Poster', kind: 'image', keywords: [] },
  { name: 'Video', kind: 'video', keywords: [] }, { name: 'Video', kind: 'video', keywords: [] },
];
check('demo pick college poster', pickMedia(media, 'College website ka demo bhej do', '', '')?.name === 'College Website Poster');
console.log(`\n${pass} PASS, ${fail} FAIL`); process.exit(fail ? 1 : 0);
