const { connectDB } = require('../db');
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const Order = require('../models/Order');
const {
  windowStart,
  summarizeMessageGroups,
  summarizeOrderGroups,
  shapeTopFaqQuestions,
  legacyTotals,
} = require('../utils/analytics');

exports.history = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });

    // Get last 20 chats by lastMessageAt
    const chats = await Chat.find({ userId }).sort({ lastMessageAt: -1 }).limit(20).lean();
    const contactIds = chats.map(c => c.contactId);
    const perContact = {};
    if (contactIds.length) {
      const msgs = await Message.aggregate([
        { $match: { userId, contactId: { $in: contactIds } } },
        { $sort: { createdAt: -1 } },
        { $group: { _id: '$contactId', messages: { $push: { role: '$role', text: '$text', source: '$source', createdAt: '$createdAt' } } } },
        { $project: { contactId: '$_id', messages: { $slice: ['$messages', 30] }, _id: 0 } }
      ]);
      msgs.forEach(m => { perContact[m.contactId] = m.messages.reverse(); });
    }

    const result = chats.map(c => ({
      contactId: c.contactId,
      messages: perContact[c.contactId] || [],
      counters: c.counters,
      lastMessageAt: c.lastMessageAt,
    }));
    res.json({ chats: result });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'history failed' });
  }
};

// Honest analytics (2026-12-17): FULL real counts from Mongo aggregates
// for the last 7 and 30 days — the old version sampled only the latest
// 100 messages and presented that sample as the total. No invented
// percentages: shares carry numerator + denominator, null when empty.
async function analyticsWindow(userId, days, now) {
  const since = windowStart(days, now);
  const [messageRows, orderRows, customerRows, topFaqRows] = await Promise.all([
    Message.aggregate([
      { $match: { userId, createdAt: { $gte: since } } },
      { $group: { _id: { role: '$role', source: '$source' }, count: { $sum: 1 } } },
    ]),
    Order.aggregate([
      { $match: { userId, createdAt: { $gte: since } } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          revenue: { $sum: { $cond: [{ $isNumber: '$total' }, '$total', 0] } },
          withoutTotal: { $sum: { $cond: [{ $isNumber: '$total' }, 0, 1] } },
        },
      },
    ]),
    // Distinct customers who actually wrote in this window.
    Message.aggregate([
      { $match: { userId, role: 'user', createdAt: { $gte: since } } },
      { $group: { _id: '$contactId' } },
      { $group: { _id: null, count: { $sum: 1 } } },
    ]),
    // Only replies where the matched FAQ question was recorded (new
    // tracking); empty until such replies exist — never guessed.
    Message.aggregate([
      { $match: { userId, role: 'assistant', createdAt: { $gte: since }, faqQuestion: { $exists: true, $nin: ['', null] } } },
      { $group: { _id: '$faqQuestion', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 5 },
    ]),
  ]);
  return {
    days,
    since: since.toISOString(),
    messages: summarizeMessageGroups(messageRows),
    orders: summarizeOrderGroups(orderRows),
    uniqueCustomers: customerRows[0]?.count || 0,
    topFaqQuestions: shapeTopFaqQuestions(topFaqRows, 5),
  };
}

exports.analytics = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });

    // Two honest windows only; anything else falls back to 7.
    const days = String(req.query.days || '7') === '30' ? 30 : 7;
    const now = new Date();
    const [w7, w30] = await Promise.all([
      analyticsWindow(userId, 7, now),
      analyticsWindow(userId, 30, now),
    ]);
    const windows = { 7: w7, 30: w30 };

    const series = await Message.aggregate([
      { $match: { userId, createdAt: { $gte: windowStart(days, now) } } },
      { $group: { _id: { day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, role: '$role', source: '$source' }, count: { $sum: 1 } } },
      { $project: { day: '$_id.day', role: '$_id.role', source: '$_id.source', count: 1, _id: 0 } },
      { $sort: { day: 1 } },
    ]);

    res.json({
      // Back-compat for the overview cards (real full counts now).
      totals: legacyTotals(windows[days].messages),
      series,
      window: { days },
      windows,
      notes: {
        counting: 'full database counts, no sampling',
        fallback: 'fallback/order/care counted separately only from this update; older replies remain in legacy manual',
        topFaqQuestions: 'only replies with a recorded matched FAQ question (tracking starts with this update)',
        revenue: 'sum of total for orders currently in confirmed status only, by order creation date in window',
      },
    });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'analytics failed' });
  }
};
