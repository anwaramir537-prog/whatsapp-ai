const { test } = require('node:test');
const assert = require('node:assert');
const {
  extractAmounts,
  parseUrduNumberWords,
  spokenAmountsMatch,
  buildSpokenMessages,
  isUsableSpoken,
} = require('../utils/spokenVersion');

test('extractAmounts: prices and days, phone/order/url excluded', () => {
  assert.deepStrictEqual(
    extractAmounts('Rs. 999/month, pehle 7 din free. Order WA-123456, call 03115276781, https://example.com/x9'),
    [999, 7]
  );
  assert.deepStrictEqual(extractAmounts('Total 2,499 rupay, 2 suit'), [2499, 2]);
  assert.deepStrictEqual(extractAmounts('koi number nahi'), []);
});

test('parseUrduNumberWords: compounds', () => {
  assert.deepStrictEqual(parseUrduNumberWords('نو سو ننانوے روپے'), [999]);
  assert.deepStrictEqual(parseUrduNumberWords('سات دن'), [7]);
  assert.deepStrictEqual(parseUrduNumberWords('ایک ہزار پانچ سو روپے'), [1500]);
  assert.deepStrictEqual(parseUrduNumberWords('دو ہزار چار سو ننانوے'), [2499]);
  assert.deepStrictEqual(parseUrduNumberWords('کوئی عدد نہیں'), []);
});

test('spokenAmountsMatch: same amount in Urdu words passes', () => {
  assert.strictEqual(
    spokenAmountsMatch('Wrap AI Rs. 999/month hai, pehle 7 din free.',
      'Wrap AI کی قیمت نو سو ننانوے روپے مہینہ ہے، پہلے سات دن بالکل مفت ہیں۔'),
    true
  );
});

test('spokenAmountsMatch: changed price is rejected', () => {
  assert.strictEqual(
    spokenAmountsMatch('Rs. 999/month', 'قیمت آٹھ سو ننانوے روپے ہے۔'),
    false
  );
  assert.strictEqual(
    spokenAmountsMatch('Rs. 999/month', 'قیمت 899 روپے ہے۔'),
    false
  );
});

test('spokenAmountsMatch: invented big amount is rejected, small article tolerated', () => {
  assert.strictEqual(
    spokenAmountsMatch('Shukriya, team jald jawab degi.', 'شکریہ، ایک ہزار روپے بھیج دیں۔'),
    false
  );
  assert.strictEqual(
    spokenAmountsMatch('Shukriya, team jald jawab degi.', 'شکریہ، ایک منٹ میں جواب دیتے ہیں۔'),
    true
  );
});

test('buildSpokenMessages: hard rules in prompt', () => {
  const msgs = buildSpokenMessages('Rs. 999, link https://example.com');
  assert.strictEqual(msgs.length, 2);
  assert.match(msgs[0].content, /own words/);
  assert.match(msgs[0].content, /never change or invent any price/);
  assert.match(msgs[0].content, /نو سو ننانوے روپے/);
  assert.match(msgs[0].content, /Never read a website link or phone number/);
  assert.match(msgs[0].content, /maximum 60 words/);
  assert.strictEqual(msgs[1].content, 'Rs. 999, link https://example.com');
});

test('isUsableSpoken: link, empty, non-Urdu and changed amount rejected', () => {
  const orig = 'Price Rs. 999 hai, website https://whatsapp-ai-ashy.vercel.app';
  assert.strictEqual(isUsableSpoken(orig, 'قیمت نو سو ننانوے روپے ہے، لنک پیغام میں بھیج دیا ہے۔'), true);
  assert.strictEqual(isUsableSpoken(orig, 'قیمت نو سو ننانوے روپے ہے https://example.com'), false);
  assert.strictEqual(isUsableSpoken(orig, ''), false);
  assert.strictEqual(isUsableSpoken(orig, 'Price is nine hundred ninety nine rupees.'), false);
  assert.strictEqual(isUsableSpoken(orig, 'قیمت پانچ سو روپے ہے۔'), false);
});
