const { connectDB } = require('../db');
const Order = require('../models/Order');
const { canAccessUserOrders, isValidOrderId } = require('../utils/orderDetail');

exports.listOrders = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const orders = await Order.find({ userId }).sort({ createdAt: -1 }).limit(200).lean();
    res.json({ orders });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'list orders failed' });
  }
};

// Single order for the dashboard detail view (2026-12-17). Same auth +
// ownership rules as listOrders; the userId in the query also means an
// order belonging to someone else is simply "not found".
exports.getOrder = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (!canAccessUserOrders(req.user?.id, userId)) return res.status(403).json({ error: 'forbidden' });
    if (!isValidOrderId(String(req.params.id || ''))) return res.status(404).json({ error: 'order not found' });
    const order = await Order.findOne({ _id: req.params.id, userId }).lean();
    if (!order) return res.status(404).json({ error: 'order not found' });
    res.json({ order });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'get order failed' });
  }
};

exports.updateOrderStatus = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const status = String(req.body?.status || '');
    if (!['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'pending_contact'].includes(status)) {
      return res.status(400).json({ error: 'invalid status' });
    }
    const order = await Order.findOneAndUpdate(
      { _id: req.params.id, userId }, { $set: { status } }, { new: true }
    ).lean();
    if (!order) return res.status(404).json({ error: 'order not found' });
    res.json({ order });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'update order failed' });
  }
};
