// Fallback reply when no FAQ matches and AI is off/unavailable.
// Rules: match the customer's language (Roman Urdu in -> Roman Urdu out),
// ask a clarifying question when the intent is clear, never invent
// prices/charges, and use "Baji" only when the customer asks for it.
// Roman Urdu spelling varies a lot in real chats (mera/mara, kya/kaya,
// hai/ha), so detection covers common variants. Name recall is
// deterministic from history so it works even when the AI provider is down.

const ROMAN_URDU_WORDS = new Set([
  'kya', 'kaya', 'kia', 'kiya', 'hai', 'ha', 'he', 'hy', 'hain', 'hen',
  'mujhe', 'mujhay', 'mujy', 'mjhe', 'aap', 'ap', 'tum', 'mera', 'mara',
  'mra', 'meray', 'meri', 'mere', 'kitne', 'kitny', 'kitna', 'kitni',
  'bata', 'batao', 'btao', 'batayein', 'batain', 'sakte', 'sakti', 'sakta',
  'nahi', 'nahin', 'behen', 'bhai', 'assalam', 'walaikum', 'chahiye',
  'chahye', 'chaiye', 'chahia', 'maloom', 'malum', 'karni', 'karna',
  'krna', 'karo', 'karon', 'pooch', 'poch', 'raha', 'rahi', 'rahe',
  'kahan', 'kaha', 'kaise', 'kaisa', 'kaisay', 'kab', 'kyun', 'kyon',
  'qeemat', 'qimat', 'keemat', 'bhej', 'dein', 'den', 'kar', 'karke',
  'wala', 'wali', 'baji', 'shukriya', 'meharbani', 'ji', 'haan', 'han',
  'acha', 'accha', 'theek', 'thik', 'naam', 'nam', 'ma', 'ho', 'hon',
  'hu', 'hun', 'hota', 'hoti', 'hoga', 'hogi', 'gaya', 'gayi', 'diya',
  'liya', 'kiya', 'karenge', 'karunga', 'milega', 'milegi', 'ayega',
  'shehar', 'ghar', 'dukaan', 'dukan', 'paise', 'paisa', 'rupay',
]);

function isRomanUrdu(text) {
  const words = String(text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/);
  return words.some((w) => ROMAN_URDU_WORDS.has(w));
}

// Words that can never be a person's name in an introduction match
// (guards "mera naam kya hai" from extracting "kya" as a name).
const NAME_STOPWORDS = new Set([
  'kya', 'kaya', 'kia', 'kiya', 'hai', 'ha', 'he', 'hy', 'what', 'is',
  'bata', 'batao', 'btao', 'batayein', 'product', 'order', 'price',
]);

function cleanName(raw) {
  const words = String(raw || '').trim().split(/\s+/).filter(Boolean).slice(0, 4);
  if (!words.length) return null;
  if (words.some((w) => NAME_STOPWORDS.has(w.toLowerCase()))) return null;
  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

// Extract a clearly-stated customer name from one message, or null.
// "Mera naam Abdul Rauf hai" / "Mara name Abdul rauf ha" / "My name is Ali"
function extractName(text) {
  const s = String(text || '');
  let m = s.match(/(?:mera|mara|mra|meray)\s+(?:naam|nam|name)\s+([A-Za-z][A-Za-z' -]*?)\s+(?:hai|ha|he|hy)\b/i);
  if (m) return cleanName(m[1]);
  m = s.match(/\bmy name is\s+([A-Za-z][A-Za-z' -]*?)(?:[.!?,]|$)/i);
  if (m) return cleanName(m[1]);
  return null;
}

function findNameInHistory(history) {
  const entries = Array.isArray(history) ? history : [];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const entry = entries[i];
    if (!entry || typeof entry !== 'object') continue;
    // Only trust the customer's own words, never an assistant echo.
    if (entry.role && String(entry.role).toLowerCase() !== 'user') continue;
    const name = extractName(entry.text || entry.content || '');
    if (name) return name;
  }
  return null;
}

function isNameQuestion(t) {
  return /(?:mera|mara|mra|meray)\s+(?:naam|nam|name)\s+(?:kya|kaya|kia|kiya)\b/.test(t)
    || /(?:mera|mara|mra|meray)\s+(?:naam|nam|name)\s+(?:bata|batao|btao|batayein)\b/.test(t)
    || /\bwhat(?:'s| is) my name\b/.test(t);
}

// First-reply greeting with the dukaan's name, shopkeeper style. Only on
// the first message of a conversation (empty history) and only when the
// seller set a business name — never repeated every message.
function greetingPrefix(identity, urdu) {
  const businessName = String(identity?.businessName || '').trim();
  const sellerName = String(identity?.sellerName || '').trim();
  if (!businessName && !sellerName) return '';
  if (urdu) {
    if (businessName && sellerName) return `Assalam o Alaikum! ${businessName} mein khush aamdeed 😊 Main ${sellerName} ki taraf se hazir hoon. `;
    if (businessName) return `Assalam o Alaikum! ${businessName} mein khush aamdeed 😊 `;
    return `Assalam o Alaikum! Main ${sellerName} ki taraf se hazir hoon. `;
  }
  if (businessName && sellerName) return `Assalam o Alaikum! Welcome to ${businessName} 😊 I'm here on behalf of ${sellerName}. `;
  if (businessName) return `Assalam o Alaikum! Welcome to ${businessName} 😊 `;
  return `Assalam o Alaikum! I'm here on behalf of ${sellerName}. `;
}

function fallbackReply(text, history = [], identity = {}) {
  const t = String(text || '').toLowerCase();
  const urdu = isRomanUrdu(t);
  const hasOrderNumber = /wa-\d{4,}/i.test(t);
  const firstReply = !Array.isArray(history) || history.length === 0;
  const greet = firstReply ? greetingPrefix(identity, urdu) : '';

  // Customer explicitly asks to be addressed as Baji.
  if (/\bbaji\b/.test(t) && /(bula|keh|kah|call|address)/.test(t)) {
    return urdu
      ? 'Ji Baji, bilkul — aap ko Baji keh kar hi bulayenge. Batayein Baji, main aap ki kya madad karun?'
      : 'Of course, Baji — I will address you as Baji. Please tell me, how can I help you?';
  }

  // "Mera naam kya hai?" — answer deterministically from history so it
  // works even when the AI provider is unavailable.
  if (isNameQuestion(t)) {
    const name = findNameInHistory(history);
    if (name) {
      return urdu
        ? `Ji, aap ka naam ${name} hai.`
        : `Your name is ${name}.`;
    }
    return urdu
      ? 'Aap ne abhi tak apna naam nahi bataya. Aap ka naam kya hai?'
      : "You haven't told me your name yet. What is your name?";
  }

  // Order status without an order number: ask for it instead of dead-ending.
  if (/\border\b/.test(t) && /(status|kahan|kaha|maloom|malum|track|pohanch|kab milega|kab ayega)/.test(t) && !hasOrderNumber) {
    return greet + (urdu
      ? 'Ji, abhi check kar deta hoon. Bas apna order number bhej dein (masalan WA-123456) 🙏'
      : 'Sure, let me check right away. Just share your order number (for example WA-123456) 🙏');
  }

  // Delivery charges unknown: never invent an amount; ask city + confirm.
  if (/delivery/.test(t) && /(charge|charges|fee|kitne|kitny|kitna|cost)/.test(t)) {
    return greet + (urdu
      ? 'Delivery charges shehar par hain. Aap kis shehar se hain? Confirm karke sahi charges bata deta hoon, andaza nahi lagaunga 😊'
      : 'Delivery charges depend on your city. Which city are you in? I will confirm the exact charges — no guessing 😊');
  }

  // Generic product price: ask which product instead of dead-ending.
  if (/(price|qeemat|qimat|keemat|rate)/.test(t) && /\bproduct\b/.test(t)) {
    return greet + (urdu
      ? 'Ji zaroor 😊 Konsay product ki price chahiye? Naam ya photo bhej dein, sahi rate bata deta hoon.'
      : 'Sure 😊 Which product do you need the price for? Share the name or a photo and I will confirm the exact rate.');
  }

  // Clear name introduction with no other intent above: acknowledge warmly
  // by name instead of the generic dead-end.
  const introduced = extractName(text);
  if (introduced) {
    if (greet) {
      return greet + (urdu ? `Batayein ${introduced}, kya madad karun?` : `How can I help you, ${introduced}?`);
    }
    return urdu
      ? `Khush aamdeed, ${introduced}! Batayein, kya madad karun?`
      : `Welcome, ${introduced}! How can I help you?`;
  }

  // Generic fallback, language-matched, human andaaz (no call-centre line).
  if (greet) {
    return greet + (urdu ? 'Batayein, kya madad karun?' : 'How can I help you?');
  }
  return urdu
    ? 'Shukriya message ke liye! Ye baat confirm karke jald jawab deta hoon 🙏'
    : 'Thanks for messaging! Let me confirm this and get back to you shortly 🙏';
}

module.exports = { fallbackReply, isRomanUrdu, extractName, findNameInHistory, greetingPrefix };
