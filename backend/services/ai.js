const fetch = global.fetch || require('node-fetch');

async function fetchJsonWithTimeout(url, options, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const body = await response.json().catch(() => ({}));
    return { response, body };
  } finally {
    clearTimeout(timer);
  }
}

const lastAiStatus = { lastOkAt: null, lastProvider: null, lastError: null, lastErrorAt: null };
const GROQ_MODEL = 'openai/gpt-oss-120b';
// llama-3.3-70b-versatile is account par exist nahi karta (healthz
// lastError 2026-12-31 19:29 PKT) — fallback model par jaana matlab
// pakki nakami. Primary fail ho to wohi primary ek dafa retry.
function resolveGroqModel(raw) { return String(raw || '').trim() || GROQ_MODEL; }
// Env value sirf spaces ho to woh key nahi hai. Presence hamesha
// trim ke baad check karo, aur call mein bhi trimmed key bhejo —
// copy-paste ki trailing space/newline key ko kharab na kare.
function envKey(name) { return String(process.env[name] || '').trim(); }
function hasKey(name) { return envKey(name).length > 0; }
function aiHealth() {
  const order = buildProviderOrder(process.env.AI_PROVIDER || 'gemini');
  const provider = order[0] || null;
  return {
    configured: { gemini: hasKey('GEMINI_API_KEY'), groq: hasKey('GROQ_API_KEY'), deepseek: hasKey('DEEPSEEK_API_KEY') },
    // Sirf lambai (value kabhi nahi): 0 = server ko khaali mili,
    // >0 = value server tak pahunchi hai. Screenshot mein naam hona
    // kafi nahi, Save+deploy ke baad hi value running service ko milti hai.
    keyLengths: { gemini: envKey('GEMINI_API_KEY').length, groq: envKey('GROQ_API_KEY').length, deepseek: envKey('DEEPSEEK_API_KEY').length },
    preferredProvider: String(process.env.AI_PROVIDER || 'gemini').trim().toLowerCase(),
    provider,
    model: provider === 'groq' ? resolveGroqModel(process.env.AI_MODEL_GROQ) : resolveGeminiModel(process.env.AI_MODEL_GEMINI),
    ...lastAiStatus,
  };
}
async function askAI({ provider = process.env.AI_PROVIDER || 'gemini', prompt, system }) {
  if (!prompt) throw new Error('prompt required');
  const order = buildProviderOrder(provider);
  let lastErr;
  for (const p of order) {
    try {
      let out;
      if (p === 'groq') out = await groq(prompt, system);
      else if (p === 'gemini') out = await gemini(prompt, system);
      else if (p === 'deepseek') out = await deepseek(prompt, system);
      else continue;
      console.log('🧠 AI provider used:', p);
      lastAiStatus.lastOkAt = new Date().toISOString(); lastAiStatus.lastProvider = p;
      return out;
    } catch (e) { console.warn('AI provider failed:', p, e?.message || e); lastErr = e; lastAiStatus.lastError = `${p}: ${e?.message || e}`.slice(0, 300); lastAiStatus.lastErrorAt = new Date().toISOString(); }
  }
  if (lastErr) throw lastErr;
  throw new Error('no provider available');
}

// Render logs 2026-12-18: gemini-2.5-flash "no longer available to new
// users" aur Groq free RPD limit (100/100) khatam. Stale Gemini model env
// mein ho to ignore karke naya model use karo, bilkul voice-model fix ki
// tarah. gemini-3.0-flash-lite v1beta par not-found hai (2026-12-18 logs),
// sahi ID gemini-3.1-flash-lite hai. Sirf gemini-3.1 ya naya qabool hai.
const GEMINI_MODEL = 'gemini-3.1-flash-lite';
function resolveGeminiModel(raw) {
  const m = String(raw || '').trim().replace(/^models\//, '');
  const ver = m.match(/^gemini-(\d+(?:\.\d+)?)/i);
  if (ver && Number(ver[1]) >= 3.1) return m;
  return GEMINI_MODEL;
}

function buildProviderOrder(preferredRaw) {
  // 'Gemini' with a capital G (as typed in Render) must still match.
  const preferred = String(preferredRaw || 'gemini').trim().toLowerCase();
  const have = {
    groq: hasKey('GROQ_API_KEY'),
    gemini: hasKey('GEMINI_API_KEY'),
    deepseek: hasKey('DEEPSEEK_API_KEY'),
  };
  // Nasir decision 2026-12-31 20:47 PKT: "Gemini ko main kar do" —
  // Gemini key Render par lag gayi hai, is liye GEMINI_API_KEY ho to
  // Gemini primary, Groq fallback (limit/failure par). Ye faisla
  // usi din ke pehle "Groq par switch kar do" ko supersede karta hai,
  // jo tab tha jab Gemini key khaali thi; is liye purana explicit
  // AI_PROVIDER=groq ab Gemini key hote hue override nahi karega.
  // Gemini key na ho to Groq primary (bot band na ho).
  const base = ['gemini', 'groq', 'deepseek'];
  let ordered;
  if (have.gemini) ordered = base;
  else if (have[preferred]) ordered = [preferred, ...base.filter(p => p !== preferred)];
  else ordered = ['groq', ...base.filter(p => p !== 'groq')];
  return ordered.filter(p => have[p]);
}

async function gemini(prompt, system) {
  const key = envKey('GEMINI_API_KEY');
  const model = resolveGeminiModel(process.env.AI_MODEL_GEMINI);
  if (!key) throw new Error('GEMINI_API_KEY missing');
  const body = {
    contents: [{ parts: [{ text: [system, prompt].filter(Boolean).join('\n\n') }]}],
    // Jawab adhoora katne ki wajah: output limit set nahi thi aur
    // thinking tokens jawab ki jagah kha jate thay (2026-12-26 test:
    // jawab ~100 characters par kat gaya). Limit barhao, thinking band.
    generationConfig: {
      maxOutputTokens: 1024,
      temperature: Number(process.env.AI_TEMPERATURE || 0.7),
      thinkingConfig: { thinkingBudget: 0 },
    },
  };
  const { response: r, body: j } = await fetchJsonWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error(j?.error?.message || r.statusText || 'gemini request failed');
  const text = (j?.candidates?.[0]?.content?.parts || []).map((p) => p?.text || '').join('');
  if (!text.trim()) throw new Error('gemini empty');
  return text.trim();
}

async function deepseek(prompt, system) {
  const key = envKey('DEEPSEEK_API_KEY');
  const model = process.env.AI_MODEL_DEEPSEEK || 'deepseek-chat';
  if (!key) throw new Error('DEEPSEEK_API_KEY missing');
  const body = {
    model,
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: prompt }
    ],
    temperature: Number(process.env.AI_TEMPERATURE || 0.7),
    max_tokens: 1024,
  };
  const { response: r, body: j } = await fetchJsonWithTimeout('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` }, body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error(j?.error?.message || r.statusText || 'deepseek request failed');
  const text = j?.choices?.[0]?.message?.content || '';
  if (!text.trim()) throw new Error('deepseek empty');
  return text.trim();
}

async function groq(prompt, system) {
  const key = envKey('GROQ_API_KEY');
  if (!key) throw new Error('GROQ_API_KEY missing');
  const primary = resolveGroqModel(process.env.AI_MODEL_GROQ);
  try { return await groqCall(prompt, system, key, primary); }
  catch (e) {
    // Ek retry wohi primary model: gpt-oss reasoning model hai,
    // kabhi reasoning tokens max_tokens kha kar content empty
    // de deta hai ('groq empty'), kabhi lamhati rate-limit.
    // Doosra model is account par verified nahi, is liye nahi.
    console.warn('Groq primary failed, same-model retry:', primary, e?.message || e);
    return groqCall(prompt, system, key, primary);
  }
}
async function groqCall(prompt, system, key, model) {
  const body = {
    model,
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: prompt }
    ],
    temperature: Number(process.env.AI_TEMPERATURE || 0.7),
    // gpt-oss reasoning tokens bhi isi budget mein ginte hain;
    // 1024 par content empty aa sakta hai. Budget barhao aur
    // reasoning halki rakho taake jawab hamesha bane.
    max_tokens: 2048,
    ...(/^openai\/gpt-oss/i.test(model) ? { reasoning_effort: 'low' } : {}),
  };
  const { response: r, body: j } = await fetchJsonWithTimeout('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` }, body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error(j?.error?.message || r.statusText || 'groq request failed');
  const text = j?.choices?.[0]?.message?.content || '';
  if (!text.trim()) throw new Error('groq empty');
  return text.trim();
}

// Image input (Payment Screenshot Check, 2026-12-17): sirf Gemini
// generateContent inlineData support karta hai hamare providers mein —
// Groq/DeepSeek text models ko image nahi bheji jati. Fail-safe hai:
// key na ho, quota khatam ho ya koi bhi error aaye to null wapis, taake
// caller ka flow (screenshot note + seller alert) kabhi na ruke.
async function askGeminiVision({ prompt, imageBuffer, mimetype }) {
  try {
    const key = envKey('GEMINI_API_KEY');
    if (!key || !prompt || !imageBuffer?.length) return null;
    // Inline base64 ki had: bohat bari image vision ko nahi bhejte.
    if (imageBuffer.length > 6 * 1024 * 1024) return null;
    const model = resolveGeminiModel(process.env.AI_MODEL_GEMINI);
    const body = {
      contents: [{
        parts: [
          { text: prompt },
          { inlineData: { mimeType: mimetype || 'image/jpeg', data: imageBuffer.toString('base64') } },
        ],
      }],
      generationConfig: { temperature: 0 },
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let r;
    try {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      console.warn('Gemini vision failed:', j?.error?.message || r.statusText || r.status);
      return null;
    }
    const text = (j?.candidates?.[0]?.content?.parts || [])
      .map((p) => p?.text || '')
      .join('')
      .trim();
    return text || null;
  } catch (e) {
    console.warn('Gemini vision failed:', e?.message || e);
    return null;
  }
}

module.exports = { askAI, aiHealth, hasKey, envKey, askGeminiVision, resolveGeminiModel, resolveGroqModel, buildProviderOrder, GEMINI_MODEL, GROQ_MODEL, fetchJsonWithTimeout };
