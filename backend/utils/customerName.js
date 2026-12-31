// Customer ka naam + izzat wala address (Nasir 2026-12-28).
// Naam se andaza hamesha pakka nahi hota: mashhoor naam par bhai/sister,
// ambiguous/unknown par neutral (sirf naam), customer ki correction
// sab par bhaari. Voice/photo/number se kabhi andaza nahi.
const MALE = new Set(('wahab abdul muhammad mohammad ahmed ali hassan husain hussain usman umar bilal hamza saad fahad imran kamran shahid rashid naveed asif tariq khalid sajid arslan danish faisal junaid shoaib zeeshan awais ahsan irfan noman adnan rizwan salman haroon talha zubair yasir amir anwar rauf nasir shakeel waqas atif naveed shahzad babar akram aslam iqbal javed parvez riaz afzal hanif latif majeed saleem karim rahim aziz hafeez siddique farooq mansoor maqbool').split(' '));
const FEMALE = new Set(('nadia ayesha fatima maryam zainab amna hira sana iqra mahnoor areeba kinza laiba manahil ramsha sadia shazia farzana nasreen shamim rubina kiran seema tehmina uzma bushra ruksana shabana fozia samina anila naila rabia hina mehwish sidra anum fiza aleena maham wajiha tania sumaira asma najma parveen khatoon bibi begum shaista farhat nighat ishrat kausar').split(' '));
// Dono taraf chalne wale / ghair-wazeh naam: neutral hi rakho.
const AMBIGUOUS = new Set(('noor iman arman aman gul chand shams qamar aftab').split(' '));

// Salam/greeting kabhi naam nahi: customer ne "Hi" likha, naam
// poochha ja chuka tha, to "Hi" customerName save ho gaya aur bot
// har jawab "Ji Hi" se shuru karne laga; asal naam "Wahab" phir
// capture hi nahi hua kyun ke naam mojood samjha gaya
// (2026-12-29 retest). Ye alfaaz naam ke tor par hamesha reject.
const NON_NAMES = new Set(('hi hello hey salam assalamualaikum assalamu alaikum walaikum assalam aoa ok okay ji haan han nahi nahin theek thik shukriya thanks thank please plz yes no g acha achha bilkul sahi wahabhai').split(' '));
function isValidCustomerName(raw) {
  const clean = cleanName(raw);
  if (!clean) return false;
  return !clean.toLowerCase().split(' ').every((w) => NON_NAMES.has(w));
}

function cleanName(raw) {
  const words = String(raw || '').replace(/[^\p{L}\s'-]/gu, ' ').split(/\s+/).filter(Boolean)
    .filter((w) => !/^(bhai|sister|behen|ji|sir|madam|mr|mrs|miss|hai|hoon|hun|hu)$/i.test(w));
  if (!words.length || words.length > 3) return '';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

// "mera naam Wahab hai" / "main Nadia hoon" / "I am Ali" / naam poochne
// ke jawab mein akela naam (asked=true).
function extractCustomerName(text, { asked = false } = {}) {
  const t = String(text || '').trim();
  const m = t.match(/(?:mera naam|my name is|i am|i'm|main|mein)\s+([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*)?)\s*(?:hai|hoon|hun|hu)?[.!]?$/iu)
    || t.match(/(?:mera naam|my name is)\s+([\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*)?)/iu);
  if (m) {
    const name = cleanName(m[1]);
    // Explicit introductions still pass the same greeting/acknowledgement
    // blacklist as a one-word answer; "mera naam Hi hai" is not a name.
    if (name && isValidCustomerName(name) && !/^(Theek|Thik|Fine|Ok|Okay|Busy|Hazir)$/i.test(name)) return name;
    return '';
  }
  if (asked && /^[\p{L}][\p{L}'-]*(?:\s+[\p{L}][\p{L}'-]*)?$/u.test(t)) {
    const name = cleanName(t);
    return isValidCustomerName(name) ? name : '';
  }
  return '';
}

// Customer apni pasand bata de to wohi final: 'bhai' | 'sister' | 'neutral'
function extractAddressCorrection(text) {
  const t = String(text || '').toLowerCase();
  const asksNoBhai = /\b(don't|dont|do not|mat)\s+(call|kaho|kehna|bulao)?\s*(me\s+)?(bhai|brother)\b|\b(bhai|brother)\s+(mat|nahi|na)\b/;
  const asksNoSister = /\b(don't|dont|do not|mat)\s+(call|kaho|kehna|bulao)?\s*(me\s+)?(sister|behen)\b|\b(sister|behen)\s+(mat|nahi|na)\b/;
  const saysFemale = /\b(main|i am|i'm)\s+(larki|ladki|aurat|female|(?:a\s+)?woman|girl)\b/.test(t);
  const saysMale = /\b(main|i am|i'm)\s+(larka|ladka|mard|male|(?:a\s+)?man|boy)\b/.test(t);
  if ((asksNoBhai.test(t) && saysMale) || (asksNoSister.test(t) && saysFemale) || (saysFemale && saysMale)) return 'neutral';
  if (saysFemale || /\b(mujhe|please)\s+(sister|behen)\s+(kaho|kehna|bulao|call)\b/.test(t)) return 'sister';
  if (saysMale || /\b(mujhe|please)\s+(bhai|brother)\s+(kaho|kehna|bulao|call)\b/.test(t)) return 'bhai';
  if (asksNoBhai.test(t) || asksNoSister.test(t)) return 'neutral';
  if (/\b(naam se|sirf naam|bhai sister mat|koi bhai sister nahi|just my name|only my name)\b/.test(t)) return 'neutral';
  return '';
}

function addressFor(name, pref = '') {
  if (!isValidCustomerName(name)) return '';
  const clean = cleanName(name);
  if (!clean) return '';
  const first = clean.split(' ')[0];
  if (pref === 'bhai') return `${first} bhai`;
  if (pref === 'sister') return `${first} sister`;
  if (pref === 'neutral') return first;
  const key = first.toLowerCase();
  if (AMBIGUOUS.has(key)) return first;
  if (MALE.has(key)) return `${first} bhai`;
  if (FEMALE.has(key)) return `${first} sister`;
  return first; // unknown: neutral, guess nahi
}

// Human-first: jawab ki shuruaat mein izzat se pukaro, phir FAQ detail.
// Naam pehle se jawab mein ho to dobara nahi jodo.
function humanFirst(text, address) {
  const body = String(text || '').trim();
  if (!body || !address) return body;
  const first = address.split(' ')[0];
  if (new RegExp(`\\b${first}\\b`, 'i').test(body.slice(0, 60))) return body;
  if (/^ji[,!]?\s/i.test(body)) return body.replace(/^ji[,!]?\s/i, `Ji ${address}, `);
  return `Ji ${address}, ${body.charAt(0).toLowerCase()}${body.slice(1)}`;
}

function todayPKT(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}

// Welcome naam wali line: naam na ho to roz ke pehle message par
// poochho (pehle sirf zindagi mein ek dafa tha — naam na mile to
// bot kabhi dobara nahi poochhta tha, Nasir 2026-12-29). Naam ho
// to izzat se pukaro, dobara kabhi na poochho.
function nameAskFor(claimed, today) {
  if (!claimed) return '';
  if (!isValidCustomerName(claimed.customerName)) {
    // Invalid legacy values (e.g. stored "Hi") must self-heal even if
    // nameAskedAt was written on the same day by an older code path.
    const askedDay = claimed.customerName ? '' : (claimed.nameAskedAt ? todayPKT(new Date(claimed.nameAskedAt)) : '');
    return askedDay !== today
      ? '\nWaise, aap ka naam kya hai? Taake main aap ko izzat se naam le kar bula sakoon 😊'
      : '';
  }
  const addr = addressFor(claimed.customerName, claimed.addressPref || '');
  return addr ? `\nKhush amdeed ${addr}!` : '';
}

// Purani chat recovery: customerName ghalat save ho gaya ho ("Hi")
 // lekin order flow mein asal naam mojood ho (orderState.name /
 // businessName = "Wahab") to wahi naam wapas lo — warna bot naam
 // bhoola rehta hai aur "Wahab bhai" kabhi nahi ata.
function recoverCustomerName(chatDoc) {
  if (!chatDoc) return '';
  if (isValidCustomerName(chatDoc.customerName)) return cleanName(chatDoc.customerName);
  const os = chatDoc.orderState || {};
  for (const cand of [os.name, os.businessName]) {
    if (cand && isValidCustomerName(cand) && cleanName(cand).split(' ').length <= 2) return cleanName(cand);
  }
  return '';
}

// Name-first gate: unknown name + not asked today => ask before answering,
// even for an existing same-day chat where welcome hook already fired
// (2026-12-29 05:40 retest: hook claimed earlier, name never asked).
function shouldAskNameFirst(chatDoc, today, now = Date.now()) {
  if (!chatDoc) return true;
  if (recoverCustomerName(chatDoc)) return false;
  if (chatDoc.customerName) return true; // ghalat stored naam (Hi) self-heal
  if (!chatDoc.nameAskedAt) return true;
  const askedMs = new Date(chatDoc.nameAskedAt).getTime();
  if (!askedMs || todayPKT(new Date(askedMs)) !== today) return true;
  // Aaj poochha tha lekin naam phir bhi nahi mila aur 30 minute se
  // zyada ho gaye (2026-12-29 06:01 retest: purani chat mein naam
  // kabhi dobara nahi poochha gaya) — ek dafa phir izzat se poochho,
  // asal sawal pending intent mein mehfooz rahega. 30 minute ke
  // andar dobara nahi, customer trap nahi hoga.
  return now - askedMs >= 30 * 60 * 1000;
}
module.exports = { extractCustomerName, extractAddressCorrection, addressFor, humanFirst, cleanName, isValidCustomerName, nameAskFor, todayPKT, recoverCustomerName, shouldAskNameFirst };
