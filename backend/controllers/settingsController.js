const { connectDB } = require('../db');
const Settings = require('../models/Settings');
const { clearSellerIdentityCache } = require('../services/sellerIdentity');
const { alertDecision } = require('../utils/alertNumber');

exports.getSettings = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    let s = await Settings.findOne({ userId }).lean();
    if (!s) s = await Settings.create({ userId });
    res.json({ settings: { aiEnabled: s.aiEnabled, faqThreshold: s.faqThreshold, alertNumber: s.alertNumber || '', followUpEnabled: s.followUpEnabled !== false, businessName: s.businessName || '', agentEnabled: s.agentEnabled !== false } });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'get settings failed' });
  }
};

exports.updateSettings = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const { aiEnabled, faqThreshold, alertNumber, followUpEnabled, businessName, agentEnabled } = req.body || {};
    const s = await Settings.findOneAndUpdate(
      { userId },
      { $set: { ...(aiEnabled !== undefined ? { aiEnabled: !!aiEnabled } : {}), ...(faqThreshold !== undefined ? { faqThreshold: Number(faqThreshold) } : {}), ...(alertNumber !== undefined ? { alertNumber: String(alertNumber) } : {}), ...(followUpEnabled !== undefined ? { followUpEnabled: !!followUpEnabled } : {}), ...(businessName !== undefined ? { businessName: String(businessName).trim().slice(0, 80) } : {}), ...(agentEnabled !== undefined ? { agentEnabled: !!agentEnabled } : {}) } },
      { upsert: true, new: true }
    ).lean();
    clearSellerIdentityCache(userId);
    const alertWarning = alertDecision({ alertNumber: s.alertNumber, ownNumber: s.connectedNumber }) === 'self'
      ? 'Alert number wohi hai jis par bot connect hai — alert nahi jayega. Apna doosra personal number likhein.' : '';
    res.json({ alertWarning, settings: { aiEnabled: s.aiEnabled, faqThreshold: s.faqThreshold, alertNumber: s.alertNumber || '', followUpEnabled: s.followUpEnabled !== false, businessName: s.businessName || '', agentEnabled: s.agentEnabled !== false } });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'update settings failed' });
  }
};
