const test = require('node:test');
const assert = require('node:assert');
const { fallbackReply, greetingPrefix } = require('../utils/fallbackReply');
const { buildAIPrompt, buildSmartPrompt, identityBlock } = require('../utils/prompt');

const ID = { businessName: 'Noorvia Enterprise', sellerName: 'Abdul Rauf' };

test('first reply greets with business + seller name (Roman Urdu)', () => {
  const r = fallbackReply('Assalam o Alaikum, kuch maloom karna tha', [], ID);
  assert.match(r, /Assalam o Alaikum! Noorvia Enterprise mein khush aamdeed/);
  assert.match(r, /Main Abdul Rauf ki taraf se hazir hoon/);
});

test('delivery charges first reply: greeting + clarifying, no invented amount', () => {
  const r = fallbackReply('Delivery charges kitne hain?', [], ID);
  assert.match(r, /Noorvia Enterprise/);
  assert.match(r, /kis shehar/);
  assert.doesNotMatch(r, /Rs\.?\s?\d/);
});

test('greeting not repeated mid-conversation', () => {
  const history = [{ role: 'user', text: 'Assalam o Alaikum' }, { role: 'assistant', text: 'Walaikum assalam' }];
  const r = fallbackReply('Delivery charges kitne hain?', history, ID);
  assert.doesNotMatch(r, /khush aamdeed/);
  assert.match(r, /kis shehar/);
});

test('no identity set -> no greeting prefix, reply still fine', () => {
  assert.strictEqual(greetingPrefix({}, true), '');
  const r = fallbackReply('Assalam o Alaikum, kuch maloom karna tha', [], {});
  assert.match(r, /Shukriya/);
  assert.doesNotMatch(r, /khush aamdeed/);
});

test('business name only / seller name only greetings', () => {
  assert.match(greetingPrefix({ businessName: 'Ali Store' }, true), /Ali Store mein khush aamdeed/);
  assert.match(greetingPrefix({ sellerName: 'Ali' }, true), /Main Ali ki taraf se hazir hoon/);
});

test('introduction with identity: no double khush aamdeed', () => {
  const r = fallbackReply('Mara name Abdul rauf ha', [], ID);
  assert.match(r, /Noorvia Enterprise mein khush aamdeed/);
  assert.strictEqual((r.match(/khush aamdeed/g) || []).length, 1);
});

test('prompts carry identity + human tone + hard rules', () => {
  for (const build of [buildAIPrompt, buildSmartPrompt]) {
    const p = build({ userMessage: 'price batao', faqItems: [{ question: 'Q', answer: 'A' }], history: [], identity: ID });
    assert.match(p, /Noorvia Enterprise/);
    assert.match(p, /Abdul Rauf/);
    assert.match(p, /HUMAN TONE/);
    assert.match(p, /2-4 complete lines/);
    assert.match(p, /Never invent prices/);
    assert.match(p, /Baji ONLY if/);
    assert.match(p, /NEVER reply in Hindi/);
  }
});

test('prompt without identity has no identity block but keeps human tone', () => {
  assert.strictEqual(identityBlock({}), '');
  const p = buildSmartPrompt({ userMessage: 'hello', faqItems: [], history: [] });
  assert.doesNotMatch(p, /IDENTITY:/);
  assert.match(p, /HUMAN TONE/);
});
