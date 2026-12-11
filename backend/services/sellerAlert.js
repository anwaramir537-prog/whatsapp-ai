// Seller Alert (Nasir, 2026-12-11): when a customer is upset, asks for a
// human, the bot has no answer, or a new order lands, alert the seller on
// their own WhatsApp number (Settings.alertNumber). Throttled per customer.
const Settings = require('../models/Settings');
const Chat = require('../models/Chat');

const UPSET = /\b(gussa|naraz|complaint|shikayat|refund|kharab|dhoka|fraud|late|der ho|jawab nahi|koi jawab|insan se baat|owner|malik|call karein|call karo|manager)\b|شکایت|غصہ|ناراض/i;

function needsHuman(text) {
  return UPSET.test(String(text || ''));
}

function toJid(number) {
  let n = String(number || '').replace(/\D/g, '');
  if (n.startsWith('0')) n = '92' + n.slice(1);
  return n ? `${n}@s.whatsapp.net` : null;
}

// sendRaw(userId, jid, text) is injected by the WhatsApp service to avoid a
// circular require.
async function alertSeller({ userId, contactId, reason, customerText, sendRaw, force = false }) {
  try {
    const s = await Settings.findOne({ userId }).lean();
    const jid = toJid(s?.alertNumber);
    if (!jid || !sendRaw) return false;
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

module.exports = { alertSeller, needsHuman };
