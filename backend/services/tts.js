const fetch = global.fetch || require('node-fetch');

// Voice-note TTS for WhatsApp replies.
// Provider chain (first success wins, every failure is logged and the next
// provider is tried — a voice note must never silently die just because one
// provider is out of credits):
//   1. ElevenLabs (natural human voice) when ELEVENLABS_API_KEY is set
//   2. Microsoft Edge neural voice (free, no key) — ur-PK-UzmaNeural,
//      a Pakistani Urdu female voice; override with EDGE_TTS_VOICE
//   3. OpenAI when OPENAI_API_KEY is set
// TTS_PROVIDER ("elevenlabs" | "edge" | "openai") moves that provider to the
// front of the chain; the rest still act as fallback. Throws only when every
// provider fails — the caller treats voice notes as best-effort, so text
// replies are never affected.

const { webmOpusToOgg } = require('./webmOpusToOgg');

const ELEVENLABS_DEFAULT_VOICE = '21m00Tcm4TlvDq8ikWAM'; // premade voice "Rachel" — override with ELEVENLABS_VOICE_ID
const MAX_TTS_CHARS = 1000;

function trimForSpeech(text) {
  // Emojis and markdown read aloud sound robotic/broken — remove them.
  const t = String(text || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/[*_#>`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length <= MAX_TTS_CHARS) return t;
  const cut = t.slice(0, MAX_TTS_CHARS);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 200 ? cut.slice(0, lastSpace) : cut).trim();
}

// Roman Urdu read by an English TTS voice comes out with wrong words and a
// foreign accent. Convert the reply to Urdu script first (via Groq) so the
// TTS pronounces it with Urdu phonetics. Best-effort: any failure, or text
// that is already Urdu script, falls back to the original text.
async function toUrduScript(text) {
  if (/[\u0600-\u06FF]/.test(text)) return text;
  const key = process.env.GROQ_API_KEY;
  if (!key) return text;
  try {
    const model = process.env.AI_MODEL_GROQ || 'openai/gpt-oss-120b';
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content:
              'You convert Roman Urdu (Urdu written in English letters) into Urdu script for text-to-speech. ' +
              'Output ONLY the converted text, nothing else. Keep English words, brand names, numbers, prices and URLs exactly as they are. ' +
              'Do not translate or change the meaning. If the text is plain English with no Roman Urdu, return it unchanged.',
          },
          { role: 'user', content: text },
        ],
      }),
    });
    const j = await r.json();
    if (!r.ok) return text;
    const out = (j?.choices?.[0]?.message?.content || '').trim();
    return out || text;
  } catch {
    return text;
  }
}

async function synthesizeWithElevenLabs(text) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY missing');
  const voiceId = process.env.ELEVENLABS_VOICE_ID || ELEVENLABS_DEFAULT_VOICE;
  const model = process.env.ELEVENLABS_TTS_MODEL || 'eleven_multilingual_v2';
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=opus_48000_64`;
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'xi-api-key': apiKey,
    },
    body: JSON.stringify({
      text,
      model_id: model,
      voice_settings: { stability: 0.42, similarity_boost: 0.8, style: 0.35, use_speaker_boost: true },
    }),
  });
  if (!r.ok) {
    let err;
    try { err = await r.json(); } catch {}
    const detail = err && err.detail;
    const msg = (detail && (detail.message || detail)) || r.statusText || 'elevenlabs tts request failed';
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  const arrayBuf = await r.arrayBuffer();
  return Buffer.from(arrayBuf);
}

async function synthesizeWithOpenAI(text) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY missing');
  const model = process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts';
  const voice = process.env.OPENAI_TTS_VOICE || 'alloy';
  const url = 'https://api.openai.com/v1/audio/speech';
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, voice, input: text, format: 'opus' }),
  });
  if (!r.ok) {
    let err;
    try { err = await r.json(); } catch {}
    throw new Error(err?.error?.message || r.statusText || 'tts request failed');
  }
  const arrayBuf = await r.arrayBuffer();
  return Buffer.from(arrayBuf);
}

// Free fallback: Microsoft Edge "read aloud" neural voices need no API key.
// Output is Opus in a WebM container, which we remux to Ogg/Opus in pure JS
// (see webmOpusToOgg.js) so WhatsApp plays it as a proper voice note (PTT).
async function synthesizeWithEdge(text) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
  const voice = process.env.EDGE_TTS_VOICE || 'ur-PK-UzmaNeural';
  const options = {};
  // Some hosts route egress through an HTTP proxy; the WebSocket client does
  // not pick that up by itself. On Render no proxy is set and this is skipped.
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (proxy) {
    try {
      const { HttpsProxyAgent } = require('https-proxy-agent');
      options.agent = new HttpsProxyAgent(proxy);
    } catch {}
  }
  const tts = new MsEdgeTTS(options);
  await tts.setMetadata(voice, OUTPUT_FORMAT.WEBM_24KHZ_16BIT_MONO_OPUS);
  const { audioStream } = tts.toStream(text);
  const webm = await new Promise((resolve, reject) => {
    const chunks = [];
    const timer = setTimeout(() => reject(new Error('edge tts timed out')), 30000);
    audioStream.on('data', (c) => chunks.push(c));
    audioStream.on('end', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    audioStream.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
  if (!webm.length) throw new Error('edge tts returned no audio');
  const ogg = webmOpusToOgg(webm);
  if (ogg.slice(0, 4).toString('ascii') !== 'OggS') throw new Error('edge tts remux failed');
  return ogg;
}

// Ordered provider list for the given env. Exported for tests.
function buildProviderOrder(env = process.env) {
  const all = [
    { name: 'elevenlabs', available: Boolean(env.ELEVENLABS_API_KEY), run: synthesizeWithElevenLabs },
    { name: 'edge', available: true, run: synthesizeWithEdge },
    { name: 'openai', available: Boolean(env.OPENAI_API_KEY), run: synthesizeWithOpenAI },
  ];
  const forced = String(env.TTS_PROVIDER || '').toLowerCase();
  const ordered = all.filter((p) => p.available);
  const idx = ordered.findIndex((p) => p.name === forced);
  if (idx > 0) ordered.unshift(ordered.splice(idx, 1)[0]);
  return ordered;
}

async function synthesizeTTSAudio(text, opts = {}) {
  const input = await toUrduScript(trimForSpeech(text));
  if (!input) throw new Error('nothing to speak');
  const providers = opts.providers || buildProviderOrder();
  const failures = [];
  for (const provider of providers) {
    try {
      const audio = await provider.run(input);
      console.log(`🔊 TTS provider: ${provider.name}`);
      return audio;
    } catch (e) {
      failures.push(`${provider.name}: ${e?.message || e}`);
      console.warn(`TTS provider ${provider.name} failed: ${e?.message || e} — trying next provider`);
    }
  }
  throw new Error(`all TTS providers failed (${failures.join('; ')})`);
}

module.exports = { synthesizeTTSAudio, buildProviderOrder, trimForSpeech };
