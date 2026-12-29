// 2026-12-29 05:40-05:44 retest after PR80: online shop website,
// design/demo maang par poster nahi, naam nahi poochha gaya.
const assert = require('assert');
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req.endsWith('models/ProductMedia') || req.endsWith('models/FAQ')) return {};
  return origLoad.call(this, req, ...rest);
};
const { wantsMedia, requestedKind, pickMedia } = require('../services/productMedia');
const { shouldAskNameFirst, todayPKT } = require('../utils/customerName');
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('PASS', name); };

for (const s of ['Is website ka design bhej den', 'Online shop ka demo bhej de',
  'Yaar online shop ka design bhej do', 'Online shop ka demo bhej do',
  'design dikhao', 'sample bhej dein', 'namuna bhej do']) {
  t(`wantsMedia: ${s}`, () => assert.strictEqual(wantsMedia(s), true));
  t(`image kind: ${s}`, () => assert.strictEqual(requestedKind(s), 'image'));
}
t('design info sawal media nahi', () => assert.strictEqual(wantsMedia('design kaisa hoga'), false));
t('price sawal media nahi', () => assert.strictEqual(wantsMedia('online shop ki price kya hai'), false));

const media = [
  { name: 'Online Shop Website', kind: 'image', keywords: ['online shop', 'ecommerce', 'website'] },
  { name: 'College Website', kind: 'image', keywords: ['college', 'school', 'website'] },
  { name: 'Wrap AI', kind: 'video', keywords: ['wrap ai', 'demo', 'video', 'website'] },
];
t('online shop design -> online poster', () =>
  assert.strictEqual(pickMedia(media, 'Yaar online shop ka design bhej do', 'Online Shop / E-commerce Website').name, 'Online Shop Website'));
t('generic demo + online context -> online poster, ad video nahi', () =>
  assert.strictEqual(pickMedia(media, 'Online shop ka demo bhej do', '').name, 'Online Shop Website'));
t('poster missing -> null (honest fallback, random nahi)', () =>
  assert.strictEqual(pickMedia([media[1], media[2]], 'Online shop ka demo bhej do', 'Online Shop'), null));

const today = todayPKT();
t('existing chat, naam unknown, aaj nahi poochha -> name first', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: '', nameAskedAt: null, lastHookDate: today }, today), true));
t('naam mojood -> dobara nahi', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: 'Wahab', nameAskedAt: null }, today), false));
t('aaj poochha ja chuka, jawab nahi -> trap nahi, sawal ka jawab do', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: '', nameAskedAt: new Date() }, today), false));
t('stored Hi + order Wahab -> recover, dobara nahi', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: 'Hi', orderState: { name: 'Wahab' } }, today), false));

console.log(`\n${pass} PASS`);
