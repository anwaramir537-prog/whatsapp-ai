// Run: node backend/tests/welcomeVoice.test.js
const assert = require('assert');

// Stub the Chat model before loading the service.
const chatPath = require.resolve('../models/Chat');
let claimResult = null;
let lastQuery = null;
require.cache[chatPath] = {
  exports: {
    findOneAndUpdate: async (query) => { lastQuery = query; return claimResult; },
  },
};
const { maybeSendWelcomeVoice, welcomeVoiceAudio } = require('../services/welcomeVoice');

function fakeSock(shouldFail) {
  const sent = [];
  return {
    sent,
    sendMessage: async (to, msg) => {
      if (shouldFail) throw new Error('socket down');
      sent.push({ to, msg });
    },
  };
}

(async () => {
  // Asset decodes to a real ogg/opus buffer.
  const audio = welcomeVoiceAudio();
  assert(audio.length > 200000 && audio.slice(0, 4).toString() === 'OggS', 'ogg asset');

  // New contact on owner account: sends once as PTT.
  claimResult = { _id: 'chat1' };
  let sock = fakeSock(false);
  assert.strictEqual(await maybeSendWelcomeVoice({ sock, userId: 'u1', contactId: 'c1', isOwnerAccount: true }), true);
  assert.strictEqual(sock.sent.length, 1);
  assert.strictEqual(sock.sent[0].msg.ptt, true);
  assert.strictEqual(sock.sent[0].msg.mimetype, 'audio/ogg; codecs=opus');
  // Claim query enforces once-only + genuinely-new-contact window.
  assert.strictEqual(lastQuery.welcomeVoiceSentAt, null);
  assert(lastQuery.createdAt.$gte instanceof Date, 'new-contact window');

  // Already claimed / existing contact: no send.
  claimResult = null;
  sock = fakeSock(false);
  assert.strictEqual(await maybeSendWelcomeVoice({ sock, userId: 'u1', contactId: 'c1', isOwnerAccount: true }), false);
  assert.strictEqual(sock.sent.length, 0);

  // Non-owner (other seller) account: never sends Nasir's voice.
  claimResult = { _id: 'chat2' };
  sock = fakeSock(false);
  assert.strictEqual(await maybeSendWelcomeVoice({ sock, userId: 'u2', contactId: 'c2', isOwnerAccount: false }), false);
  assert.strictEqual(sock.sent.length, 0);

  // Env kill-switch.
  process.env.WELCOME_VOICE_ENABLED = 'false';
  sock = fakeSock(false);
  assert.strictEqual(await maybeSendWelcomeVoice({ sock, userId: 'u1', contactId: 'c3', isOwnerAccount: true }), false);
  assert.strictEqual(sock.sent.length, 0);
  delete process.env.WELCOME_VOICE_ENABLED;

  // Send failure is swallowed (text replies unaffected).
  claimResult = { _id: 'chat3' };
  sock = fakeSock(true);
  assert.strictEqual(await maybeSendWelcomeVoice({ sock, userId: 'u1', contactId: 'c4', isOwnerAccount: true }), false);

  console.log('welcomeVoice tests: ALL PASS');
})().catch((e) => { console.error(e); process.exit(1); });
