// 2026-12-31 19:07 PKT retest after PR #82: college details par
// truncated "(FSc, ICS." + Mirpur line, demo picture par poster nahi.
const assert = require('assert');
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (/models\/(ProductMedia|FAQ|Product|Chat|Message)$/.test(req)) return {};
  if (req.endsWith('services/ai') || req.endsWith('./ai')) return { askAI: async () => { throw new Error('down'); } };
  if (req.endsWith('sellerIdentity')) return { getSellerIdentity: async () => ({ businessName: 'Test' }) };
  return origLoad.call(this, req, ...rest);
};
const { pickMedia, wantsMedia } = require('../services/productMedia');
const { cleanAnswer, rankFAQItems } = require('../services/faq');
const { composeStoredFacts } = require('../services/smartReply');
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('PASS', name); };

t('truncated FAQ answer saaf: adhoora parenthesis gaya', () =>
  assert.strictEqual(
    cleanAnswer('College website: Admission ki maloomat, courses (FSc, ICS.'),
    'College website: Admission ki maloomat, courses.'));
t('mukammal answer waisa hi', () =>
  assert.strictEqual(cleanAnswer('Price Rs. 9,999 hai (discount ke saath).'),
    'Price Rs. 9,999 hai (discount ke saath).'));

const items = [
  { question: 'College ki website ki price kya hai?', answer: 'College Website discount mein sirf Rs. 9,999 mein banegi.' },
  { question: 'college ki website mein kaya kaya hoga?', answer: 'College website: Admission ki maloomat, courses (FSc, ICS.' },
  { question: 'Mirpur mein college ki website ban jaye gi, price kaya hogi?', answer: 'Ji, Mirpur ke college ki website ban jayegi.' },
  { question: 'Bagh mein college ki website ban jaye gi, price kaya hogi?', answer: 'Ji, Bagh ke college ki website ban jayegi.' },
];
const ranked = rankFAQItems(items, 'College website ki details share karin', { limit: 12 });
const facts = composeStoredFacts(ranked, 'College website ki details share karin');
console.log('FACTS:', facts);
t('stored facts mein Mirpur/Bagh nahi', () => assert.ok(!/Mirpur|Bagh/.test(facts)));
t('stored facts mein adhoora (FSc nahi', () => assert.ok(!/\(FSc/.test(facts)));
t('price fact mojood', () => assert.ok(/9,999/.test(facts)));

const media = ['College Website', 'Hotel Website', 'Online Shop Website']
  .map((n) => ({ name: n, kind: 'image', keywords: [n.toLowerCase(), 'website', 'demo'] }));
media.push({ name: 'School College Website', kind: 'image', keywords: ['college', 'school', 'website'] });
media.push({ name: 'Wrap AI Ad', kind: 'video', keywords: ['demo', 'website'] });
t('exact demo maang media hai', () => assert.strictEqual(wantsMedia('College website ki demo picture bhej do'), true));
t('tie par exact College poster jeeta', () =>
  assert.strictEqual(pickMedia(media, 'College website ki demo picture bhej do', '', '').name, 'College Website'));
t('generic demo + college history -> college poster', () =>
  assert.strictEqual(pickMedia(media, 'Website demo bhej do', '', 'College website ki details share karin').name, 'College Website'));
t('poster missing -> null honest fallback', () =>
  assert.strictEqual(pickMedia(media.filter((m) => !/college/i.test(m.name)), 'College website ki demo picture bhej do', '', ''), null));

console.log(`\n${pass} PASS`);
