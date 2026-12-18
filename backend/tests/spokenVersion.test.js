const { test } = require('node:test');
const assert = require('node:assert');
const {
  extractAmounts,
  parseUrduNumberWords,
  spokenAmountsMatch,
  buildSpokenMessages,
  isUsableSpoken,
  sanitizeForSpeech,
  containsPhoneLike,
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
  assert.match(msgs[0].content, /maximum 40 words/);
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


test('sanitizeForSpeech: phone variants stripped, amounts Urdu alfaaz mein (2026-12-18: digits voice ghalat parhti thi)', () => {
  for (const num of ['03115276781', '0311-5276781', '+92 311 5276781', '0311 5276781', '+923115276781']) {
    const out = sanitizeForSpeech(`Demo ke liye ${num} par message karein, price Rs. 999 hai`);
    assert.ok(!out.includes('5276781'), num + ' -> ' + out);
    assert.match(out, /نمبر پیغام میں بھیج دیا ہے/);
    assert.match(out, /نو سو ننانوے روپے/);
    assert.strictEqual(containsPhoneLike(out), false);
  }
});

test('sanitizeForSpeech: URL, wa.me and order number stripped', () => {
  const out = sanitizeForSpeech('Order WA-123456 confirm hai, website https://whatsapp-ai-ashy.vercel.app aur wa.me/923115276781');
  assert.ok(!/WA-123456|https?:|wa\.me|5276781/.test(out), out);
  assert.match(out, /آرڈر نمبر پیغام میں بھیج دیا ہے/);
  assert.match(out, /لنک پیغام میں بھیج دیا ہے/);
});

test('isUsableSpoken: spoken version containing phone digits rejected', () => {
  const orig = 'Demo number 03115276781 hai';
  assert.strictEqual(isUsableSpoken(orig, 'ڈیمو نمبر 03115276781 ہے۔'), false);
  assert.strictEqual(isUsableSpoken(orig, 'نمبر پیغام میں بھیج دیا ہے۔'), true);
});

test('buildVoiceSettings: speed default 1.0 natural, env override clamped', () => {
  const { buildVoiceSettings } = require('../services/tts');
  assert.strictEqual(buildVoiceSettings({}).speed, 1.0);
  assert.strictEqual(buildVoiceSettings({ ELEVENLABS_TTS_SPEED: '1.05' }).speed, 1.05);
  assert.strictEqual(buildVoiceSettings({ ELEVENLABS_TTS_SPEED: '2' }).speed, 1.2);
  assert.strictEqual(buildVoiceSettings({ ELEVENLABS_TTS_SPEED: '0.5' }).speed, 0.9);
  assert.strictEqual(buildVoiceSettings({ ELEVENLABS_TTS_SPEED: 'abc' }).speed, 1.0);
});

test('ElevenLabs model: default eleven_v3 (Urdu), env override respected', () => {
  const { resolveElevenLabsModel, isUrduCapableModel } = require('../services/tts');
  assert.strictEqual(resolveElevenLabsModel({}), 'eleven_v3');
  assert.strictEqual(resolveElevenLabsModel({ ELEVENLABS_TTS_MODEL: 'eleven_v4' }), 'eleven_v4');
  assert.strictEqual(resolveElevenLabsModel({ ELEVENLABS_TTS_MODEL: '  ' }), 'eleven_v3');
  // Render legacy env eleven_turbo_v2_5 has no Urdu — must be ignored.
  assert.strictEqual(resolveElevenLabsModel({ ELEVENLABS_TTS_MODEL: 'eleven_turbo_v2_5' }), 'eleven_v3');
  assert.strictEqual(resolveElevenLabsModel({ ELEVENLABS_TTS_MODEL: 'eleven_multilingual_v2' }), 'eleven_v3');
  assert.strictEqual(isUrduCapableModel('eleven_v3'), true);
  assert.strictEqual(isUrduCapableModel('eleven_v4_turbo'), true);
  assert.strictEqual(isUrduCapableModel('eleven_multilingual_v2'), false);
});

test('buildElevenLabsRequest: v3 gets language_code ur + stability/speed only', () => {
  const { buildElevenLabsRequest } = require('../services/tts');
  const body = buildElevenLabsRequest('سلام، قیمت نو سو ننانوے روپے ہے۔', {});
  assert.strictEqual(body.model_id, 'eleven_v3');
  assert.strictEqual(body.language_code, 'ur');
  assert.deepStrictEqual(body.voice_settings, { stability: 0.5, similarity_boost: 0.75, style: 0, speed: 1.0 });
});

test('buildElevenLabsRequest: v4 no speed, v2 fallback full settings no language_code', () => {
  const { buildElevenLabsRequest } = require('../services/tts');
  const v4 = buildElevenLabsRequest('سلام۔', { ELEVENLABS_TTS_MODEL: 'eleven_v4' });
  assert.strictEqual(v4.language_code, 'ur');
  assert.deepStrictEqual(v4.voice_settings, { stability: 0.5, similarity_boost: 0.8 });
  const v2 = buildElevenLabsRequest('سلام۔', {}, 'eleven_multilingual_v2');
  assert.strictEqual('language_code' in v2, false);
  assert.strictEqual(v2.voice_settings.speed, 1.0);
  assert.strictEqual(v2.voice_settings.use_speaker_boost, true);
});

test('elevenLabsModelAttempts: primary then multilingual v2 fallback once', () => {
  const { elevenLabsModelAttempts } = require('../services/tts');
  assert.deepStrictEqual(elevenLabsModelAttempts({}), ['eleven_v3', 'eleven_multilingual_v2']);
  assert.deepStrictEqual(
    elevenLabsModelAttempts({ ELEVENLABS_TTS_MODEL: 'eleven_multilingual_v2' }),
    ['eleven_v3', 'eleven_multilingual_v2']
  );
});

test('buildSpokenMessages: Urdu punctuation instruction present', () => {
  const msgs = buildSpokenMessages('Price Rs. 999 hai?');
  assert.match(msgs[0].content, /Urdu punctuation \(۔ ، ؟\)/);
});
