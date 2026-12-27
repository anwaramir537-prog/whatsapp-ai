// Spoken-version helpers for voice notes (Nasir, 2026-12-17).
// The voice must NOT read the text reply word-for-word: it speaks a short
// paraphrase in its own words. These pure helpers build the rewrite prompt
// and guard the result so a paraphrase can never change a price/amount —
// on any mismatch the caller falls back to the old verbatim path.

const URDU_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

function normalizeDigits(text) {
  return String(text || '').replace(/[۰-۹]/g, (d) => String(URDU_DIGITS.indexOf(d)));
}

// Numbers that must survive paraphrasing exactly: prices, amounts, counts,
// days, percentages. Phone numbers (10+ digits) and order numbers
// (WA-123456) are excluded — the voice says those are in the message
// instead of reading them digit-by-digit.
function extractAmounts(text) {
  let t = normalizeDigits(text);
  t = t.replace(/WA-\d+/gi, ' ');
  t = t.replace(/https?:\/\/\S+|www\.\S+/gi, ' ');
  const amounts = [];
  const re = /\d[\d,]*(?:\.\d+)?/g;
  let m;
  while ((m = re.exec(t)) !== null) {
    const raw = m[0].replace(/,/g, '');
    if (raw.replace('.', '').length >= 10) continue; // phone-like
    const val = parseFloat(raw);
    if (Number.isFinite(val)) amounts.push(val);
  }
  return amounts.concat(parseUrduNumberWords(t));
}

function extractDigitTokens(text) {
  const t = normalizeDigits(text).replace(/WA-\d+/gi, ' ');
  return (t.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((s) => parseFloat(s.replace(/,/g, '')));
}

// Urdu number words (script) the paraphrase uses for amounts,
// e.g. نو سو ننانوے = 999, سات = 7, ایک ہزار = 1000.
const URDU_UNITS = {
  'صفر': 0, 'ایک': 1, 'دو': 2, 'تین': 3, 'چار': 4, 'پانچ': 5, 'چھ': 6, 'چھے': 6,
  'سات': 7, 'آٹھ': 8, 'نو': 9, 'دس': 10, 'گیارہ': 11, 'بارہ': 12, 'تیرہ': 13,
  'چودہ': 14, 'پندرہ': 15, 'سولہ': 16, 'سترہ': 17, 'اٹھارہ': 18, 'انیس': 19,
  'بیس': 20, 'اکیس': 21, 'بائیس': 22, 'تئیس': 23, 'چوبیس': 24, 'پچیس': 25,
  'چھبیس': 26, 'ستائیس': 27, 'اٹھائیس': 28, 'انتیس': 29, 'تیس': 30,
  'اکتیس': 31, 'بتیس': 32, 'تینتیس': 33, 'چونتیس': 34, 'پینتیس': 35,
  'چھتیس': 36, 'سینتیس': 37, 'اڑتیس': 38, 'انتالیس': 39, 'چالیس': 40,
  'اکتالیس': 41, 'بیالیس': 42, 'تینتالیس': 43, 'چوالیس': 44, 'پینتالیس': 45,
  'چھیالیس': 46, 'سینتالیس': 47, 'اڑتالیس': 48, 'انچاس': 49, 'پچاس': 50,
  'اکاون': 51, 'باون': 52, 'ترپن': 53, 'چون': 54, 'پچپن': 55, 'چھپن': 56,
  'ستاون': 57, 'اٹھاون': 58, 'انسٹھ': 59, 'ساٹھ': 60, 'اکسٹھ': 61, 'باسٹھ': 62,
  'ترسٹھ': 63, 'چونسٹھ': 64, 'پینسٹھ': 65, 'چھیاسٹھ': 66, 'سڑسٹھ': 67,
  'اڑسٹھ': 68, 'انہتر': 69, 'ستر': 70, 'اکہتر': 71, 'بہتر': 72, 'تہتر': 73,
  'چوہتر': 74, 'پچھتر': 75, 'چھہتر': 76, 'ستتر': 77, 'اٹھہتر': 78, 'اناسی': 79,
  'اسی': 80, 'اکاسی': 81, 'بیاسی': 82, 'تراسی': 83, 'چوراسی': 84, 'پچاسی': 85,
  'چھیاسی': 86, 'ستاسی': 87, 'اٹھاسی': 88, 'نواسی': 89, 'نوے': 90,
  'اکانوے': 91, 'بانوے': 92, 'ترانوے': 93, 'چورانوے': 94, 'پچانوے': 95,
  'چھیانوے': 96, 'ستانوے': 97, 'اٹھانوے': 98, 'ننانوے': 99,
};
const URDU_SCALES = { 'سو': 100, 'ہزار': 1000, 'لاکھ': 100000, 'کروڑ': 10000000 };

// Parse Urdu-script number-word sequences into values.
// "نو سو ننانوے" -> [999]; "سات دن" -> [7]; "ایک ہزار پانچ سو" -> [1500].
function parseUrduNumberWords(text) {
  const words = String(text || '').replace(/[۔،؟!.,:;()"]/g, ' ').split(/\s+/).filter(Boolean);
  const values = [];
  let total = 0;   // completed big-scale part (ہزار / لاکھ / کروڑ)
  let segment = 0; // current under-1000 part
  let inNumber = false;
  const flush = () => { if (inNumber) values.push(total + segment); total = 0; segment = 0; inNumber = false; };
  for (const w of words) {
    if (Object.prototype.hasOwnProperty.call(URDU_UNITS, w)) {
      segment += URDU_UNITS[w];
      inNumber = true;
    } else if (Object.prototype.hasOwnProperty.call(URDU_SCALES, w)) {
      const scale = URDU_SCALES[w];
      if (scale === 100) {
        segment = (segment === 0 ? 1 : segment) * 100;
      } else {
        total += (segment === 0 ? 1 : segment) * scale;
        segment = 0;
      }
      inNumber = true;
    } else if (w === 'اور' && inNumber) {
      continue; // "ایک ہزار اور پانچ سو" style
    } else {
      flush();
    }
  }
  flush();
  return values;
}

// Guard: every amount in the original must appear in the spoken version
// (as digits or Urdu number words), and the spoken version must not
// introduce a new amount of 100+ or any digit amount not in the original.
// Small extra number words (<100, e.g. ایک as an article) are tolerated.
function spokenAmountsMatch(original, spoken) {
  const origAmounts = extractAmounts(original);
  const spokenDigits = extractDigitTokens(spoken);
  const spokenWords = parseUrduNumberWords(spoken);
  const spokenValues = [...spokenDigits, ...spokenWords];

  for (const d of spokenDigits) {
    if (!origAmounts.includes(d)) return false;
  }
  for (const v of spokenWords) {
    if (v >= 100 && !origAmounts.includes(v)) return false;
  }
  for (const a of origAmounts) {
    if (!spokenValues.includes(a)) return false;
  }
  return true;
}

// Deterministic strip BEFORE any AI step (Nasir listening test 2026-12-17:
// voice read 03115276781 wrong in Urdu). Prompt rules alone are not enough —
// the paraphrase could disobey and the verbatim fallback kept numbers
// exactly. Phone numbers, links and order numbers are replaced with a
// spoken-safe Urdu phrase; prices/amounts stay untouched.
const PHONE_RE = /(?:\+?92|0)[\s-]?3\d{2}[\s-]?\d{7}\b/g;
const LONG_DIGITS_RE = /\b\d[\d\s-]{8,}\d\b/g;

function sanitizeForSpeech(text) {
  let t = String(text || '');
  t = t.replace(/https?:\/\/\S+|www\.\S+|wa\.me\/\S+/gi, ' لنک پیغام میں بھیج دیا ہے ');
  t = t.replace(/WA-\d+/gi, ' آرڈر نمبر پیغام میں بھیج دیا ہے ');
  t = t.replace(PHONE_RE, ' نمبر پیغام میں بھیج دیا ہے ');
  t = t.replace(LONG_DIGITS_RE, (m) => (m.replace(/\D/g, '').length >= 10 ? ' نمبر پیغام میں بھیج دیا ہے ' : m));
  t = t.replace(/\s+/g, ' ').trim();
  // Avoid repeating the same phrase back-to-back.
  t = t.replace(/(نمبر پیغام میں بھیج دیا ہے)(\s+\1)+/g, '$1');
  t = t.replace(/(لنک پیغام میں بھیج دیا ہے)(\s+\1)+/g, '$1');
  // Price/number alfaaz mein — digits voice ghalat parhti hai.
  t = amountsToUrduWords(t);
  return t;
}

function containsPhoneLike(text) {
  const t = normalizeDigits(text);
  if (/(?:\+?92|0)[\s-]?3\d{2}[\s-]?\d{7}\b/.test(t)) return true;
  if (/WA-\d+/i.test(t)) return true;
  const runs = t.match(/\d[\d\s-]{8,}\d/g) || [];
  return runs.some((m) => m.replace(/\D/g, '').length >= 10);
}

function buildSpokenMessages(text) {
  return [
    {
      role: 'system',
      content:
        'You rewrite a WhatsApp shop reply into a SHORT spoken version for a voice note, in natural Pakistani Urdu, written in Urdu script. ' +
        'Speak in your own words like a shopkeeper talking — do NOT read the original word-for-word. ' +
        'Rules: 1 to 2 short sentences, maximum 40 words, simple common everyday words. Use a natural English+Urdu mix like a Pakistani shopkeeper talks: keep common English words in English letters (order, confirm, delivery, price, WhatsApp, Wrap AI) and write the Urdu part in Urdu script. Same facts only — never change or invent any price, amount, date, quantity or order number. ' +
        'Write every price and number as Urdu words (for example Rs. 999 becomes نو سو ننانوے روپے, 7 days becomes سات دن). ' +
        'Never read a website link or phone number aloud; instead say the link or number has been sent in the message (لنک پیغام میں بھیج دیا ہے). ' +
        'No emojis, no markdown, no lists, no headings. Use proper Urdu punctuation (۔ ، ؟) so pauses sound natural. Keep a greeting only if the original has one. ' +
        'Use the word باجی only if the original uses it. Keep brand names as they are. ' +
        'Output ONLY the spoken Urdu text, nothing else. NEVER use Hindi or Devanagari script — Pakistani Urdu script only.',
    },
    { role: 'user', content: String(text || '') },
  ];
}

// A usable spoken version: non-empty, short, Urdu script (for correct
// pronunciation), and amounts unchanged.
function isUsableSpoken(original, spoken) {
  const s = String(spoken || '').trim();
  if (!s) return false;
  if (s.length > 600) return false;
  if (s.split(/\s+/).length > 55) return false;
  if (containsPhoneLike(s)) return false;
  if (!/[؀-ۿ]/.test(s)) return false;
  // Devanagari/Hindi kabhi nahi (2026-12-28 voice garbled Hindi ayi).
  if (/[\u0900-\u097F]/.test(s)) return false;
  if (/https?:\/\/|www\./i.test(s)) return false;
  return spokenAmountsMatch(original, s);
}


// Number ko Urdu alfaaz mein badlo taake voice price sahi parhe
// (Nasir 2026-12-18: 4500 ghalat parha jata tha, hansi aati thi).
// 4500 -> چار ہزار پانچ سو ; 999 -> نو سو ننانوے ; 125000 -> ایک لاکھ پچیس ہزار
const URDU_WORD_BY_VALUE = {};
for (const [word, val] of Object.entries(URDU_UNITS)) {
  if (!(val in URDU_WORD_BY_VALUE)) URDU_WORD_BY_VALUE[val] = word;
}
function under1000ToUrdu(n) {
  const parts = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds) parts.push(`${URDU_WORD_BY_VALUE[hundreds]} سو`);
  if (rest) parts.push(URDU_WORD_BY_VALUE[rest]);
  return parts.join(' ');
}
function numberToUrduWords(num) {
  let n = Math.round(Number(num));
  if (!Number.isFinite(n) || n < 0) return String(num);
  if (n === 0) return URDU_WORD_BY_VALUE[0];
  const parts = [];
  const crore = Math.floor(n / 10000000); n %= 10000000;
  const lakh = Math.floor(n / 100000); n %= 100000;
  const hazar = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${under1000ToUrdu(crore)} کروڑ`);
  if (lakh) parts.push(`${under1000ToUrdu(lakh)} لاکھ`);
  if (hazar) parts.push(`${under1000ToUrdu(hazar)} ہزار`);
  if (n) parts.push(under1000ToUrdu(n));
  return parts.join(' ');
}

// Prices/amounts digits mein voice ko kabhi na do: Rs. 4500 -> چار ہزار
// پانچ سو روپے, aur baqi bare numbers bhi alfaaz mein. Chhoti quantity
// (1, 2 piece) bhi alfaaz mein theek parhi jati hai.
function amountsToUrduWords(text) {
  let t = normalizeDigits(text);
  t = t.replace(/\b(?:Rs\.?|PKR|rupees?)\s*([\d,]+(?:\.\d+)?)/gi,
    (m, amt) => `${numberToUrduWords(parseFloat(amt.replace(/,/g, '')))} روپے`);
  t = t.replace(/([\d,]+(?:\.\d+)?)\s*(?:Rs\.?|PKR|rupees?|روپے)/gi,
    (m, amt) => `${numberToUrduWords(parseFloat(amt.replace(/,/g, '')))} روپے`);
  t = t.replace(/\b\d[\d,]*(?:\.\d+)?\b/g, (m) => {
    const val = parseFloat(m.replace(/,/g, ''));
    return Number.isFinite(val) ? numberToUrduWords(val) : m;
  });
  return t;
}

module.exports = {
  extractAmounts,
  extractDigitTokens,
  parseUrduNumberWords,
  spokenAmountsMatch,
  buildSpokenMessages,
  isUsableSpoken,
  sanitizeForSpeech,
  containsPhoneLike,
  numberToUrduWords,
  amountsToUrduWords,
};
