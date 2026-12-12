// Missed-call auto message.
//
// WhatsApp calls cannot be answered by this bot (Baileys is a messaging
// client), but Baileys does report call events. When a customer's call
// rings out unanswered ('timeout') or is declined ('reject'), we send
// them one friendly WhatsApp message inviting them to write their
// question here, where the bot can actually help. One message per
// caller per 6 hours so nobody gets spammed for calling twice.

const lastSent = new Map(); // `${userId}:${jid}` -> timestamp ms
const COOLDOWN_MS = 6 * 60 * 60 * 1000;

const MISSED_CALL_TEXT =
  'Assalamu Alaikum! Aap ki call mil gayi hai, lekin is waqt call par baat nahi ho sakti. ' +
  'Meharbani karke apna sawal yahan likh kar bhej dein — price, product ya order, ' +
  'main foran jawab dun ga. Shukriya!';

function shouldSend(userId, jid, now = Date.now()) {
  const key = `${userId}:${jid}`;
  const prev = lastSent.get(key) || 0;
  if (now - prev < COOLDOWN_MS) return false;
  lastSent.set(key, now);
  return true;
}

// calls: Baileys 'call' event array. Each item: { chatId, from, id,
// status: 'offer' | 'ringing' | 'preaccept' | 'accept' | 'reject' |
// 'timeout' | 'terminate', isVideo, date }
async function handleCallEvents({ userId, calls, sendText, isPlanActive }) {
  for (const call of calls || []) {
    try {
      if (!call || call.fromMe) continue;
      // Only act once the call is definitely missed: rang out or declined.
      if (call.status !== 'timeout' && call.status !== 'reject') continue;
      const jid = call.chatId || call.from;
      if (!jid || jid.endsWith('@g.us')) continue;
      if (!shouldSend(userId, jid)) continue;
      if (isPlanActive && !(await isPlanActive())) continue;
      await sendText(jid, MISSED_CALL_TEXT);
      console.log(`📞 Missed-call message sent (status=${call.status})`);
    } catch (e) {
      console.warn('Missed-call handling failed:', e?.message || e);
    }
  }
}

module.exports = { handleCallEvents, MISSED_CALL_TEXT, shouldSend };
