// Follow-up Message (Nasir, 2026-12-11): a customer who asked about price /
// product but did not order gets ONE polite follow-up the next day.
// Never more than one per conversation, never if they ordered, never if
// the seller turned it off (Settings.followUpEnabled).
const Chat = require('../models/Chat');
const Message = require('../models/Message');
const Order = require('../models/Order');
const Settings = require('../models/Settings');
const User = require('../models/User');
const { shouldSendScheduled } = require('../utils/plan');

// Plan gate with a per-run cache: expired trial/plan = no follow-up.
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

const INTEREST = /\b(price|qeemat|kitne|kitna|rate|daam|order|product|size|color|colour|available|stock)\b/i;
const STOP = /\b(stop|band karein|message na karein|nahi chahiye)\b/i;

async function runFollowUps(sendRaw) {
  try {
    const since = new Date(Date.now() - 30 * 60 * 60 * 1000);
    const until = new Date(Date.now() - 18 * 60 * 60 * 1000);
    const chats = await Chat.find({
      lastMessageAt: { $gte: since, $lte: until },
      followUpSentAt: null,
    }).limit(50).lean();
    const planCache = new Map();
    for (const chat of chats) {
      if (!(await ownerPlanActive(chat.userId, planCache))) continue;
      const s = await Settings.findOne({ userId: chat.userId }).lean();
      if (s && s.followUpEnabled === false) continue;
      const ordered = await Order.findOne({ userId: chat.userId, contactId: chat.contactId }).lean();
      if (ordered) continue;
      const msgs = await Message.find({ userId: chat.userId, contactId: chat.contactId, role: 'user' })
        .sort({ createdAt: -1 }).limit(5).lean();
      const texts = msgs.map((m) => m.text || '').join(' ');
      if (STOP.test(texts) || !INTEREST.test(texts)) continue;
      const ok = await sendRaw(chat.userId, chat.contactId,
        'Assalamu Alaikum! Kal aap ne hamari product ke baray mein poocha tha. Kya aap order karna chahenge? Agar koi sawal hai to main hazir hun. Shukriya!');
      if (ok) {
        await Chat.updateOne({ _id: chat._id }, { $set: { followUpSentAt: new Date() } });
        console.log('💌 Follow-up sent to', chat.contactId);
      }
    }
  } catch (e) {
    console.warn('Follow-up run failed:', e?.message || e);
  }
}

function startFollowUps(sendRaw) {
  setInterval(() => runFollowUps(sendRaw), 60 * 60 * 1000); // hourly
  setTimeout(() => runFollowUps(sendRaw), 5 * 60 * 1000);
}

module.exports = { startFollowUps, runFollowUps };
