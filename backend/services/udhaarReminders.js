// Udhaar Wasooli reminders (Nasir, 2026-12-12): due date aa jaye to
// customer ko polite WhatsApp reminder, phir har 3 din baad, max 5.
// Paid ho jaye to ruk jata hai. Seller alert 5th reminder ke baad.
const Udhaar = require('../models/Udhaar');
const { alertSeller } = require('./sellerAlert');
const User = require('../models/User');
const { shouldSendScheduled } = require('../utils/plan');

// Plan gate with a per-run cache: expired trial/plan = no reminder.
async function ownerPlanActive(userId, cache) {
  const key = String(userId);
  if (cache.has(key)) return cache.get(key);
  let active = false;
  try {
    const owner = await User.findById(userId).lean();
    active = shouldSendScheduled(owner);
  } catch { active = false; }
  cache.set(key, active);
  return active;
}

const MAX_REMINDERS = 5;
const GAP_MS = 3 * 24 * 60 * 60 * 1000;

function reminderText(entry) {
  const amt = Number(entry.amount).toLocaleString('en-PK');
  const name = entry.customerName ? ` ${entry.customerName} bhai` : '';
  if (entry.remindersSent === 0) {
    return `Assalamu Alaikum${name}! Umeed hai aap khairiyat se honge. Aap ke zimme Rs. ${amt} baqi hain${entry.note ? ` (${entry.note})` : ''}. Jab sahulat ho ada kar dein, bari meharbani hogi. Shukriya!`;
  }
  if (entry.remindersSent < 3) {
    return `Assalamu Alaikum${name}! Sirf yaad dihani ke liye message kar raha hun — Rs. ${amt} abhi baqi hain. Agar is haftay ada ho jayein to bohat asani ho jayegi. Shukriya!`;
  }
  return `Assalamu Alaikum${name}! Rs. ${amt} kaafi din se baqi hain. Meharbani karke jald ada kar dein, ya bata dein ke kab tak ada karenge taake hum usi hisaab se plan kar lein. Shukriya!`;
}

async function runUdhaarReminders(sendRaw) {
  try {
    const now = new Date();
    const due = await Udhaar.find({
      status: 'pending',
      dueDate: { $lte: now },
      remindersSent: { $lt: MAX_REMINDERS },
    }).limit(50);
    const planCache = new Map();
    for (const entry of due) {
      if (!(await ownerPlanActive(entry.userId, planCache))) continue;
      if (entry.lastReminderAt && now - entry.lastReminderAt < GAP_MS) continue;
      const jid = `${String(entry.phone).replace(/\D/g, '')}@s.whatsapp.net`;
      const ok = await sendRaw(entry.userId, jid, reminderText(entry));
      if (!ok) continue;
      entry.remindersSent += 1;
      entry.lastReminderAt = now;
      await entry.save();
      console.log(`💸 Udhaar reminder ${entry.remindersSent}/${MAX_REMINDERS} sent`);
      if (entry.remindersSent >= MAX_REMINDERS) {
        alertSeller({
          userId: entry.userId,
          contactId: jid,
          reason: `Udhaar: ${entry.customerName} ke Rs. ${entry.amount} par 5 reminders ja chuke hain, abhi tak ada nahi hue. Ab aap khud baat kar lein.`,
          customerText: '',
          sendRaw,
          force: true,
        }).catch(() => {});
      }
    }
  } catch (e) {
    console.warn('Udhaar reminders failed:', e?.message || e);
  }
}

function startUdhaarReminders(sendRaw) {
  setInterval(() => runUdhaarReminders(sendRaw), 60 * 60 * 1000); // hourly
  setTimeout(() => runUdhaarReminders(sendRaw), 3 * 60 * 1000);
}

module.exports = { startUdhaarReminders, runUdhaarReminders, reminderText };
