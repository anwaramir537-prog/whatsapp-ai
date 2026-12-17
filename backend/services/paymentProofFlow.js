// Payment Screenshot Check adapter (Nasir, 2026-12-17): context load
// karta hai, pure paymentProof.js se faisla leta hai, vision se amount
// parhne ki koshish karta hai (fail ho to null, flow nahi rukta),
// PaymentProof save karta hai aur seller ko alert karta hai.
//
// Bot payment KABHI confirm nahi karta aur order ko 'paid' kabhi nahi
// karta — zyada se zyada 'pending_verification' lagta hai. Confirm/reject
// sirf seller dashboard se hota hai (paymentProofsController).
const crypto = require('crypto');
const Chat = require('../models/Chat');
const Order = require('../models/Order');
const Message = require('../models/Message');
const PaymentProof = require('../models/PaymentProof');
const { alertSeller } = require('./sellerAlert');
const { askGeminiVision } = require('./ai');
const {
  isPaymentProofIntent, parseAmount, parseVisionResult,
  VISION_PROMPT, ackReply, sellerAlertReason,
} = require('./paymentProof');

const RECENT_ORDER_DAYS = 7;

// Context check bina image download kiye: caption + haal ki baat-cheet +
// active/recent order. Returns { intent, reason, order } — order woh
// taaza tareen order hai jo is customer ka hai aur abhi paid nahi.
async function checkPaymentContext({ userId, contactId, caption }) {
  let hasActiveOrder = false;
  let order = null;
  let recentTexts = [];
  try {
    const chat = await Chat.findOne({ userId, contactId }).lean();
    const step = chat?.orderState?.step;
    hasActiveOrder = !!(step && step !== 'done');
  } catch {}
  try {
    const since = new Date(Date.now() - RECENT_ORDER_DAYS * 24 * 60 * 60 * 1000);
    order = await Order.findOne({
      userId,
      contactId,
      createdAt: { $gte: since },
      status: { $ne: 'cancelled' },
      paymentStatus: { $ne: 'paid' },
    }).sort({ createdAt: -1 }).lean();
    // Purane orders mein paymentStatus field hi nahi hota — upar wali
    // query unhein miss kar sakti hai, is liye fallback query.
    if (!order) {
      const latest = await Order.findOne({
        userId, contactId, createdAt: { $gte: since }, status: { $ne: 'cancelled' },
      }).sort({ createdAt: -1 }).lean();
      if (latest && latest.paymentStatus !== 'paid') order = latest;
    }
  } catch {}
  try {
    const recent = await Message.find({ userId, contactId, role: 'user' })
      .sort({ createdAt: -1 })
      .limit(6)
      .lean();
    recentTexts = recent.map((m) => m.text || '').filter((t) => t && !t.startsWith('['));
  } catch {}

  const { intent, reason } = isPaymentProofIntent({
    caption,
    recentTexts,
    hasActiveOrder,
    hasRecentOrder: !!order,
  });
  return { intent, reason, order };
}

// Proof save + seller alert. imageBuffer null ho sakta hai (download
// fail) — phir bhi proof banta hai, amount null rehta hai.
// Returns { reply, proof }.
async function recordPaymentProof({ userId, contactId, caption, imageBuffer, mimetype, order, sendRaw }) {
  let amountDetected = null;
  let senderNameDetected = null;
  let amountSource = null;

  if (imageBuffer?.length) {
    try {
      const raw = await askGeminiVision({ prompt: VISION_PROMPT, imageBuffer, mimetype });
      const parsed = parseVisionResult(raw);
      amountDetected = parsed.amountDetected;
      senderNameDetected = parsed.senderNameDetected;
      if (amountDetected) amountSource = 'vision';
    } catch (e) {
      // Vision kabhi flow nahi rokta.
      console.warn('Payment vision failed:', e?.message || e);
    }
  }
  if (!amountDetected) {
    const fromCaption = parseAmount(caption);
    if (fromCaption) {
      amountDetected = fromCaption;
      amountSource = 'caption';
    }
  }

  const imageHash = imageBuffer?.length
    ? crypto.createHash('sha256').update(imageBuffer).digest('hex')
    : null;

  // Wahi screenshot dobara bheja jaye aur pehla abhi pending ho to naya
  // record nahi banta (seller ko duplicate alert bhi nahi jata).
  let proof = null;
  let duplicate = false;
  if (imageHash) {
    try {
      proof = await PaymentProof.findOne({ userId, contactId, imageHash, status: 'pending' }).lean();
      duplicate = !!proof;
    } catch {}
  }
  if (!proof) {
    proof = await PaymentProof.create({
      userId,
      contactId,
      orderNumber: order?.orderNumber || '',
      orderId: order?._id ? String(order._id) : null,
      caption: String(caption || '').slice(0, 500),
      amountDetected,
      senderNameDetected,
      amountSource,
      status: 'pending',
      imageHash,
    });
    // Order sirf 'pending_verification' hota hai — 'paid' kabhi nahi.
    if (order?._id && order.paymentStatus !== 'paid') {
      try {
        await Order.updateOne(
          { _id: order._id, userId, paymentStatus: { $ne: 'paid' } },
          { $set: { paymentStatus: 'pending_verification' } }
        );
      } catch {}
    }
    alertSeller({
      userId,
      contactId,
      reason: sellerAlertReason({
        amountDetected,
        amountSource,
        senderNameDetected,
        orderNumber: order?.orderNumber || '',
      }),
      customerText: caption || '[payment screenshot]',
      sendRaw,
      force: true,
    }).catch(() => {});
  }

  return { reply: ackReply(), proof, duplicate };
}

module.exports = { checkPaymentContext, recordPaymentProof };
