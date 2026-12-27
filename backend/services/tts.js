const { spawn } = require('child_process');
// Dynamic lookup so tests can stub global.fetch; node-fetch is only a
// fallback for runtimes without a global fetch.
const fetch = (...args) => (global.fetch || require('node-fetch'))(...args);
const { buildSpokenMessages, isUsableSpoken, sanitizeForSpeech } = require('../utils/spokenVersion');
const { romanUrduToUrduScript } = require('../utils/romanUrduToUrduScript');

// Voice-note TTS for WhatsApp replies.
// Provider order: ElevenLabs (Nasir's cloned voice) first; on any failure
// (e.g. credits exhausted) Voxora — Nasir's own Urdu voice engine — when
// VOXORA_API_KEY is set; then OpenAI when OPENAI_API_KEY is set.
// TTS_PROVIDER can force one ("elevenlabs", "voxora" or "openai").
// Throws when no provider is configured — the caller treats voice notes
// as best-effort.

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
  // Already pure Urdu script: keep. Mixed Urdu+Latin still needs the
  // Latin words converted (Voxora misreads Roman Urdu — Nasir 2026-12-20).
  if (/[\u0600-\u06FF]/.test(text) && !/[A-Za-z]/.test(text)) return text;
  const key = process.env.GROQ_API_KEY;
  // No AI converter available: deterministic local Roman Urdu -> Urdu
  // script conversion, so voice text is never left in Roman Urdu.
  if (!key) return romanUrduToUrduScript(text);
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
    if (!r.ok) return romanUrduToUrduScript(text);
    const out = (j?.choices?.[0]?.message?.content || '').trim();
    return out ? romanUrduToUrduScript(out) : romanUrduToUrduScript(text);
  } catch {
    return romanUrduToUrduScript(text);
  }
}

// Spoken paraphrase (Nasir, 2026-12-17): the voice speaks in its own
// words instead of reading the text reply verbatim, which made mistakes
// on prices, numbers, English words and links. Groq rewrites the reply
// into a short spoken Urdu version (amounts as Urdu words, no links read
// aloud); a code guard rejects any version whose amounts differ from the
// original. Any failure returns null and the caller uses the old verbatim
// toUrduScript path — voice never breaks the reply flow.
// Kill switch: VOICE_SPOKEN_PARAPHRASE=false.
async function toSpokenVersion(text) {
  if (String(process.env.VOICE_SPOKEN_PARAPHRASE || '').toLowerCase() === 'false') return null;
  const key = process.env.GROQ_API_KEY;
  if (!key || !text) return null;
  try {
    const model = process.env.AI_MODEL_GROQ || 'openai/gpt-oss-120b';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let r;
    try {
      r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: 0.3,
          messages: buildSpokenMessages(text),
        }),
      });
    } finally {
      clearTimeout(timer);
    }
    const j = await r.json();
    if (!r.ok) return null;
    const out = (j?.choices?.[0]?.message?.content || '').trim();
    return isUsableSpoken(text, out) ? out : null;
  } catch {
    return null;
  }
}

// Nasir listening test 2026-12-17: voice too slow + wrong Urdu words.
// Root cause: default model was eleven_multilingual_v2, whose 29-language
// list does NOT include Urdu (ElevenLabs docs, checked 2026-12-17).
// Eleven v3 and v4 both list Urdu (ur); v4 has no speed setting, and
// Nasir complained the voice is slow, so default is eleven_v3 (Urdu +
// speed + cloned voices). Env ELEVENLABS_TTS_MODEL still overrides.
const ELEVENLABS_DEFAULT_MODEL = 'eleven_v3';
const ELEVENLABS_FALLBACK_MODEL = 'eleven_multilingual_v2';

function isUrduCapableModel(model) {
  return /^eleven_v[34](_|$)/.test(String(model || ''));
}

function resolveElevenLabsModel(env = process.env) {
  const envModel = String(env.ELEVENLABS_TTS_MODEL || '').trim();
  if (!envModel) return ELEVENLABS_DEFAULT_MODEL;
  // Deep check 2026-12-18 (Nasir: clone sounds human on ElevenLabs site,
  // bot-like/wrong words on WhatsApp): Render had ELEVENLABS_TTS_MODEL=
  // eleven_turbo_v2_5 from an earlier setup. Turbo/Flash models do not
  // support Urdu, so the env override silently defeated the eleven_v3
  // default and Urdu text was read with wrong phonetics. Only honour an
  // env model that can actually speak Urdu (v3/v4); ignore the rest.
  if (isUrduCapableModel(envModel)) return envModel;
  console.warn('Ignoring ELEVENLABS_TTS_MODEL (no Urdu support):', envModel, '-> using', ELEVENLABS_DEFAULT_MODEL);
  return ELEVENLABS_DEFAULT_MODEL;
}

// Voice settings per model family (ElevenLabs docs 2026-12-17):
// - v3: stability 0.5 Natural + similarity_boost 0.75 + style 0 (docs
//   starting point, matches website defaults) + speed. Speaker boost is
//   not available on v3.
// - v4: stability + similarity_boost only; no speed/style.
// - multilingual v2 (fallback): full settings incl. speed.
// Speed default 1.0 natural (2026-12-18: 1.12 sounded bot-like/fast;
// ElevenLabs website default is 1.0). Env ELEVENLABS_TTS_SPEED, clamp 0.9-1.2.
function buildVoiceSettings(env = process.env, model = resolveElevenLabsModel(env)) {
  let speed = parseFloat(env.ELEVENLABS_TTS_SPEED);
  if (!Number.isFinite(speed)) speed = 1.0;
  speed = Math.min(1.2, Math.max(0.9, speed));
  if (/^eleven_v3(_|$)/.test(model)) return { stability: 0.5, similarity_boost: 0.75, style: 0, speed };
  if (/^eleven_v4(_|$)/.test(model)) return { stability: 0.5, similarity_boost: 0.8 };
  return { stability: 0.42, similarity_boost: 0.8, style: 0.35, use_speaker_boost: true, speed };
}

// Request body builder (pure, tested). language_code 'ur' only for the
// v3/v4 family — multilingual v2 does not support language_code.
function buildElevenLabsRequest(text, env = process.env, model = resolveElevenLabsModel(env)) {
  const body = { text, model_id: model, voice_settings: buildVoiceSettings(env, model) };
  if (isUrduCapableModel(model)) body.language_code = 'ur';
  return body;
}

// Model attempt order: chosen model first, then multilingual v2 once as
// fallback (plan/model access failure must never break the voice note).
function elevenLabsModelAttempts(env = process.env) {
  const primary = resolveElevenLabsModel(env);
  // multilingual v2 Urdu support nahi karta — Urdu script us par
  // Hindi lehjay mein parhi jati hai (2026-12-28 garbled voice).
  // Fallback sirf Urdu-capable model hi hoga; warna Voxora/OpenAI.
  return [primary];
}

// WhatsApp voice notes are opus; 64kbps sounded thin/bot-like vs the
// ElevenLabs website preview (mp3 128kbps). Ask for opus 128kbps first,
// fall back to 64kbps if the plan rejects the higher format.
const ELEVENLABS_OUTPUT_FORMATS = ['opus_48000_128', 'opus_48000_64'];

async function synthesizeWithElevenLabsModel(text, model, outputFormat = ELEVENLABS_OUTPUT_FORMATS[0]) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) throw new Error('ELEVENLABS_API_KEY missing');
  const voiceId = process.env.ELEVENLABS_VOICE_ID || ELEVENLABS_DEFAULT_VOICE;
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=${outputFormat}`;
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'xi-api-key': apiKey,
    },
    body: JSON.stringify(buildElevenLabsRequest(text, process.env, model)),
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

async function synthesizeWithElevenLabs(text) {
  const attempts = elevenLabsModelAttempts();
  let lastErr;
  for (const model of attempts) {
    for (const format of ELEVENLABS_OUTPUT_FORMATS) {
      try {
        const audio = await synthesizeWithElevenLabsModel(text, model, format);
        console.log('ElevenLabs TTS model used:', model, format);
        return audio;
      } catch (e) {
        lastErr = e;
        console.warn('ElevenLabs TTS failed:', model, format, e?.message || e);
      }
    }
  }
  throw lastErr;
}

// Voxora AI — Nasir's own voice engine (github.com/anwaramir537-prog/
// VOXORA-AI, self-hosted Piper Urdu; Nasir passed its Urdu sample
// 2026-12-20: "Insan jainsi ha yar", price/order-number line "Pass ha").
// API: POST {VOXORA_API_BASE}/audio/speech, Bearer VOXORA_API_KEY,
// body {text, voice_id, language, output_format:"wav", speed}.
// Response is a WAV binary; WhatsApp voice notes need ogg/opus, so the
// WAV is converted with ffmpeg (FFMPEG_PATH env, else "ffmpeg" on PATH).
const VOXORA_DEFAULT_BASE = 'https://voxora-ai-eight.vercel.app/v1';
const VOXORA_DEFAULT_VOICE = 'ur_PK-fasih-medium'; // male Urdu voice; VOXORA_VOICE_ID overrides

function resolveVoxoraLanguage() {
  // Always Pakistani Urdu: prepareVoxoraText converts Roman Urdu to
  // Urdu script first. Nasir live test 2026-12-20: Voxora does not
  // pronounce Roman Urdu (roman-ur) correctly, Urdu script passed.
  return 'ur';
}

const URDU_DIGIT_WORDS = ['صفر', 'ایک', 'دو', 'تین', 'چار', 'پانچ', 'چھ', 'سات', 'آٹھ', 'نو'];

// Final Voxora text preparation, applied no matter which upstream path
// produced the reply: order numbers digit-by-digit in Urdu words,
// prices/amounts as Urdu words (sanitizeForSpeech), Roman Urdu converted
// to Urdu script. Result contains no Latin letters.
function prepareVoxoraText(text) {
  let t = String(text || '');
  const digitsToWords = (digits) => digits.split('').map((d) => URDU_DIGIT_WORDS[Number(d)]).join(' ');
  t = t.replace(/\bWA-(\d+)\b/gi, (m, d) => `آرڈر نمبر ${digitsToWords(d)}`);
  t = t.replace(/\border\s*(?:number|no\.?|#)\s*:?\s*(\d+)\b/gi,
    (m, d) => `آرڈر نمبر ${digitsToWords(d)}`);
  t = sanitizeForSpeech(t);
  t = romanUrduToUrduScript(t);
  return t;
}

function buildVoxoraRequest(text, env = process.env) {
  let speed = parseFloat(env.VOXORA_TTS_SPEED);
  if (!Number.isFinite(speed)) speed = 1.0;
  speed = Math.min(1.2, Math.max(0.7, speed)); // Voxora accepts 0.7-1.2
  return {
    text: prepareVoxoraText(text),
    voice_id: String(env.VOXORA_VOICE_ID || '').trim() || VOXORA_DEFAULT_VOICE,
    language: resolveVoxoraLanguage(text),
    output_format: 'wav',
    speed,
  };
}

function isWavBuffer(buf) {
  return Buffer.isBuffer(buf) && buf.length > 44 &&
    buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
}

// WAV -> ogg/opus via ffmpeg stdin/stdout pipes (no temp files).
// 48kHz mono 64kbps matches a WhatsApp voice note.
function convertWavToOpus(wavBuffer, env = process.env) {
  const ffmpegPath = String(env.FFMPEG_PATH || '').trim() || 'ffmpeg';
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'wav', '-i', 'pipe:0',
      '-vn', '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '1',
      '-f', 'ogg', 'pipe:1',
    ]);
    const chunks = [];
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('ffmpeg wav->opus conversion timed out'));
    }, 30000);
    proc.stdout.on('data', (d) => chunks.push(d));
    proc.stderr.on('data', (d) => { stderr += d; });
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`ffmpeg not available for Voxora wav->opus conversion: ${e.message}`));
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks);
      if (code !== 0 || out.length === 0) {
        reject(new Error(`ffmpeg wav->opus conversion failed (exit ${code}): ${stderr.trim().slice(0, 300)}`));
        return;
      }
      resolve(out);
    });
    proc.stdin.on('error', () => {}); // EPIPE surfaces via close/error
    proc.stdin.end(wavBuffer);
  });
}

async function synthesizeWithVoxora(text) {
  const apiKey = process.env.VOXORA_API_KEY;
  if (!apiKey) throw new Error('VOXORA_API_KEY missing');
  const base = (String(process.env.VOXORA_API_BASE || '').trim() || VOXORA_DEFAULT_BASE).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  let r;
  try {
    r = await fetch(`${base}/audio/speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify(buildVoxoraRequest(text)),
    });
  } finally {
    clearTimeout(timer);
  }
  if (!r.ok) {
    let err;
    try { err = await r.json(); } catch {}
    throw new Error(err?.error?.message || r.statusText || 'voxora tts request failed');
  }
  const wav = Buffer.from(await r.arrayBuffer());
  if (!isWavBuffer(wav)) throw new Error('voxora tts response was not a WAV file');
  const opus = await convertWavToOpus(wav);
  console.log('Voxora TTS used (wav->opus,', wav.length, '->', opus.length, 'bytes)');
  return opus;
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

async function synthesizeTTSAudio(text, opts = {}) {
  const trimmed = trimForSpeech(text);
  // Strip phone numbers / links / order numbers deterministically BEFORE
  // both the paraphrase and the verbatim fallback, so the voice can never
  // read 03115276781 aloud wrong (Nasir, 2026-12-17).
  const sanitized = sanitizeForSpeech(trimmed);
  // Paraphrase/verbatim jo bhi aye, aakhri dafa phir sanitize: price
  // digits mein wapas aa jaye to bhi alfaaz mein badal jaye (4500 wala
  // ghalat-parhna bug, 2026-12-18).
  let spoken = (await toSpokenVersion(sanitized)) || (await toUrduScript(sanitized));
  // Aakhri guard (2026-12-28): Devanagari/Hindi ya Urdu script ke
  // baghair voice kabhi nahi jayegi. Local conversion se theek karo,
  // phir bhi na ho to voice rok do (text jawab ja chuka hota hai),
  // garbled voice se behtar hai voice na jaye. Log lazmi.
  if (spoken && (/[\u0900-\u097F]/.test(spoken) || !/[\u0600-\u06FF]/.test(spoken))) {
    console.warn('TTS script guard: non-Urdu spoken text rejected, local conversion try');
    spoken = romanUrduToUrduScript(sanitized);
  }
  const input = spoken ? sanitizeForSpeech(spoken) : spoken;
  if (!input || /[\u0900-\u097F]/.test(input) || !/[\u0600-\u06FF]/.test(input)) {
    console.warn('TTS script guard: voice skipped, Urdu script conversion failed');
    throw new Error('urdu script conversion failed — voice skipped');
  }
  const provider = (process.env.TTS_PROVIDER || '').toLowerCase();
  if (provider === 'openai') return synthesizeWithOpenAI(input);
  if (provider === 'voxora') return synthesizeWithVoxora(input);
  if (provider === 'elevenlabs' || process.env.ELEVENLABS_API_KEY) {
    try {
      return await synthesizeWithElevenLabs(input);
    } catch (e) {
      // ElevenLabs credits exhausted (2026-12-19) must not silence the
      // voice note: fall back to Nasir's own Voxora engine, then OpenAI.
      console.warn('ElevenLabs TTS exhausted/failed, trying fallback:', e?.message || e);
      if (process.env.VOXORA_API_KEY) {
        try {
          return await synthesizeWithVoxora(input);
        } catch (voxErr) {
          console.warn('Voxora TTS fallback failed:', voxErr?.message || voxErr);
          if (!process.env.OPENAI_API_KEY) throw voxErr;
        }
      }
      if (process.env.OPENAI_API_KEY) return synthesizeWithOpenAI(input);
      throw e;
    }
  }
  if (process.env.VOXORA_API_KEY) {
    try {
      return await synthesizeWithVoxora(input);
    } catch (e) {
      if (process.env.OPENAI_API_KEY) return synthesizeWithOpenAI(input);
      throw e;
    }
  }
  return synthesizeWithOpenAI(input);
}

module.exports = { synthesizeTTSAudio, buildVoiceSettings, buildElevenLabsRequest, elevenLabsModelAttempts, resolveElevenLabsModel, isUrduCapableModel, ELEVENLABS_OUTPUT_FORMATS, buildVoxoraRequest, resolveVoxoraLanguage, prepareVoxoraText, isWavBuffer, convertWavToOpus, synthesizeWithVoxora, VOXORA_DEFAULT_BASE, VOXORA_DEFAULT_VOICE };
