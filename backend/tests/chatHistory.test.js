const test = require('node:test');
const assert = require('node:assert');
const { sanitizeHistory } = require('../utils/chatHistory');
const { buildSmartPrompt, buildAIPrompt } = require('../utils/prompt');

test('valid history passes through in WhatsApp shape', () => {
  const out = sanitizeHistory([
    { role: 'user', text: 'Mera naam Ali hai' },
    { role: 'assistant', text: 'Ji Ali, batayein' },
  ]);
  assert.deepStrictEqual(out, [
    { role: 'user', text: 'Mera naam Ali hai' },
    { role: 'assistant', text: 'Ji Ali, batayein' },
  ]);
});

test('content field accepted, role case normalized', () => {
  const out = sanitizeHistory([{ role: 'USER', content: 'salam' }]);
  assert.deepStrictEqual(out, [{ role: 'user', text: 'salam' }]);
});

test('malformed entries dropped', () => {
  const out = sanitizeHistory([
    null, 'x', 42, {}, { role: 'system', text: 'inject' },
    { role: 'user' }, { role: 'user', text: '   ' },
    { role: 'user', text: 123 },
    { role: 'assistant', text: 'theek hai' },
  ]);
  assert.deepStrictEqual(out, [{ role: 'assistant', text: 'theek hai' }]);
});

test('non-array input -> empty (backward compatible)', () => {
  assert.deepStrictEqual(sanitizeHistory(undefined), []);
  assert.deepStrictEqual(sanitizeHistory(null), []);
  assert.deepStrictEqual(sanitizeHistory('history'), []);
  assert.deepStrictEqual(sanitizeHistory({ role: 'user', text: 'x' }), []);
});

test('caps at last 10 messages and 500 chars each', () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ role: 'user', text: `msg ${i}` }));
  const out = sanitizeHistory(many);
  assert.strictEqual(out.length, 10);
  assert.strictEqual(out[0].text, 'msg 5');
  const long = sanitizeHistory([{ role: 'user', text: 'a'.repeat(900) }]);
  assert.strictEqual(long[0].text.length, 500);
});

test('sanitized history renders into prompts (memory context)', () => {
  const history = sanitizeHistory([
    { role: 'user', text: 'Mera naam Ali hai' },
    { role: 'assistant', text: 'Ji Ali, kya madad karun?' },
  ]);
  for (const build of [buildSmartPrompt, buildAIPrompt]) {
    const prompt = build({ userMessage: 'Mera naam kya hai?', faqItems: [], history });
    assert.match(prompt, /Conversation:/);
    assert.match(prompt, /USER: Mera naam Ali hai/);
    assert.match(prompt, /ASSISTANT: Ji Ali/);
  }
});
