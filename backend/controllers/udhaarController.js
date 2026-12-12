const { connectDB } = require('../db');
const Udhaar = require('../models/Udhaar');
const { reminderText } = require('../services/udhaarReminders');

function guard(req, res) {
  const userId = String(req.params.userId);
  if (req.user?.id !== userId) { res.status(403).json({ error: 'forbidden' }); return null; }
  return userId;
}

exports.listUdhaar = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    const entries = await Udhaar.find({ userId }).sort({ status: 1, dueDate: 1 }).limit(300).lean();
    const totalPending = entries.filter((e) => e.status === 'pending').reduce((s, e) => s + e.amount, 0);
    res.json({ entries, totalPending });
  } catch (e) { res.status(500).json({ error: e?.message || 'list udhaar failed' }); }
};

exports.createUdhaar = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    const customerName = String(req.body?.customerName || '').trim();
    let phone = String(req.body?.phone || '').replace(/\D/g, '');
    if (phone.startsWith('0')) phone = '92' + phone.slice(1);
    const amount = Number(req.body?.amount);
    const dueDate = req.body?.dueDate ? new Date(req.body.dueDate) : new Date();
    if (!customerName || phone.length < 10 || !amount || amount <= 0) {
      return res.status(400).json({ error: 'Naam, sahi mobile number aur raqam lazmi hai' });
    }
    const entry = await Udhaar.create({
      userId, customerName, phone, amount,
      note: String(req.body?.note || '').trim(), dueDate,
    });
    res.json({ entry });
  } catch (e) { res.status(500).json({ error: e?.message || 'create udhaar failed' }); }
};

exports.updateUdhaar = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    const set = {};
    if (req.body?.status === 'paid') { set.status = 'paid'; set.paidAt = new Date(); }
    if (req.body?.status === 'pending') { set.status = 'pending'; set.paidAt = null; }
    if (req.body?.dueDate) set.dueDate = new Date(req.body.dueDate);
    const entry = await Udhaar.findOneAndUpdate(
      { _id: req.params.id, userId }, { $set: set }, { new: true }
    ).lean();
    if (!entry) return res.status(404).json({ error: 'entry not found' });
    res.json({ entry });
  } catch (e) { res.status(500).json({ error: e?.message || 'update udhaar failed' }); }
};

exports.deleteUdhaar = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    await Udhaar.deleteOne({ _id: req.params.id, userId });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e?.message || 'delete udhaar failed' }); }
};

// Abhi reminder bhejo (due date ka intezaar kiye baghair)
exports.remindNow = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    const entry = await Udhaar.findOne({ _id: req.params.id, userId });
    if (!entry) return res.status(404).json({ error: 'entry not found' });
    if (entry.status === 'paid') return res.status(400).json({ error: 'ye udhaar ada ho chuka hai' });
    const { sendRaw } = require('../services/whatsappBaileys');
    const jid = `${entry.phone}@s.whatsapp.net`;
    const ok = await sendRaw(userId, jid, reminderText(entry));
    if (!ok) return res.status(502).json({ error: 'WhatsApp connected nahi hai, pehle connect karein' });
    entry.remindersSent += 1;
    entry.lastReminderAt = new Date();
    await entry.save();
    res.json({ entry });
  } catch (e) { res.status(500).json({ error: e?.message || 'remind failed' }); }
};
