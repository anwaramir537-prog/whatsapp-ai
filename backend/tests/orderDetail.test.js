// Dashboard order detail (2026-12-17) — run: node --test backend/tests/orderDetail.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { canAccessUserOrders, isValidOrderId } = require('../utils/orderDetail');

// --- Ownership: only the order's owner may read the detail ---
test('ownership: same user id passes', () => {
  assert.equal(canAccessUserOrders('user-123', 'user-123'), true);
});

test('ownership: another user is forbidden', () => {
  assert.equal(canAccessUserOrders('user-123', 'user-999'), false);
});

test('ownership: missing/empty ids never pass', () => {
  assert.equal(canAccessUserOrders(undefined, 'user-123'), false);
  assert.equal(canAccessUserOrders('user-123', undefined), false);
  assert.equal(canAccessUserOrders(null, null), false);
  assert.equal(canAccessUserOrders('', ''), false);
});

// --- Order id shape: malformed ids 404 before hitting mongoose ---
test('order id: 24-char hex ObjectId passes', () => {
  assert.equal(isValidOrderId('507f1f77bcf86cd799439011'), true);
  assert.equal(isValidOrderId('507F1F77BCF86CD799439011'), true);
});

test('order id: malformed ids rejected', () => {
  assert.equal(isValidOrderId(''), false);
  assert.equal(isValidOrderId('abc'), false);
  assert.equal(isValidOrderId('507f1f77bcf86cd79943901'), false); // 23 chars
  assert.equal(isValidOrderId('507f1f77bcf86cd7994390111'), false); // 25 chars
  assert.equal(isValidOrderId('zzzz1f77bcf86cd799439011'), false); // non-hex
  assert.equal(isValidOrderId(undefined), false);
  assert.equal(isValidOrderId(null), false);
  assert.equal(isValidOrderId(123), false);
});
