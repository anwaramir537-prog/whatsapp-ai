// Order tracking by number (2026-12-18) — run: node --test tests/orderTracking.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractOrderNumber, STATUS_URDU } = require('../utils/orderTracking');

test('order number nikala jata hai', () => {
  assert.equal(extractOrderNumber('mera order kahan hai WA-111111'), 'WA-111111');
  assert.equal(extractOrderNumber('order status wa-abc123'), 'WA-ABC123');
  assert.equal(extractOrderNumber('WA 123456 ka status'), 'WA-123456');
});

test('number na ho to null (latest order wala rasta)', () => {
  assert.equal(extractOrderNumber('mera order kahan hai'), null);
  assert.equal(extractOrderNumber(''), null);
  assert.equal(extractOrderNumber(null), null);
  assert.equal(extractOrderNumber('WA-123'), null); // adhoora number
});

test('har status ka Urdu text hai, raw code kabhi nahi', () => {
  for (const s of ['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'pending_contact']) {
    assert.ok(STATUS_URDU[s] && !STATUS_URDU[s].includes(s), s);
  }
});
