const Chat = require('../models/Chat');
const { getFAQs } = require('./faq');
const { askAI } = require('./ai');

// Welcome Hook (Nasir, 2026-12-11): the first time a customer messages on a
// given day (Pakistan time), the bot first sends a short, powerful hook
// message written by the AI from the business's own FAQ knowledge, then the
// normal reply pipeline answers the customer's actual question.

function todayPKT() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const FALLBACK_HOOK =
  'Assalamu Alaikum! 👋 Khush amdeed! Aap bilkul sahi jagah par aaye hain — ' +
  'jo bhi poochna hai, be-jhijhak poochein, main abhi jawab deta hun!';

async function maybeWelcomeHook(userId, contactId, customerText) {
  const today = todayPKT();
  // Atomic claim: exactly one hook per customer per day, even if the
  // customer sends several messages in a row.
  const claimed = await Chat.findOneAndUpdate(
    { userId, contactId, lastHookDate: { $ne: today } },
    { $set: { lastHookDate: today } },
    { new: true }
  );
  if (!claimed) return null;

  // Naam sirf ek dafa, pyar se poochho (Nasir 2026-12-28): naam mil
  // jaye to agent izzat se pukarta hai (Wahab bhai / Nadia sister,
  // ambiguous par neutral). Naam pehle se ho ya pehle poochha ho to
  // dobara tang nahi karna.
  let nameAsk = '';
  if (!claimed.customerName && !claimed.nameAskedAt) {
    nameAsk = '\nWaise, aap ka naam kya hai? Taake main aap ko izzat se naam le kar bula sakoon 😊';
    try { await Chat.updateOne({ userId, contactId }, { $set: { nameAskedAt: new Date() } }); } catch {}
  } else if (claimed.customerName) {
    const { addressFor } = require('../utils/customerName');
    const addr = addressFor(claimed.customerName, claimed.addressPref || '');
    if (addr) nameAsk = `\nKhush amdeed ${addr}!`;
  }

  try {
    const faqs = await getFAQs(userId, 15);
    const facts = (faqs || [])
      .map((f) => `Q: ${f.question}\nA: ${f.answer}`)
      .join('\n')
      .slice(0, 3000);
    const hook = await askAI({
      system:
        'You write short WhatsApp welcome hook messages for Pakistani businesses. ' +
        'Reply with the hook message only, nothing else.',
      prompt:
        `A customer just sent their first message of the day to this business on WhatsApp: "${String(customerText || '').slice(0, 200)}"\n\n` +
        `Business knowledge (the ONLY facts you may use):\n${facts || '(no business info uploaded yet)'}\n\n` +
        'Write a zabardast (powerful, attention-grabbing) welcome hook message:\n' +
        '- 2 to 3 short lines maximum, energetic and friendly, with 1-2 emojis.\n' +
        '- Start with a warm greeting, then a curiosity hook about what this business offers, based ONLY on the business knowledge above.\n' +
        '- NEVER invent prices, discounts, offers, timings or products that are not in the knowledge above.\n' +
        '- End by inviting the customer to ask anything.\n' +
        '- Write in the same language and script style as the customer message (Roman Urdu if they wrote Roman Urdu, English if they wrote English). Default to Roman Urdu.\n' +
        '- Do not answer the customer question itself; the hook comes first, the answer follows separately.',
    });
    const clean = String(hook || '').trim().slice(0, 500);
    if (clean) return clean + nameAsk;
  } catch (e) {
    console.warn('Welcome hook AI failed:', e?.message || e);
  }
  return FALLBACK_HOOK + nameAsk;
}

module.exports = { maybeWelcomeHook };
