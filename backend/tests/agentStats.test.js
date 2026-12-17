const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeAgent, startOfTodayPKT } = require('../utils/agentStats');

test('agent stats: sirf real records, cancelled shamil nahi', () => {
  const now = new Date('2026-12-17T15:00:00Z'); // 20:00 PKT
  const s = summarizeAgent({
    now,
    orders: [
      { status: 'new', createdAt: '2026-12-17T10:00:00Z' },
      { status: 'pending_contact', createdAt: '2026-12-16T10:00:00Z' },
      { status: 'cancelled', createdAt: '2026-12-17T10:00:00Z' },
    ],
    paymentPending: 2,
    escalations: [{ createdAt: '2026-12-17T01:00:00Z' }, { createdAt: '2026-12-15T01:00:00Z' }],
  });
  assert.equal(s.ordersTotal, 2);
  assert.equal(s.ordersToday, 1);
  assert.equal(s.pendingContact, 1);
  assert.equal(s.paymentPending, 2);
  assert.equal(s.escalationsTotal, 2);
  assert.equal(s.escalationsToday, 1);
  assert.equal(startOfTodayPKT(now).toISOString(), '2026-12-16T19:00:00.000Z');
});
