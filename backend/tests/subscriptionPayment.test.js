const test = require('node:test');
const assert = require('node:assert/strict');
const { EXPECTED_AMOUNT, amountWarning, duplicateWarning, joinWarnings, activationExpiry } = require('../utils/subscriptionPayment');

const DAY = 24 * 60 * 60 * 1000;

test('subscription: expected amount Rs.999', () => {
  assert.equal(EXPECTED_AMOUNT, 999);
});

test('subscription: sahi amount par warning nahi', () => {
  assert.equal(amountWarning(999), '');
  assert.equal(amountWarning('999'), '');
});

test('subscription: ghalat amount par warning', () => {
  assert.match(amountWarning(100), /Rs\.100/);
  assert.match(amountWarning(1500), /Rs\.1500/);
});

test('subscription: amount na likha ho to warning', () => {
  assert.match(amountWarning(null), /nahi likha/);
  assert.match(amountWarning(''), /nahi likha/);
  assert.match(amountWarning(undefined), /nahi likha/);
});

test('subscription: duplicate screenshot warning', () => {
  assert.match(duplicateWarning(true), /duplicate/);
  assert.equal(duplicateWarning(false), '');
  assert.equal(joinWarnings('', ''), '');
  assert.match(joinWarnings(amountWarning(100), duplicateWarning(true)), /duplicate/);
});

test('subscription: expired seller confirm par ab se +30 din', () => {
  const now = new Date('2026-12-18T10:00:00Z').getTime();
  const expired = new Date(now - 5 * DAY);
  assert.equal(activationExpiry(expired, now).getTime(), now + 30 * DAY);
  assert.equal(activationExpiry(null, now).getTime(), now + 30 * DAY);
});

test('subscription: active seller renew par expiry se +30 din stack', () => {
  const now = new Date('2026-12-18T10:00:00Z').getTime();
  const expiry = new Date(now + 10 * DAY);
  assert.equal(activationExpiry(expiry, now).getTime(), now + 40 * DAY);
});
