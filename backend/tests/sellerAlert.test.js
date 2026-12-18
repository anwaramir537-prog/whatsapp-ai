// Seller alert number logic (Nasir 2026-12-18): alert number bot wale
// number jaisa ho to self-alert skip; personal number par alert jaye;
// khaali ho to koi alert nahi (order flow phir bhi chalta hai — alert
// sirf khabar hai, order ki shart nahi).
const test = require('node:test');
const assert = require('node:assert');
const { normalizeNumber, toJid, alertDecision } = require('../utils/alertNumber');

const BOT = '923115276781'; // bot se connected number

test('normalize: 0311..., +92..., jid sab aik', () => {
  assert.strictEqual(normalizeNumber('03115276781'), BOT);
  assert.strictEqual(normalizeNumber('+92 311 5276781'), BOT);
  assert.strictEqual(normalizeNumber('923115276781@s.whatsapp.net'), BOT);
  assert.strictEqual(normalizeNumber('00923115276781'), BOT);
  assert.strictEqual(normalizeNumber(''), '');
});

test('same number (0311 format) -> self, alert skip', () => {
  assert.strictEqual(alertDecision({ alertNumber: '03115276781', ownNumber: BOT }), 'self');
});

test('same number (92 format / jid) -> self, alert skip', () => {
  assert.strictEqual(alertDecision({ alertNumber: '923115276781', ownNumber: '03115276781' }), 'self');
  assert.strictEqual(alertDecision({ alertNumber: '+92 311-5276781', ownNumber: BOT + '@s.whatsapp.net' }), 'self');
});

test('personal number -> send, sahi jid', () => {
  assert.strictEqual(alertDecision({ alertNumber: '03001234567', ownNumber: BOT }), 'send');
  assert.strictEqual(toJid('03001234567'), '923001234567@s.whatsapp.net');
});

test('khaali alert number -> empty, koi alert nahi', () => {
  assert.strictEqual(alertDecision({ alertNumber: '', ownNumber: BOT }), 'empty');
  assert.strictEqual(alertDecision({ alertNumber: undefined, ownNumber: BOT }), 'empty');
  assert.strictEqual(toJid(''), null);
});

test('connected number maloom na ho to personal alert phir bhi jaye', () => {
  assert.strictEqual(alertDecision({ alertNumber: '03001234567', ownNumber: '' }), 'send');
});
