// Subscription payment system (Nasir, 2026-12-18).
// Seller dashboard se Rs.999 payment ka screenshot upload karta hai —
// identity JWT se, record account/email se auto-link. Plan gate NAHI:
// expired seller bhi upload kar sakta hai (warna paisay de kar bhi
// screenshot kahin record na ho). Admin pending list mein screenshot
// dekh kar Confirm kare to 30 din activate (stacking) + ledger record;
// Reject par kuch activate nahi hota. System khud payment confirm
// kabhi nahi karta — faisla sirf Nasir (admin) ka.
const crypto = require('crypto');
const mongoose = require('mongoose');
const multer = require('multer');
const { connectDB } = require('../db');
const User = require('../models/User');
const Settings = require('../models/Settings');
const SubscriptionPayment = require('../models/SubscriptionPayment');
const { planStatus } = require('../utils/plan');
const { EXPECTED_AMOUNT, amountWarning, duplicateWarning, joinWarnings, activationExpiry } = require('../utils/subscriptionPayment');
const { alertDecision, toJid } = require('../utils/alertNumber');

const MAX_BYTES = 5 * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    if (/^image\//.test(file.mimetype)) return cb(null, true);
    cb(new Error('Sirf image (screenshot) upload karein'));
  },
}).single('file');

function subscriptionUploadMiddleware(req, res, next) {
  upload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'upload failed' });
    next();
  });
}

function publicPayment(p) {
  if (!p) return p;
  const { image, ...rest } = p;
  return { ...rest, id: String(p._id) };
}

async function requireAdmin(req, res) {
  await connectDB();
  const me = await User.findById(req.user?.id);
  if (!me || !planStatus(me).isAdmin) {
    res.status(403).json({ error: 'admin only' });
    return null;
  }
  return me;
}

// Best-effort WhatsApp khabar seller ke alert number par (bot wale
// number par self-alert nahi). Fail ho to confirm phir bhi hota hai;
// dashboard status asal record hai.
async function notifySeller(userId, text) {
  try {
    const settings = await Settings.findOne({ userId: String(userId) }).lean();
    if (alertDecision({ alertNumber: settings?.alertNumber, ownNumber: settings?.connectedNumber }) !== 'send') return;
    const { sendRaw } = require('../services/whatsappBaileys');
    await sendRaw(String(userId), toJid(settings.alertNumber), text);
  } catch {}
}

exports.subscriptionUploadMiddleware = subscriptionUploadMiddleware;

// POST /api/subscription/payments — auth only, NO plan gate.
exports.createSubscriptionPayment = async (req, res) => {
  try {
    await connectDB();
    const me = await User.findById(req.user?.id);
    if (!me) return res.status(404).json({ error: 'user not found' });
    if (!req.file) return res.status(400).json({ error: 'screenshot required' });

    const amountRaw = req.body?.amount;
    const amountClaimed = amountRaw === undefined || amountRaw === '' ? null : Number(amountRaw);
    const method = ['jazzcash', 'sadapay', 'other'].includes(req.body?.method) ? req.body.method : 'other';
    const transactionId = String(req.body?.transactionId || '').trim().slice(0, 80);
    const imageHash = crypto.createHash('sha256').update(req.file.buffer).digest('hex');

    const duplicate = await SubscriptionPayment.exists({
      imageHash,
      status: { $in: ['pending', 'confirmed'] },
    });
    const warning = joinWarnings(amountWarning(amountClaimed), duplicateWarning(!!duplicate));

    const payment = await SubscriptionPayment.create({
      userId: String(me._id),
      email: me.email,
      name: me.name || '',
      amountExpected: EXPECTED_AMOUNT,
      amountClaimed: Number.isFinite(amountClaimed) ? amountClaimed : null,
      method,
      transactionId,
      image: req.file.buffer,
      imageMimetype: req.file.mimetype || 'image/jpeg',
      imageSize: req.file.size || req.file.buffer.length,
      imageHash,
      status: 'pending',
      warning,
    });
    res.json({ ok: true, payment: publicPayment(payment.toObject()) });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'payment upload failed' });
  }
};

// GET /api/subscription/payments — apni list (image data nahi).
exports.listMySubscriptionPayments = async (req, res) => {
  try {
    await connectDB();
    const payments = await SubscriptionPayment.find({ userId: String(req.user.id) })
      .select('-image')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ payments: payments.map(publicPayment) });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'list failed' });
  }
};

// GET /api/admin/subscription-payments — pending pehle (image nahi).
exports.listAdminSubscriptionPayments = async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    const payments = await SubscriptionPayment.find({})
      .select('-image')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    payments.sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1));
    res.json({ payments: payments.map(publicPayment) });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'list failed' });
  }
};

// GET /api/admin/subscription-payments/:id/image — admin only.
exports.getSubscriptionPaymentImage = async (req, res) => {
  try {
    if (!(await requireAdmin(req, res))) return;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'not found' });
    const payment = await SubscriptionPayment.findById(req.params.id).lean();
    if (!payment || !payment.image) return res.status(404).json({ error: 'not found' });
    res.set('Content-Type', payment.imageMimetype || 'image/jpeg');
    res.set('Cache-Control', 'private, no-store');
    res.send(payment.image.buffer ? Buffer.from(payment.image.buffer) : payment.image);
  } catch (e) {
    res.status(500).json({ error: e?.message || 'image failed' });
  }
};

async function decide(req, res, decision) {
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'payment not found' });

    // Atomic: sirf pending record decide hota hai, double-click se
    // do dafa activate nahi hota.
    const payment = await SubscriptionPayment.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      { $set: { status: decision, decidedAt: new Date(), decidedBy: admin.email } },
      { new: true }
    ).lean();
    if (!payment) return res.status(404).json({ error: 'payment not found or already decided' });

    let activatedUntil = null;
    if (decision === 'confirmed') {
      const target = await User.findById(payment.userId);
      if (!target) return res.status(404).json({ error: 'seller account not found' });
      activatedUntil = activationExpiry(target.planExpiresAt);
      target.plan = 'standard';
      target.planExpiresAt = activatedUntil;
      await target.save();
      await SubscriptionPayment.updateOne({ _id: payment._id }, { $set: { activatedUntil } });
      payment.activatedUntil = activatedUntil;
      notifySeller(payment.userId,
        `✅ Wrap AI payment confirm ho gayi hai. Aap ka Standard package 30 din ke liye active hai (expiry: ${activatedUntil.toISOString().slice(0, 10)}). Shukriya!`);
    } else {
      notifySeller(payment.userId,
        'Wrap AI payment screenshot confirm nahi ho saka. Barah-e-karam sahi screenshot dashboard se dobara upload karein ya WhatsApp par rabta karein.');
    }
    res.json({ ok: true, payment: publicPayment(payment), activatedUntil });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'decide failed' });
  }
}

exports.confirmSubscriptionPayment = (req, res) => decide(req, res, 'confirmed');
exports.rejectSubscriptionPayment = (req, res) => decide(req, res, 'rejected');
