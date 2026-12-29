// Security fixes (2026-12-17) — run: node --test backend/tests/securityFixes.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseFAQCSV } = require('../utils/csv');
const { shouldSendScheduled } = require('../utils/plan');
const { getJwtSecret } = require('../utils/jwtSecret');

const DAY = 24 * 60 * 60 * 1000;

// --- CSV FAQ import: quoted commas must not break question/answer ---
test('csv: quoted answer with commas stays one field', () => {
  const csv = 'Question,Answer\n"Delivery kitne din mein?","2 din, cash on delivery, pehle check kar lein"\n';
  assert.deepEqual(parseFAQCSV(Buffer.from(csv)), [
    { question: 'Delivery kitne din mein?', answer: '2 din, cash on delivery, pehle check kar lein' },
  ]);
});

test('csv: plain rows, Q/A header, CRLF', () => {
  const csv = 'Q,A\r\nPrice kya hai?,Rs 999 per month\r\nTrial hai?,7 din free\r\n';
  assert.deepEqual(parseFAQCSV(csv), [
    { question: 'Price kya hai?', answer: 'Rs 999 per month' },
    { question: 'Trial hai?', answer: '7 din free' },
  ]);
});

test('csv: escaped double-quotes inside quoted field', () => {
  const csv = 'Question,Answer\n"Size?","Medium ""M"" available hai"\n';
  assert.deepEqual(parseFAQCSV(csv), [
    { question: 'Size?', answer: 'Medium "M" available hai' },
  ]);
});

test('csv: empty input returns []; two-column no-header dataset is accepted', () => {
  assert.deepEqual(parseFAQCSV(''), []);
  assert.deepEqual(parseFAQCSV('foo,bar\n1,2\n'), [
    { question: 'foo', answer: 'bar' },
    { question: '1', answer: '2' },
  ]);
});

// --- Scheduled messaging gate: expired plan must not send ---
test('plan gate: expired trial does not send scheduled messages', () => {
  const owner = { email: 'seller@example.com', plan: 'trial', planExpiresAt: new Date(Date.now() - DAY) };
  assert.equal(shouldSendScheduled(owner), false);
});

test('plan gate: active plan sends', () => {
  const owner = { email: 'seller@example.com', plan: 'standard', planExpiresAt: new Date(Date.now() + 10 * DAY) };
  assert.equal(shouldSendScheduled(owner), true);
});

test('plan gate: admin is never locked, legacy account never locked, missing owner never sends', () => {
  assert.equal(shouldSendScheduled({ email: 'a@b.com', isAdmin: true, planExpiresAt: new Date(Date.now() - DAY) }), true);
  assert.equal(shouldSendScheduled({ email: 'old@example.com' }), true);
  assert.equal(shouldSendScheduled(null), false);
});

// --- JWT secret: no fallback, fail fast ---
test('jwt secret: missing or short secret throws, long secret passes', () => {
  const saved = process.env.JWT_SECRET;
  try {
    delete process.env.JWT_SECRET;
    assert.throws(() => getJwtSecret(), /JWT_SECRET/);
    process.env.JWT_SECRET = 'short';
    assert.throws(() => getJwtSecret(), /JWT_SECRET/);
    process.env.JWT_SECRET = 'dummy-test-secret-at-least-16-chars';
    assert.equal(getJwtSecret(), 'dummy-test-secret-at-least-16-chars');
  } finally {
    if (saved === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = saved;
  }
});
