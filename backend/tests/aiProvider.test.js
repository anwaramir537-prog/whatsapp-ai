const test = require('node:test');
const assert = require('node:assert');
const { resolveGeminiModel, buildProviderOrder } = require('../services/ai');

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

test('gemini key ho to gemini pehle, groq baad mein', () => {
  process.env.GEMINI_API_KEY = 'test';
  process.env.GROQ_API_KEY = 'test';
  delete process.env.DEEPSEEK_API_KEY;
  assert.deepStrictEqual(buildProviderOrder('groq'), ['gemini', 'groq']);
  delete process.env.GEMINI_API_KEY;
  assert.deepStrictEqual(buildProviderOrder('groq'), ['groq']);
});
