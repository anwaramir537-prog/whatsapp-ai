// Payment Screenshot Check — pure logic (Nasir, 2026-12-17).
// No DB, no network here — paymentProofFlow.js is the adapter that loads
// context, downloads the image, calls vision, saves and alerts.
//
// Safety rules baked in:
// - The bot NEVER confirms a payment. It only acknowledges, notes the
//   screenshot and alerts the seller; confirm/reject is the seller's
//   dashboard decision.
// - Amount/sender are only ever what vision read (or what the customer
//   wrote in the caption, labelled as such). Nothing is guessed.

const PAYMENT_WORDS =
  /\b(payment|paid|pay kar|pay kr|jazzcash|jazz cash|sadapay|sada pay|easypaisa|easy paisa|raast|screenshot|screen shot|paisay bhej|paise bhej|paisay de|paise de|amount bhej|transfer kar|transfer kr|bhej diye|bhej diya|bhej di|advance bhej|receipt)\b|ادائیگی|پیمنٹ/i;

// Caption jo saaf product/price ka sawal ho — aisi tasveer product ki hai,
// payment proof nahi, chahe order flow chal raha ho.
const PRODUCT_QUESTION =
  /\b(price|qeemat|rate|kitne ka|kitnay ka|ye wala|yeh wala|is ki|iski|available|stock|color|colour|size|design)\b/i;

function hasPaymentWords(text) {
  return PAYMENT_WORDS.test(String(text || ''));
}

// Faisla: ye image payment proof lagti hai ya nahi?
// - caption ya haal ki baat-cheet mein payment ka zikr -> proof
// - order flow chal raha hai / haal mein order hua hai aur caption
//   product-sawal nahi hai -> proof (customer aksar bina caption
//   screenshot bhej deta hai)
// - warna aam tasveer -> proof nahi, purana flow chale ga
function isPaymentProofIntent({ caption = '', recentTexts = [], hasActiveOrder = false, hasRecentOrder = false } = {}) {
  const cap = String(caption || '').trim();
  if (hasPaymentWords(cap)) return { intent: true, reason: 'caption' };
  // Caption saaf product-sawal hai to tasveer product ki hai, chahe pehle
  // payment ki baat hui ho.
  if (PRODUCT_QUESTION.test(cap)) return { intent: false, reason: null };
  if ((recentTexts || []).some((t) => hasPaymentWords(t))) return { intent: true, reason: 'context' };
  if ((hasActiveOrder || hasRecentOrder) && !PRODUCT_QUESTION.test(cap)) {
    return { intent: true, reason: hasActiveOrder ? 'active_order' : 'recent_order' };
  }
  return { intent: false, reason: null };
}

// Caption/text se amount parhna (sirf vision fail hone par fallback, aur
// seller ko saaf bataya jata hai ke ye customer ka likha hua hai).
// Phone number (03xx...) aur order number (WA-123456) amount nahi bante.
function parseAmount(text) {
  const t = String(text || '');
  if (!t) return null;
  const patterns = [
    /(?:rs\.?|pkr|rupees?|rupay|rupaye)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|pkr|rupees?|rupay|rupaye|\/-)/i,
    /\b([\d]{1,3}(?:,\d{3})+(?:\.\d{1,2})?)\b/, // 2,500 jaisi comma wali raqam
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (!m) continue;
    const n = Number(String(m[1]).replace(/,/g, ''));
    if (Number.isFinite(n) && n > 0 && n <= 10000000) return n;
  }
  return null;
}

const VISION_PROMPT = [
  'Ye ek payment screenshot ho sakta hai (JazzCash, SadaPay, Easypaisa ya bank app).',
  'Screenshot mein jo amount transfer hua hai aur bhejne wale (sender) ka naam parho.',
  'Sirf JSON jawab do, koi aur text nahi:',
  '{"isPaymentScreenshot": true/false, "amount": number ya null, "senderName": "naam" ya null}',
  'Agar amount ya naam saaf parha na jaye to null likho — andaza bilkul na lagao.',
].join('\n');

// Vision ke jawab ko mehfooz tareeqe se parhna. Kuch bhi garbar ho to
// amount/sender null — flow phir bhi chalta hai, seller khud check karega.
function parseVisionResult(raw) {
  const empty = { amountDetected: null, senderNameDetected: null, isPaymentScreenshot: null };
  if (!raw) return empty;
  let obj = raw;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/```(?:json)?/gi, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start < 0 || end <= start) return empty;
    try {
      obj = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return empty;
    }
  }
  if (!obj || typeof obj !== 'object') return empty;

  let amount = null;
  if (typeof obj.amount === 'number') {
    if (Number.isFinite(obj.amount) && obj.amount > 0 && obj.amount <= 10000000) amount = obj.amount;
  } else if (typeof obj.amount === 'string' && obj.amount.trim()) {
    const n = Number(obj.amount.replace(/,/g, '').replace(/(?:rs\.?|pkr)/gi, '').trim());
    if (Number.isFinite(n) && n > 0 && n <= 10000000) amount = n;
  }

  let sender = null;
  if (typeof obj.senderName === 'string') {
    const s = obj.senderName.trim().slice(0, 80);
    if (s && !/^(null|unknown|n\/?a|none|-)$/i.test(s)) sender = s;
  }

  return {
    amountDetected: amount,
    senderNameDetected: sender,
    isPaymentScreenshot: typeof obj.isPaymentScreenshot === 'boolean' ? obj.isPaymentScreenshot : null,
  };
}

// Customer ko garam-joshi wala jawab. Payment confirm hone ka dawa
// KABHI nahi — team/seller check karke batayega.
function ackReply() {
  return 'Bohat shukriya! Aap ka payment screenshot mil gaya hai, main ne note kar liya hai. Hamari team check karke jald hi aap ko confirm kar degi. Thora sa intezar kar lein, shukriya!';
}

// Seller alert ki wajah (existing alertSeller mechanism ke zariye jati hai).
function sellerAlertReason({ amountDetected = null, amountSource = null, senderNameDetected = null, orderNumber = '' } = {}) {
  const parts = ['Customer ne payment ka screenshot bheja hai.'];
  if (orderNumber) parts.push(`Order: ${orderNumber}.`);
  if (amountDetected && amountSource === 'vision') {
    parts.push(`Screenshot se amount parha gaya: Rs. ${Number(amountDetected).toLocaleString('en-PK')}${senderNameDetected ? `, bhejne wala: ${senderNameDetected}` : ''} — confirm aap khud karein, bot ne payment confirm nahi ki.`);
  } else if (amountDetected && amountSource === 'caption') {
    parts.push(`Customer ne caption mein Rs. ${Number(amountDetected).toLocaleString('en-PK')} likha hai, lekin screenshot se amount parha nahi gaya, screenshot check karein.`);
  } else {
    parts.push('amount parha nahi gaya, screenshot check karein.');
  }
  parts.push('Dashboard ke Orders tab mein Confirm/Reject karein.');
  return parts.join(' ');
}

module.exports = {
  hasPaymentWords,
  isPaymentProofIntent,
  parseAmount,
  parseVisionResult,
  VISION_PROMPT,
  ackReply,
  sellerAlertReason,
};
