const { connectDB } = require('../db');
const Settings = require('../models/Settings');
const Order = require('../models/Order');
const PaymentProof = require('../models/PaymentProof');
const AgentEscalation = require('../models/AgentEscalation');
const { summarizeAgent } = require('../utils/agentStats');

// Dashboard Agent tab (2026-12-17): agent ON/OFF + sachay number.
// Har control asal setting se juda hai, koi nakli button nahi.
exports.getAgent = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const [settings, orders, paymentPending, escalations] = await Promise.all([
      Settings.findOne({ userId }).lean(),
      Order.find({ userId }).sort({ createdAt: -1 }).limit(500).lean(),
      PaymentProof.countDocuments({ userId, status: 'pending' }),
      AgentEscalation.find({ userId }).sort({ createdAt: -1 }).limit(500).lean(),
    ]);
    res.json({
      agent: {
        agentEnabled: settings?.agentEnabled !== false,
        aiEnabled: settings?.aiEnabled !== false,
        businessName: settings?.businessName || '',
        stats: summarizeAgent({ orders, paymentPending, escalations }),
        lastOrders: orders.slice(0, 5).map((o) => ({
          _id: o._id, orderNumber: o.orderNumber || '', product: o.product || '',
          quantity: o.quantity || 1, customerName: o.customerName || '',
          status: o.status, total: o.total ?? null, createdAt: o.createdAt,
        })),
        lastEscalations: escalations.slice(0, 5).map((e) => ({ reason: e.reason, createdAt: e.createdAt })),
      },
    });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'agent load failed' });
  }
};
