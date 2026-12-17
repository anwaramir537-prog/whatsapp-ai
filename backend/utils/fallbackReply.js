// Fallback reply when no FAQ matches and AI is off/unavailable.
// Rules: match the customer's language (Roman Urdu in -> Roman Urdu out),
// ask a clarifying question when the intent is clear, never invent
// prices/charges, and use "Baji" only when the customer asks for it.

const ROMAN_URDU_WORDS = new Set([
  'kya', 'hai', 'hain', 'mujhe', 'aap', 'mera', 'meri', 'mere', 'kitne',
  'kitna', 'kitni', 'bata', 'batayein', 'sakte', 'sakti', 'nahi', 'behen',
  'bhai', 'assalam', 'walaikum', 'chahiye', 'maloom', 'karni', 'karna',
  'pooch', 'raha', 'rahi', 'rahe', 'kahan', 'kaise', 'kab', 'kyun',
  'qeemat', 'bhej', 'dein', 'kar', 'karke', 'wala', 'wali', 'baji',
  'shukriya', 'meharbani', 'ji', 'haan', 'acha', 'theek',
]);

function isRomanUrdu(text) {
  const words = String(text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/);
  return words.some((w) => ROMAN_URDU_WORDS.has(w));
}

function fallbackReply(text) {
  const t = String(text || '').toLowerCase();
  const urdu = isRomanUrdu(t);
  const hasOrderNumber = /wa-\d{4,}/i.test(t);

  // Customer explicitly asks to be addressed as Baji.
  if (/\bbaji\b/.test(t) && /(bula|keh|kah|call|address)/.test(t)) {
    return urdu
      ? 'Ji Baji, bilkul — aap ko Baji keh kar hi bulayenge. Batayein Baji, main aap ki kya madad karun?'
      : 'Of course, Baji — I will address you as Baji. Please tell me, how can I help you?';
  }

  // Order status without an order number: ask for it instead of dead-ending.
  if (/\border\b/.test(t) && /(status|kahan|maloom|track|pohanch|kab milega|kab ayega)/.test(t) && !hasOrderNumber) {
    return urdu
      ? 'Ji, zaroor check kar deta hoon. Aap apna order number bhej dein (masalan WA-123456), main foran status bata dunga.'
      : 'Sure, I can check that. Please share your order number (for example WA-123456) and I will confirm the status right away.';
  }

  // Delivery charges unknown: never invent an amount; ask city + confirm.
  if (/delivery/.test(t) && /(charge|charges|fee|kitne|kitna|cost)/.test(t)) {
    return urdu
      ? 'Delivery charges shehar ke hisaab se hote hain. Aap apna shehar bata dein, main team se confirm karke sahi charges bata deta hoon — andazay se koi amount nahi bataunga.'
      : 'Delivery charges depend on your city. Please share your city and I will confirm the exact charges with the team — I will not guess an amount.';
  }

  // Generic product price: ask which product instead of dead-ending.
  if (/(price|qeemat|rate)/.test(t) && /\bproduct\b/.test(t)) {
    return urdu
      ? 'Ji, zaroor. Aap kis product ki price maloom karna chahte hain? Product ka naam ya photo bhej dein, main sahi price confirm karke bata deta hoon.'
      : 'Sure. Which product would you like the price for? Please share the product name or a photo and I will confirm the exact price.';
  }

  // Generic fallback, language-matched.
  return urdu
    ? 'Shukriya! Aap ka message mil gaya hai. Team jald confirm karke aap ko jawab degi.'
    : 'Thanks for your message. Our team will get back to you shortly.';
}

module.exports = { fallbackReply, isRomanUrdu };
