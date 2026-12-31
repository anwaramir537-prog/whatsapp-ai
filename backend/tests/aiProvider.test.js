const test = require('node:test');
const assert = require('node:assert');
const { resolveGeminiModel, buildProviderOrder, aiHealth } = require('../services/ai');

test('stale gemini models ignored, naya model use hota hai', () => {
  assert.strictEqual(resolveGeminiModel('gemini-2.5-flash'), 'gemini-3.1-flash-lite');
  assert.strictEqual(resolveGeminiModel('gemini-1.5-flash'), 'gemini-3.1-flash-lite');
  assert.strictEqual(resolveGeminiModel('models/gemini-2.5-flash'), 'gemini-3.1-flash-lite');
  assert.strictEqual(resolveGeminiModel(''), 'gemini-3.1-flash-lite');
  assert.strictEqual(resolveGeminiModel(undefined), 'gemini-3.1-flash-lite');
});

test('gemini-3.1 ya naya explicit model qabool hai, 3.0-flash-lite stale hai', () => {
  assert.strictEqual(resolveGeminiModel('gemini-3.0-flash-lite'), 'gemini-3.1-flash-lite');
  assert.strictEqual(resolveGeminiModel('gemini-3.1-flash-lite'), 'gemini-3.1-flash-lite');
  assert.strictEqual(resolveGeminiModel('models/gemini-3.1-flash'), 'gemini-3.1-flash');
});

test('Nasir gemini main (2026-12-31 20:47): gemini key ho to gemini pehle, na ho to groq primary', () => {
  process.env.GEMINI_API_KEY = 'test';
  process.env.GROQ_API_KEY = 'test';
  delete process.env.DEEPSEEK_API_KEY;
  assert.deepStrictEqual(buildProviderOrder('groq'), ['gemini', 'groq']);
  assert.deepStrictEqual(buildProviderOrder('gemini'), ['gemini', 'groq']);
  delete process.env.GEMINI_API_KEY;
  assert.deepStrictEqual(buildProviderOrder('groq'), ['groq']);
  assert.deepStrictEqual(buildProviderOrder('gemini'), ['groq']);
  process.env.AI_PROVIDER = 'gemini';
  const h = aiHealth();
  assert.strictEqual(h.provider, 'groq');
  assert.ok(h.model.length > 0 && !h.model.startsWith('gemini'));
  delete process.env.AI_PROVIDER;
});
