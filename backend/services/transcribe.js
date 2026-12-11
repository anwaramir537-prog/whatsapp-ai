// Voice-note transcription (Nasir, 2026-12-11): when a customer sends a
// WhatsApp voice message, transcribe it with Groq Whisper (free tier, same
// GROQ_API_KEY) so the normal reply pipeline can answer what they said.
const fetch = global.fetch || require('node-fetch');

async function transcribeAudio(buffer, mimetype) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY missing');
  if (!buffer || !buffer.length) throw new Error('empty audio');
  const model = process.env.GROQ_WHISPER_MODEL || 'whisper-large-v3-turbo';
  const type = mimetype || 'audio/ogg';
  const ext = type.includes('mp4') || type.includes('m4a') ? 'm4a'
    : type.includes('mpeg') || type.includes('mp3') ? 'mp3'
    : type.includes('wav') ? 'wav'
    : 'ogg';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type }), `voice.${ext}`);
  form.append('model', model);
  form.append('language', process.env.GROQ_WHISPER_LANGUAGE || 'ur');
  // Lock to Urdu: without this, Whisper often mis-detects Pakistani Urdu
  // speech as Hindi and returns Devanagari, which then makes the AI reply
  // in Hindi. English words inside Urdu speech still transcribe fine.
  const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `transcription failed (${r.status})`);
  const text = String(j?.text || '').trim();
  if (!text) throw new Error('empty transcription');
  return text;
}

module.exports = { transcribeAudio };
