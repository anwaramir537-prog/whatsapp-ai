const test = require('node:test');
const assert = require('node:assert');
const {
  windowStart,
  percent,
  share,
  summarizeMessageGroups,
  summarizeOrderGroups,
  shapeTopFaqQuestions,
  legacyTotals,
} = require('../utils/analytics');

test('percent: real division, null on zero denominator (never invented)', () => {
  assert.strictEqual(percent(1, 4), 25);
  assert.strictEqual(percent(1, 3), 33.3);
  assert.strictEqual(percent(0, 5), 0);
  assert.strictEqual(percent(0, 0), null);
  assert.strictEqual(percent(3, 0), null);
  assert.deepStrictEqual(share(2, 8), { numerator: 2, denominator: 8, percent: 25 });
});

test('windowStart: exactly N days before now', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  assert.strictEqual(windowStart(7, now).toISOString(), '2026-12-10T12:00:00.000Z');
  assert.strictEqual(windowStart(30, now).toISOString(), '2026-11-17T12:00:00.000Z');
});

test('summarizeMessageGroups: full real counts by role and source', () => {
  const s = summarizeMessageGroups([
    { _id: { role: 'user', source: null }, count: 10 },
    { _id: { role: 'assistant', source: 'faq' }, count: 4 },
    { _id: { role: 'assistant', source: 'ai' }, count: 3 },
    { _id: { role: 'assistant', source: 'fallback' }, count: 1 },
    { _id: { role: 'assistant', source: 'manual' }, count: 2 },
    { _id: { role: 'assistant', source: 'order' }, count: 2 },
    { _id: { role: 'assistant', source: 'media' }, count: 1 },
    { _id: { role: 'assistant', source: null }, count: 1 },
  ]);
  assert.strictEqual(s.totalMessages, 24);
  assert.strictEqual(s.customerMessages, 10);
  assert.strictEqual(s.botReplies, 14);
  assert.strictEqual(s.faqMatched, 4);
  assert.strictEqual(s.aiReplies, 3);
  assert.strictEqual(s.fallbackReplies, 1);
  assert.strictEqual(s.legacyManual, 2);
  assert.strictEqual(s.untrackedBotReplies, 1);
  assert.deepStrictEqual(s.faqShareOfBotReplies, { numerator: 4, denominator: 14, percent: 28.6 });
  // Legacy dashboard bucket = fallback + manual + order + care.
  assert.deepStrictEqual(legacyTotals(s), { total: 24, faq: 4, ai: 3, manual: 5 });
});

test('summarizeMessageGroups: empty data is honest zeros, percent null', () => {
  const s = summarizeMessageGroups([]);
  assert.strictEqual(s.totalMessages, 0);
  assert.strictEqual(s.botReplies, 0);
  assert.strictEqual(s.faqShareOfBotReplies.percent, null);
  assert.strictEqual(s.fallbackShareOfBotReplies.percent, null);
});

test('summarizeOrderGroups: revenue from confirmed orders ONLY', () => {
  const o = summarizeOrderGroups([
    { _id: 'new', count: 2, revenue: 5000, withoutTotal: 0 },
    { _id: 'confirmed', count: 3, revenue: 7500, withoutTotal: 1 },
    { _id: 'shipped', count: 1, revenue: 2000, withoutTotal: 0 },
    { _id: 'delivered', count: 4, revenue: 9000, withoutTotal: 0 },
    { _id: 'cancelled', count: 1, revenue: 1000, withoutTotal: 0 },
  ]);
  assert.strictEqual(o.totalOrders, 11);
  assert.strictEqual(o.confirmedOrders, 3);
  // shipped/delivered/new/cancelled totals are NOT added.
  assert.strictEqual(o.confirmedRevenue, 7500);
  assert.strictEqual(o.confirmedWithoutTotal, 1);
  assert.deepStrictEqual(o.revenueStatusesIncluded, ['confirmed']);
  assert.deepStrictEqual(o.byStatus, { new: 2, confirmed: 3, shipped: 1, delivered: 4, cancelled: 1 });
});

test('summarizeOrderGroups: empty + unknown status ignored', () => {
  const o = summarizeOrderGroups([{ _id: 'bogus', count: 5, revenue: 999 }]);
  assert.strictEqual(o.totalOrders, 0);
  assert.strictEqual(o.confirmedRevenue, 0);
  assert.strictEqual(summarizeOrderGroups([]).confirmedRevenue, 0);
});

test('shapeTopFaqQuestions: sorted, limited, blanks dropped', () => {
  const top = shapeTopFaqQuestions([
    { _id: 'Price kya hai?', count: 3 },
    { _id: '', count: 9 },
    { _id: 'Delivery kitne din?', count: 7 },
    { _id: 'Shop timing?', count: 1 },
  ], 2);
  assert.deepStrictEqual(top, [
    { question: 'Delivery kitne din?', count: 7 },
    { question: 'Price kya hai?', count: 3 },
  ]);
  assert.deepStrictEqual(shapeTopFaqQuestions([]), []);
});
