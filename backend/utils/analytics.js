// Honest analytics aggregation (Nasir, 2026-12-17: "analytics ka pakka
// dawa"). Pure functions over real DB aggregate rows only — no invented
// percentages or stats. Every percentage carries its numerator and
// denominator, and is null (shown as "—") when the denominator is 0.
//
// Message `source` values recorded on bot replies:
//   faq           confident FAQ match (answer from the seller's FAQ)
//   ai            AI-composed reply (may use a near-match FAQ as facts)
//   fallback      canned fallbackReply (AI off/failed) — recorded as its
//                 own source only from this update; older fallback replies
//                 were saved as 'manual' and cannot be separated after
//                 the fact, so they stay in the legacy manual bucket.
//   manual        legacy/system replies (missed-call, old order/care)
//   order, care   order-flow / customer-care replies (from this update)
//   media, link, hook, welcome-voice
//   (null/other)  untracked — counted openly, never hidden in a bucket.

const BOT_SOURCES = [
  'faq', 'ai', 'fallback', 'manual', 'order', 'care',
  'media', 'link', 'hook', 'welcome-voice',
];

const ORDER_STATUSES = ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'];

function windowStart(days, now = new Date()) {
  return new Date(now.getTime() - days * 86400000);
}

// Percent of a real count over a real count. null when there is nothing
// to divide by — the UI must show "—", never 0% or a made-up number.
function percent(part, whole) {
  if (!whole || whole <= 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

function share(part, whole) {
  return { numerator: part, denominator: whole, percent: percent(part, whole) };
}

// rows: [{ _id: { role, source }, count }] from a Message aggregate.
function summarizeMessageGroups(rows = []) {
  const bySource = {};
  for (const s of BOT_SOURCES) bySource[s] = 0;
  bySource.unknown = 0;

  let totalMessages = 0;
  let customerMessages = 0;
  let botReplies = 0;

  for (const row of rows || []) {
    const count = Number(row?.count) || 0;
    if (count <= 0) continue;
    const role = row?._id?.role ?? row?.role;
    const source = row?._id?.source ?? row?.source;
    totalMessages += count;
    if (role === 'user') {
      customerMessages += count;
    } else if (role === 'assistant') {
      botReplies += count;
      bySource[BOT_SOURCES.includes(source) ? source : 'unknown'] += count;
    }
  }

  return {
    totalMessages,
    customerMessages,
    botReplies,
    bySource,
    faqMatched: bySource.faq,
    aiReplies: bySource.ai,
    fallbackReplies: bySource.fallback,
    // Pre-update fallback/order/care replies all sit here; label it as
    // legacy in the UI instead of pretending it is one thing.
    legacyManual: bySource.manual,
    untrackedBotReplies: bySource.unknown,
    faqShareOfBotReplies: share(bySource.faq, botReplies),
    fallbackShareOfBotReplies: share(bySource.fallback, botReplies),
  };
}

// rows: [{ _id: status, count, revenue, withoutTotal }] from an Order
// aggregate. Revenue counts ONLY orders whose current status is exactly
// 'confirmed' (Nasir's spec) — shipped/delivered are reported as counts
// but their totals are NOT added, and confirmed orders with no recorded
// total are counted separately so the revenue figure is never silently
// incomplete.
function summarizeOrderGroups(rows = []) {
  const byStatus = {};
  for (const s of ORDER_STATUSES) byStatus[s] = 0;

  let totalOrders = 0;
  let confirmedRevenue = 0;
  let confirmedWithoutTotal = 0;

  for (const row of rows || []) {
    const status = row?._id ?? row?.status;
    const count = Number(row?.count) || 0;
    if (count <= 0 || !ORDER_STATUSES.includes(status)) continue;
    byStatus[status] += count;
    totalOrders += count;
    if (status === 'confirmed') {
      confirmedRevenue += Number(row?.revenue) || 0;
      confirmedWithoutTotal += Number(row?.withoutTotal) || 0;
    }
  }

  return {
    totalOrders,
    byStatus,
    confirmedOrders: byStatus.confirmed,
    confirmedRevenue,
    confirmedWithoutTotal,
    revenueStatusesIncluded: ['confirmed'],
  };
}

// rows: [{ _id: faqQuestion, count }] — only messages where the matched
// FAQ question was actually recorded (from this update onwards).
function shapeTopFaqQuestions(rows = [], limit = 5) {
  return (rows || [])
    .map((r) => ({
      question: String(r?._id ?? r?.question ?? '').trim(),
      count: Number(r?.count) || 0,
    }))
    .filter((r) => r.question && r.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

// Back-compat shape for the old dashboard cards. `manual` is the legacy
// system bucket: fallback + manual + order + care replies.
function legacyTotals(summary) {
  const b = summary?.bySource || {};
  return {
    total: summary?.totalMessages || 0,
    faq: b.faq || 0,
    ai: b.ai || 0,
    manual: (b.fallback || 0) + (b.manual || 0) + (b.order || 0) + (b.care || 0),
  };
}

module.exports = {
  BOT_SOURCES,
  ORDER_STATUSES,
  windowStart,
  percent,
  share,
  summarizeMessageGroups,
  summarizeOrderGroups,
  shapeTopFaqQuestions,
  legacyTotals,
};
