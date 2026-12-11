const { connectDB } = require('../db');
const Order = require('../models/Order');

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

exports.updateOrderStatus = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const status = String(req.body?.status || '');
    if (!['new', 'confirmed', 'shipped', 'delivered', 'cancelled'].includes(status)) {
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
