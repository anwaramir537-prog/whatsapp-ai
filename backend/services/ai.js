const fetch = global.fetch || require('node-fetch');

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
      return out;
    } catch (e) { console.warn('AI provider failed:', p, e?.message || e); lastErr = e; }
  }
  if (lastErr) throw lastErr;
  throw new Error('no provider available');
}

function buildProviderOrder(preferredRaw) {
  // 'Gemini' with a capital G (as typed in Render) must still match.
  const preferred = String(preferredRaw || 'gemini').trim().toLowerCase();
  const have = {
    groq: !!process.env.GROQ_API_KEY,
    gemini: !!process.env.GEMINI_API_KEY,
    deepseek: !!process.env.DEEPSEEK_API_KEY,
  };
  const base = ['groq','gemini','deepseek'];
  const ordered = [preferred, ...base.filter(p => p !== preferred)];
  return ordered.filter(p => have[p]);
}

async function gemini(prompt, system) {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.AI_MODEL_GEMINI || 'gemini-1.5-flash';
  if (!key) throw new Error('GEMINI_API_KEY missing');
  const body = {
    contents: [{ parts: [{ text: [system, prompt].filter(Boolean).join('\n\n') }]}]
  };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || r.statusText || 'gemini request failed');
  const text = j?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!text.trim()) throw new Error('gemini empty');
  return text.trim();
}

async function deepseek(prompt, system) {
  const key = process.env.DEEPSEEK_API_KEY;
  const model = process.env.AI_MODEL_DEEPSEEK || 'deepseek-chat';
  if (!key) throw new Error('DEEPSEEK_API_KEY missing');
  const body = {
    model,
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: prompt }
    ],
    temperature: Number(process.env.AI_TEMPERATURE || 0.7),
  };
  const r = await fetch('https://api.deepseek.com/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` }, body: JSON.stringify(body)
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || r.statusText || 'deepseek request failed');
  const text = j?.choices?.[0]?.message?.content || '';
  if (!text.trim()) throw new Error('deepseek empty');
  return text.trim();
}

async function groq(prompt, system) {
  const key = process.env.GROQ_API_KEY;
  const model = process.env.AI_MODEL_GROQ || 'openai/gpt-oss-120b';
  if (!key) throw new Error('GROQ_API_KEY missing');
  const body = {
    model,
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: prompt }
    ],
    temperature: Number(process.env.AI_TEMPERATURE || 0.7),
  };
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` }, body: JSON.stringify(body)
  });
  const j = await r.json();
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
    const key = process.env.GEMINI_API_KEY;
    if (!key || !prompt || !imageBuffer?.length) return null;
    // Inline base64 ki had: bohat bari image vision ko nahi bhejte.
    if (imageBuffer.length > 6 * 1024 * 1024) return null;
    const model = process.env.AI_MODEL_GEMINI || 'gemini-1.5-flash';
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

module.exports = { askAI, askGeminiVision };
