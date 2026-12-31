const assert = require('assert');
const { aiHealth, buildProviderOrder, hasKey } = require('../services/ai');
let pass = 0;
function check(name, fn) { fn(); pass++; console.log('PASS', name); }
function setEnv(o) {
  for (const k of ['GEMINI_API_KEY','GROQ_API_KEY','DEEPSEEK_API_KEY','AI_PROVIDER','AI_MODEL_GEMINI','AI_MODEL_GROQ']) delete process.env[k];
  Object.assign(process.env, o);
}
// Screenshot wala case: naam hai, value khaali -> configured false, length 0
setEnv({ GEMINI_API_KEY: '', GROQ_API_KEY: 'gsk-test', DEEPSEEK_API_KEY: '', AI_PROVIDER: 'gemini' });
check('empty gemini value = not configured', () => {
  const h = aiHealth();
  assert.strictEqual(h.configured.gemini, false);
  assert.strictEqual(h.keyLengths.gemini, 0);
  assert.strictEqual(h.configured.deepseek, false);
  assert.strictEqual(h.provider, 'groq');
});
// Sirf spaces = key nahi
setEnv({ GEMINI_API_KEY: '   \n ', GROQ_API_KEY: 'gsk-test' });
check('whitespace-only gemini = not configured', () => {
  assert.strictEqual(hasKey('GEMINI_API_KEY'), false);
  assert.strictEqual(aiHealth().configured.gemini, false);
});
// Asli value + AI_PROVIDER=gemini -> Gemini primary (purana rule)
setEnv({ GEMINI_API_KEY: 'AIza-test-key-1234567890', GROQ_API_KEY: 'gsk-test', AI_PROVIDER: 'gemini' });
check('gemini key present + provider gemini = gemini primary', () => {
  const h = aiHealth();
  assert.strictEqual(h.configured.gemini, true);
  assert.ok(h.keyLengths.gemini > 0);
  assert.strictEqual(h.provider, 'gemini');
  assert.deepStrictEqual(buildProviderOrder('gemini')[0], 'gemini');
});
// Nasir 2026-12-31 20:47 "Gemini ko main kar do": purana explicit
// AI_PROVIDER=groq ab Gemini key hote hue override nahi karega,
// Gemini primary, Groq fallback. preferredProvider record rehta hai.
setEnv({ GEMINI_API_KEY: 'AIza-test-key-1234567890', GROQ_API_KEY: 'gsk-test', AI_PROVIDER: 'groq', AI_MODEL_GEMINI: 'gemini-2.5-flash' });
check('gemini main even with stale AI_PROVIDER=groq, groq fallback', () => {
  const h = aiHealth();
  assert.strictEqual(h.provider, 'gemini');
  assert.strictEqual(h.preferredProvider, 'groq');
  assert.deepStrictEqual(buildProviderOrder('groq'), ['gemini', 'groq']);
  // Stale gemini-2.5-flash env resolver se naya model banta hai
  // (2.5 new users ke liye unavailable, 2026-12-18 Render logs).
  assert.strictEqual(h.model, 'gemini-3.1-flash-lite');
});
// Trailing space wali key configured hai, length trimmed
setEnv({ GEMINI_API_KEY: '  AIza-test-key  ', GROQ_API_KEY: 'gsk-test', AI_PROVIDER: 'Gemini' });
check('padded key configured, capital Gemini provider ok', () => {
  const h = aiHealth();
  assert.strictEqual(h.configured.gemini, true);
  assert.strictEqual(h.keyLengths.gemini, 'AIza-test-key'.length);
  assert.strictEqual(h.provider, 'gemini');
});
console.log(`\n${pass} PASS`);
