const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('child_process');
const {
  synthesizeTTSAudio,
  buildVoxoraRequest,
  resolveVoxoraLanguage,
  prepareVoxoraText,
  isWavBuffer,
  convertWavToOpus,
  VOXORA_DEFAULT_VOICE,
} = require('../services/tts');

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

// A real 0.5s 440Hz WAV made by ffmpeg, so conversion is tested for real.
function makeWav() {
  const r = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5',
    '-ar', '22050', '-ac', '1', '-f', 'wav', 'pipe:1',
  ], { maxBuffer: 10 * 1024 * 1024 });
  assert.strictEqual(r.status, 0, 'ffmpeg wav fixture failed');
  return r.stdout;
}

test('resolveVoxoraLanguage: always Pakistani Urdu (ur), never roman-ur', () => {
  assert.strictEqual(resolveVoxoraLanguage('کالا سوٹ چار ہزار پانچ سو روپے کا ہے'), 'ur');
  assert.strictEqual(resolveVoxoraLanguage('kala suit chaar hazaar paanch so rupay ka hai'), 'ur');
});

test('prepareVoxoraText: Roman Urdu reply becomes Urdu script, no Latin left', () => {
  const out = prepareVoxoraText(
    'Assalam o Alaikum, kala suit chaar hazaar paanch so rupay ka hai. ' +
    'Aap ka order confirm ho gaya hai, order number aik do teen hai. Shukriya.'
  );
  assert.strictEqual(
    out,
    'السلام علیکم، کالا سوٹ چار ہزار پانچ سو روپے کا ہے۔ ' +
    'آپ کا آرڈر کنفرم ہو گیا ہے، آرڈر نمبر ایک دو تین ہے۔ شکریہ۔'
  );
  assert.ok(!/[A-Za-z]/.test(out), 'Latin letters remain: ' + out);
});

test('prepareVoxoraText: price digits and order number become Urdu words', () => {
  const out = prepareVoxoraText('Kala suit Rs. 4500 ka hai. Order number: WA-123456. Shukriya!');
  assert.ok(out.includes('چار ہزار پانچ سو روپے'), out);
  assert.ok(out.includes('آرڈر نمبر ایک دو تین چار پانچ چھ'), out);
  assert.ok(!/[A-Za-z0-9]/.test(out), 'Latin/digits remain: ' + out);
});

test('buildVoxoraRequest: Roman Urdu input sent as Urdu script + language ur', () => {
  const body = buildVoxoraRequest('Ji bilkul, ye product available hai. Delivery do se teen din mein ho jayegi.', {});
  assert.strictEqual(body.language, 'ur');
  assert.ok(!/[A-Za-z]/.test(body.text), body.text);
  assert.ok(body.text.includes('دستیاب'), body.text);
});

test('buildVoxoraRequest: default voice, wav, speed clamped to Voxora range', () => {
  const body = buildVoxoraRequest('السلام علیکم', {});
  assert.strictEqual(body.voice_id, VOXORA_DEFAULT_VOICE);
  assert.strictEqual(body.language, 'ur');
  assert.strictEqual(body.output_format, 'wav');
  assert.strictEqual(body.speed, 1.0);
  assert.strictEqual(buildVoxoraRequest('test', { VOXORA_TTS_SPEED: '5' }).speed, 1.2);
  assert.strictEqual(buildVoxoraRequest('test', { VOXORA_TTS_SPEED: '0.1' }).speed, 0.7);
  assert.strictEqual(
    buildVoxoraRequest('test', { VOXORA_VOICE_ID: 'clone:abc' }).voice_id,
    'clone:abc'
  );
});

test('isWavBuffer: RIFF/WAVE only', () => {
  assert.strictEqual(isWavBuffer(Buffer.from('not audio at all, definitely not wav......')), false);
  assert.strictEqual(isWavBuffer(null), false);
  if (hasFfmpeg) assert.strictEqual(isWavBuffer(makeWav()), true);
});

test('convertWavToOpus: real wav becomes ogg/opus', { skip: !hasFfmpeg && 'ffmpeg not on PATH' }, async () => {
  const opus = await convertWavToOpus(makeWav(), {});
  assert.strictEqual(opus.toString('ascii', 0, 4), 'OggS');
  assert.ok(opus.length > 100);
});

test('convertWavToOpus: missing ffmpeg binary is a clear error', async () => {
  await assert.rejects(
    () => convertWavToOpus(Buffer.from('RIFF....WAVE'), { FFMPEG_PATH: '/nonexistent/ffmpeg-xyz' }),
    /ffmpeg not available/
  );
});

// Provider-order integration with a stubbed fetch. Env is saved/restored
// so other test files in the same process are not polluted.
async function withEnv(env, fn) {
  const keys = ['ELEVENLABS_API_KEY', 'VOXORA_API_KEY', 'OPENAI_API_KEY', 'GROQ_API_KEY', 'TTS_PROVIDER', 'VOXORA_API_BASE'];
  const saved = {};
  for (const k of keys) { saved[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, env);
  const savedFetch = global.fetch;
  try {
    return await fn();
  } finally {
    global.fetch = savedFetch;
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

test('ElevenLabs failure (credits) falls back to Voxora', { skip: !hasFfmpeg && 'ffmpeg not on PATH' }, async () => {
  const wav = makeWav();
  const calls = [];
  await withEnv({ ELEVENLABS_API_KEY: 'test-eleven', VOXORA_API_KEY: 'test-voxora' }, async () => {
    global.fetch = async (url, opts) => {
      calls.push({ url: String(url), opts });
      if (String(url).includes('api.elevenlabs.io')) {
        return { ok: false, status: 401, statusText: 'Unauthorized', json: async () => ({ detail: { message: 'quota exceeded' } }) };
      }
      if (String(url).includes('voxora-ai-eight.vercel.app/v1/audio/speech')) {
        return { ok: true, arrayBuffer: async () => wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) };
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const audio = await synthesizeTTSAudio('kala suit chaar hazaar paanch so rupay ka hai');
    assert.strictEqual(audio.toString('ascii', 0, 4), 'OggS');
  });
  const voxoraCall = calls.find((c) => c.url.includes('voxora'));
  assert.ok(voxoraCall, 'Voxora was not called after ElevenLabs failure');
  assert.strictEqual(voxoraCall.opts.headers.Authorization, 'Bearer test-voxora');
  const body = JSON.parse(voxoraCall.opts.body);
  assert.strictEqual(body.output_format, 'wav');
  assert.strictEqual(body.voice_id, VOXORA_DEFAULT_VOICE);
  assert.strictEqual(body.language, 'ur');
  assert.ok(!/[A-Za-z]/.test(body.text), 'Roman Urdu reached Voxora: ' + body.text);
  assert.ok(body.text.includes('کالا سوٹ'), body.text);
});

test('Voxora-only (no ElevenLabs key) speaks directly', { skip: !hasFfmpeg && 'ffmpeg not on PATH' }, async () => {
  const wav = makeWav();
  await withEnv({ VOXORA_API_KEY: 'test-voxora' }, async () => {
    global.fetch = async (url) => {
      assert.ok(String(url).includes('/audio/speech'), `unexpected fetch ${url}`);
      return { ok: true, arrayBuffer: async () => wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) };
    };
    const audio = await synthesizeTTSAudio('السلام علیکم، آپ کا آرڈر کنفرم ہو گیا ہے');
    assert.strictEqual(audio.toString('ascii', 0, 4), 'OggS');
  });
});

test('Voxora error surfaces when it is the only provider', async () => {
  await withEnv({ VOXORA_API_KEY: 'bad-key' }, async () => {
    global.fetch = async () => ({
      ok: false, status: 401, statusText: 'Unauthorized',
      json: async () => ({ error: { code: 'unauthorized', message: 'invalid api key' } }),
    });
    await assert.rejects(() => synthesizeTTSAudio('kala suit'), /invalid api key/);
  });
});
