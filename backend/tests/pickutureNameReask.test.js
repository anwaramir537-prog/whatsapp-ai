// 2026-12-29 06:01 retest after PR81: "Online shop website" par naam
// nahi poochha, "Online shop ke liye demo pickuture bhej do" par jawab nahi.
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

// Exact transcript + typo variants
for (const s of ['Online shop ke liye demo pickuture bhej do', 'demo pickter bhej do',
  'pikchar bhejo', 'online shop ki pikture bhej dein', 'pictur dikhao',
  'demo bhej do', 'damo bhej do', 'online shop ka postar bhej do',
  'tasweer bhej do', 'photu bhejo']) {
  t(`wantsMedia: ${s}`, () => assert.strictEqual(wantsMedia(s), true));
  t(`image kind: ${s}`, () => assert.strictEqual(requestedKind(s), 'image'));
}
t('vedio typo video kind', () => assert.strictEqual(requestedKind('online shop ki vedio bhej do'), 'video'));
t('price sawal media nahi', () => assert.strictEqual(wantsMedia('Online shop website'), false));
t('design info media nahi', () => assert.strictEqual(wantsMedia('design kaisa hoga'), false));

const media = [
  { name: 'Online Shop Website', kind: 'image', keywords: ['online shop', 'ecommerce', 'website'] },
  { name: 'College Website', kind: 'image', keywords: ['college', 'school', 'website'] },
  { name: 'Wrap AI', kind: 'video', keywords: ['wrap ai', 'demo', 'video', 'website'] },
];
t('exact pickuture maang -> online poster, ad video nahi', () =>
  assert.strictEqual(pickMedia(media, 'Online shop ke liye demo pickuture bhej do', '').name, 'Online Shop Website'));
t('poster missing -> null honest fallback', () =>
  assert.strictEqual(pickMedia([media[1], media[2]], 'Online shop ke liye demo pickuture bhej do', 'Online Shop'), null));

// Name re-ask: existing chat, aaj poochha tha, naam nahi mila
const today = todayPKT();
const now = Date.now();
t('naam unknown, 1 ghanta pehle poochha -> dobara poochho', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: '', nameAskedAt: new Date(now - 3600e3) }, today, now), true));
t('naam unknown, 5 minute pehle poochha -> trap nahi', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: '', nameAskedAt: new Date(now - 300e3) }, today, now), false));
t('naam unknown, kabhi nahi poochha -> poochho', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: '', nameAskedAt: null }, today, now), true));
t('Wahab mojood -> dobara nahi', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: 'Wahab', nameAskedAt: new Date(now - 3600e3) }, today, now), false));
t('stored Hi -> self-heal poochho', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: 'Hi', nameAskedAt: new Date(now - 300e3) }, today, now), true));
t('orderState Wahab recover -> dobara nahi', () =>
  assert.strictEqual(shouldAskNameFirst({ customerName: 'Hi', orderState: { name: 'Wahab' } }, today, now), false));

console.log(`\n${pass} PASS`);
