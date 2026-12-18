// Seller Alert (Nasir, 2026-12-11): when a customer is upset, asks for a
// human, the bot has no answer, or a new order lands, alert the seller on
// their personal WhatsApp number (Settings.alertNumber). Throttled per
// customer. Self-alert guard (2026-12-18): agar alert number wohi hai jis
// par bot connect hai, alert skip — bot khud ko message na kare.
const Settings = require('../models/Settings');
const Chat = require('../models/Chat');
const { normalizeNumber, toJid, alertDecision } = require('../utils/alertNumber');

const UPSET = /\b(gussa|naraz|complaint|shikayat|refund|kharab|dhoka|fraud|late|der ho|jawab nahi|koi jawab|insan se baat|owner|malik|call karein|call karo|manager)\b|شکایت|غصہ|ناراض/i;

function needsHuman(text) {
  return UPSET.test(String(text || ''));
}


// sendRaw(userId, jid, text) is injected by the WhatsApp service to avoid a
// circular require. ownNumber = bot se connected number (sock.user.id);
// na mile to Settings.connectedNumber use hota hai.
async function alertSeller({ userId, contactId, reason, customerText, sendRaw, force = false, ownNumber }) {
  try {
    const s = await Settings.findOne({ userId }).lean();
    const decision = alertDecision({ alertNumber: s?.alertNumber, ownNumber: ownNumber || s?.connectedNumber });
    if (decision !== 'send' || !sendRaw) {
      if (decision === 'self') console.warn('Seller alert skip: alert number bot wala number hai, personal number likhein.');
      return false;
    }
    const jid = toJid(s.alertNumber);
    if (!force && contactId) {
      const chat = await Chat.findOne({ userId, contactId }).lean();
      const last = chat?.lastAlertAt ? new Date(chat.lastAlertAt).getTime() : 0;
      if (Date.now() - last < 60 * 60 * 1000) return false; // max 1 alert/hour/customer
      await Chat.updateOne({ userId, contactId }, { $set: { lastAlertAt: new Date() } }, { upsert: true });
    }
    const who = contactId ? String(contactId).split('@')[0] : 'customer';
    const msg = `🔔 Wrap AI Alert\n${reason}\nCustomer: ${who}${customerText ? `\nMessage: "${String(customerText).slice(0, 200)}"` : ''}\nMeharbani karke khud jawab de dein.`;
    await sendRaw(userId, jid, msg);
    console.log('🔔 Seller alert sent:', reason);
    return true;
  } catch (e) {
    console.warn('Seller alert failed:', e?.message || e);
    return false;
  }
}

module.exports = { alertSeller, needsHuman, normalizeNumber, toJid, alertDecision };
