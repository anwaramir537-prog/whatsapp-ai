// Payment Screenshot Check — dashboard endpoints (Nasir, 2026-12-17).
// Auth + ownership har endpoint par: seller sirf apne proofs dekh /
// confirm / reject kar sakta hai. Confirm par linked order 'paid' hota
// hai; reject par order paid nahi hota (pending_verification wapis
// 'unpaid' ho jata hai agar koi aur pending proof na ho).
const mongoose = require('mongoose');
const { connectDB } = require('../db');
const PaymentProof = require('../models/PaymentProof');
const Order = require('../models/Order');

function forbidden(req, res) {
  const userId = String(req.params.userId);
  if (req.user?.id !== userId) {
    res.status(403).json({ error: 'forbidden' });
    return true;
  }
  return false;
}

exports.listPaymentProofs = async (req, res) => {
  try {
    await connectDB();
    if (forbidden(req, res)) return;
    const userId = String(req.params.userId);
    const status = String(req.query.status || '');
    const filter = { userId };
    if (['pending', 'confirmed', 'rejected'].includes(status)) filter.status = status;
    const proofs = await PaymentProof.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    res.json({ proofs });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'list payment proofs failed' });
  }
};

async function decide(req, res, decision) {
  try {
    await connectDB();
    if (forbidden(req, res)) return;
    const userId = String(req.params.userId);
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: 'payment proof not found' });
    }
    const proof = await PaymentProof.findOneAndUpdate(
      { _id: req.params.id, userId, status: 'pending' },
      { $set: { status: decision, decidedAt: new Date() } },
      { new: true }
    ).lean();
    if (!proof) return res.status(404).json({ error: 'payment proof not found or already decided' });

    let order = null;
    const orderFilter = proof.orderId && mongoose.isValidObjectId(proof.orderId)
      ? { _id: proof.orderId, userId }
      : proof.orderNumber
        ? { orderNumber: proof.orderNumber, userId }
        : null;

    if (orderFilter && decision === 'confirmed') {
      order = await Order.findOneAndUpdate(
        orderFilter,
        { $set: { paymentStatus: 'paid', paidAt: new Date() } },
        { new: true }
      ).lean();
    } else if (orderFilter && decision === 'rejected') {
      // Order paid nahi hota. Agar is order ka koi aur pending proof
      // nahi bacha to pending_verification wapis unpaid kar dein.
      const stillPending = await PaymentProof.exists({
        userId,
        status: 'pending',
        ...(proof.orderNumber ? { orderNumber: proof.orderNumber } : { orderId: proof.orderId }),
      });
      if (!stillPending) {
        order = await Order.findOneAndUpdate(
          { ...orderFilter, paymentStatus: 'pending_verification' },
          { $set: { paymentStatus: 'unpaid' } },
          { new: true }
        ).lean();
      }
    }

    res.json({ proof, order });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'decide payment proof failed' });
  }
}

exports.confirmPaymentProof = (req, res) => decide(req, res, 'confirmed');
exports.rejectPaymentProof = (req, res) => decide(req, res, 'rejected');
