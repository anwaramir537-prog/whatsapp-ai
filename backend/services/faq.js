const FAQ = require('../models/FAQ');

// Simple in-memory cache per user to reduce DB trips
const _faqCache = new Map(); // userId -> { items, loadedAt }
const DEFAULT_TTL_MS = 60_000; // 60s

// Roman Urdu spelling variants customers actually type (kaya/kya, ha/hai,
// karin/karein...). Normalizing them makes FAQ matching work on real chat
// spelling instead of only textbook spelling.
const SPELLING = {
  kaya: 'kya', kia: 'kya', kiya: 'kya',
  ha: 'hai', hain: 'hai', hay: 'hai', he: 'hai',
  karin: 'karein', karain: 'karein', karo: 'karein', karna: 'karein',
  chahya: 'chahiye', chaiye: 'chahiye', chahye: 'chahiye',
  kaisa: 'kaise', kainsa: 'kaise', kansa: 'kaise', kaisay: 'kaise', kesa: 'kaise', kese: 'kaise',
  bhejin: 'bhejein', bhaijain: 'bhejein', bhejo: 'bhejein',
  batain: 'batayein', batao: 'batayein', batayin: 'batayein',
  kitna: 'kitne', kitni: 'kitne',
  vedio: 'video', vido: 'video', vidio: 'video',
  qeemat: 'price', kimat: 'price', daam: 'price', rate: 'price',
  paisay: 'paise', paisa: 'paise',
  nahin: 'nahi', nai: 'nahi', nhi: 'nahi',
  mujha: 'mujhe', muja: 'mujhe',
  ap: 'aap', apko: 'aapko', apka: 'aapka', apki: 'aapki',
  // Website/service banwane wale jumle (2026-12-26 test: "College ke
  // liye banvani hai" par fallback aya, FAQ match nahi hua)
  banvani: 'banana', banwani: 'banana', banani: 'banana', banwana: 'banana',
  banvana: 'banana', banwa: 'banana', banva: 'banana', banado: 'banana',
  banadein: 'banana', banayein: 'banana', banegi: 'banana', banega: 'banana',
  web: 'website', site: 'website', websit: 'website',
  chahida: 'chahiye', lod: 'chahiye',
  dikhao: 'dikhayein', dikha: 'dikhayein', dikhayen: 'dikhayein',
  demo: 'demo', sample: 'demo',
  advance: 'advance', advanc: 'advance',
};

// Filler words jo har jumle mein hote hain — matching mein in ka koi
// wazan nahi, warna "ke liye hai" wale jumle asal keyword (college,
// restaurant) ko daba dete hain aur score threshold se neeche reh jata hai.
const STOPWORDS = new Set([
  'ke', 'ki', 'ka', 'ko', 'se', 'mein', 'me', 'par', 'per', 'liye', 'lia',
  'hai', 'hain', 'ho', 'hon', 'tha', 'thi', 'aur', 'bhi', 'to', 'tu',
  'ye', 'yeh', 'wo', 'woh', 'is', 'us', 'ek', 'aik', 'kya', 'kyun',
  'mujhe', 'aap', 'aapko', 'aapka', 'aapki', 'mera', 'meri', 'mere',
  'the', 'a', 'an', 'is', 'are', 'for', 'to', 'of', 'in', 'on', 'i', 'me',
  'my', 'you', 'your', 'please', 'bhai', 'ji', 'sir', 'madam',
]);

function meaningfulWords(text) {
  return normalize(text).split(' ').filter((w) => w && !STOPWORDS.has(w));
}

// Stored answer saaf karo: PDF/CSV import se "Jawab:" / "Sawal:" / "A:"
// prefix answer ke andar aa jata tha aur bot wohi customer ko bhej deta tha.
function cleanAnswer(answer) {
  return String(answer || '')
    .replace(/^\s*(jawab|sawal|answer|question|a|q)\s*[:\-]\s*/i, '')
    .trim();
}

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SPELLING[w] || w)
    .join(' ')
    .trim();
}

function jaccard(a, b) {
  const A = new Set(normalize(a).split(' '));
  const B = new Set(normalize(b).split(' '));
  const inter = new Set([...A].filter((x) => B.has(x))).size;
  const union = new Set([...A, ...B]).size;
  return union === 0 ? 0 : inter / union;
}

// Smart score: sirf Jaccard customer ke chhote jumle ko FAQ ke lambe
// sawal se match nahi kar pata ("College ke liye banvani hai" vs
// "College ki website ki price kya hai?" = 0.14). Asal keyword overlap
// (stopwords hata kar) dekho: customer ke meaningful words mein se
// kitne FAQ sawal mein hain, aur ulta bhi. Dono ka behtareen score lo.
function matchScore(query, question) {
  const qWords = meaningfulWords(query);
  const fWords = meaningfulWords(question);
  if (!qWords.length || !fWords.length) return jaccard(query, question);
  const Q = new Set(qWords);
  const F = new Set(fWords);
  const inter = [...Q].filter((x) => F.has(x)).length;
  if (!inter) return 0;
  const containment = inter / Math.min(Q.size, F.size);
  const coverage = inter / Q.size;
  // Ek hi keyword mile to score darmiyana rakho taake ghalat FAQ na uthe;
  // do ya zyada keyword milein to ye mazboot match hai.
  const keywordScore = inter >= 2 ? Math.max(containment, coverage) : coverage * 0.6;
  return Math.max(jaccard(query, question), keywordScore);
}

async function getFAQsFromDB(userId, limit = 1000) {
  const items = await FAQ.find({ userId }).limit(limit).lean();
  return Array.isArray(items) ? items : [];
}

async function getFAQsCached(userId, { ttlMs = DEFAULT_TTL_MS, limit = 1000 } = {}) {
  const id = String(userId);
  const now = Date.now();
  const cached = _faqCache.get(id);
  if (cached && now - cached.loadedAt < ttlMs) return cached.items;
  const items = await getFAQsFromDB(id, limit);
  _faqCache.set(id, { items, loadedAt: now });
  return items;
}

function invalidateFAQCache(userId) {
  _faqCache.delete(String(userId));
}

async function bestFAQMatch(userId, query, { threshold = 0.42, limit = 1, useCache = true } = {}) {
  try {
    const items = useCache ? await getFAQsCached(userId, { limit: 1000 }) : await getFAQsFromDB(userId, 500);
    let best = null;
    let score = 0;
    for (const it of items) {
      const s = matchScore(query, it.question);
      if (s > score) { score = s; best = it; }
    }
    if (best && score >= threshold) return { item: best, score };
    return null;
  } catch (e) {
    return null;
  }
}

async function upsertFAQs(userId, list) {
  if (!Array.isArray(list)) return 0;
  const ops = list
    .filter((x) => x.question && x.answer)
    .slice(0, 1000)
    .map((it) => ({ updateOne: {
      filter: { userId, question: it.question },
      update: { $set: { answer: it.answer } },
      upsert: true,
    }}));
  if (!ops.length) return 0;
  const res = await FAQ.bulkWrite(ops, { ordered: false });
  invalidateFAQCache(userId);
  return (res?.upsertedCount || 0) + (res?.modifiedCount || 0);
}

async function getFAQs(userId, limit = 50) {
  try {
    const FAQ = require('../models/FAQ');
    const items = await FAQ.find({ userId }).limit(limit).lean();
    return items;
  } catch {
    return [];
  }
}

module.exports = { bestFAQMatch, upsertFAQs, normalize, jaccard, matchScore, meaningfulWords, cleanAnswer, getFAQs, getFAQsCached, invalidateFAQCache };
