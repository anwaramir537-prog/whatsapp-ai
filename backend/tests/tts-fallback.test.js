'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { synthesizeTTSAudio, buildProviderOrder, trimForSpeech } = require('../services/tts');
const { webmOpusToOgg, opusPacketSamples } = require('../services/webmOpusToOgg');

const fake = (name, impl) => ({ name, run: impl });
const okBuf = Buffer.from('OggS-fake-audio');

test('provider order: ElevenLabs first, free Edge second, OpenAI last', () => {
  const order = buildProviderOrder({ ELEVENLABS_API_KEY: 'x', OPENAI_API_KEY: 'y' }).map((p) => p.name);
  assert.deepEqual(order, ['elevenlabs', 'edge', 'openai']);
});

test('provider order: no keys at all still has the free Edge voice', () => {
  const order = buildProviderOrder({}).map((p) => p.name);
  assert.deepEqual(order, ['edge']);
});

test('provider order: TTS_PROVIDER=edge moves Edge to the front, fallback kept', () => {
  const order = buildProviderOrder({
    ELEVENLABS_API_KEY: 'x',
    OPENAI_API_KEY: 'y',
    TTS_PROVIDER: 'edge',
  }).map((p) => p.name);
  assert.deepEqual(order, ['edge', 'elevenlabs', 'openai']);
});

test('quota failure on ElevenLabs falls back to the free provider', async () => {
  const audio = await synthesizeTTSAudio('Price Rs 999 hai', {
    providers: [
      fake('elevenlabs', async () => {
        throw new Error('This request exceeds your quota of 10000. You have 2 credits remaining');
      }),
      fake('edge', async () => okBuf),
    ],
  });
  assert.equal(audio, okBuf);
});

test('first provider success does not call the fallback', async () => {
  let fallbackCalled = false;
  const audio = await synthesizeTTSAudio('Salam', {
    providers: [
      fake('elevenlabs', async () => okBuf),
      fake('edge', async () => {
        fallbackCalled = true;
        return Buffer.from('other');
      }),
    ],
  });
  assert.equal(audio, okBuf);
  assert.equal(fallbackCalled, false);
});

test('all providers failing throws with every reason named', async () => {
  await assert.rejects(
    synthesizeTTSAudio('Salam', {
      providers: [
        fake('elevenlabs', async () => {
          throw new Error('quota khatam');
        }),
        fake('edge', async () => {
          throw new Error('network band');
        }),
      ],
    }),
    /all TTS providers failed \(elevenlabs: quota khatam; edge: network band\)/
  );
});

test('empty text throws before any provider runs', async () => {
  await assert.rejects(synthesizeTTSAudio('   ', { providers: [fake('edge', async () => okBuf)] }), /nothing to speak/);
});

test('trimForSpeech strips emojis/markdown and caps length', () => {
  assert.equal(trimForSpeech('**Price** Rs 999 😊 hai'), 'Price Rs 999 hai');
  assert.ok(trimForSpeech('a '.repeat(800)).length <= 1000);
});

test('opus packet duration from TOC byte', () => {
  // config 31 (20ms frames), code 0 (1 frame) -> 960 samples at 48kHz
  assert.equal(opusPacketSamples(Buffer.from([(31 << 3) | 0, 0, 0])), 960);
  // config 31, code 3, frame count 3 -> 2880 samples
  assert.equal(opusPacketSamples(Buffer.from([(31 << 3) | 3, 3, 0])), 2880);
});

test('webm remux rejects audio without an Opus track', () => {
  assert.throws(() => webmOpusToOgg(Buffer.from('not a webm file at all')), /invalid EBML|no Opus track/);
});
