const FAQ = require('../models/FAQ');

// Simple in-memory cache per user to reduce DB trips
const _faqCache = new Map(); // userId -> { items, loadedAt, version }
// Har seller ka cache version: dataset badalte hi version bump, purani
// cache entry version mismatch par kabhi serve nahi hoti (TTL ka
// intezaar nahi). Doosre seller ka cache/version bilkul alag.
const _faqVersion = new Map();
function faqCacheVersion(userId) { return _faqVersion.get(String(userId)) || 0; }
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
  // Generic Urdu-script words customers type (any business category)
  'قیمت': 'price', 'ریٹ': 'price', 'ڈیلیوری': 'delivery',
  'آرڈر': 'order', 'ادائیگی': 'payment', 'شکریہ': 'shukriya',
  'چاہیے': 'chahiye', 'کتنے': 'kitne', 'کتنا': 'kitne',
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
  let out = String(answer || '')
    .replace(/^\s*(jawab|sawal|answer|question|a|q)\s*[:\-]\s*/i, '')
    .trim();
  // 90-char import truncation (2026-12-31 college retest): stored
  // answer "College website: Admission ki maloomat, courses (FSc, ICS."
  // customer ko adhoora gaya. Unbalanced '(' wala trailing hissa
  // kaat do, taake adhoora jumla kabhi verbatim na jaye.
  const opens = (out.match(/\(/g) || []).length;
  const closes = (out.match(/\)/g) || []).length;
  if (opens > closes) {
    out = out.slice(0, out.lastIndexOf('(')).trim().replace(/[,;:]$/, '');
    if (out && !/[.!?؟]$/.test(out)) out += '.';
  }
  return out;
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
  const inter = [...Q].filter((x) => [...F].some((y) => wordMatch(x, y))).length;
  if (!inter) return 0;
  const containment = inter / Math.min(Q.size, F.size);
  const coverage = inter / Q.size;
  // Ek hi keyword mile to score darmiyana rakho taake ghalat FAQ na uthe;
  // do ya zyada keyword milein to ye mazboot match hai.
  const keywordScore = inter >= 2 ? Math.max(containment, coverage) : coverage * 0.6;
  return Math.max(jaccard(query, question), keywordScore);
}


// Ek harf ki spelling ghalti (delivry/delivery, resturant/restaurant)
// exact match ko tor deti hai. Lambi words par edit-distance 1 ko
// match mano — ye kisi ek business ki vocabulary nahi, aam zabaan hai.
function editDistance1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
function wordMatch(a, b) {
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5 && editDistance1(a, b)) return true;
  // Urdu/Roman suffix farq: delivery/deliveries, order/orders
  if (a.length >= 5 && b.length >= 5 && (a.startsWith(b.slice(0, 5)) && b.startsWith(a.slice(0, 5)))) {
    return Math.abs(a.length - b.length) <= 3;
  }
  return false;
}

// Ek message mein kai sawal: "price kya hai aur delivery kitne din?"
// Har hisse ko alag intent samajh kar retrieval karo, warna dusra
// sawal pehle ke score mein dab jata hai.
function splitIntents(text) {
  const parts = String(text || '')
    .split(/\?|\u061F|\band\b|\baur\b|\bor\b|;|\n/i)
    .map((x) => x.trim())
    .filter((x) => meaningfulWords(x).length > 0);
  return parts.length ? parts.slice(0, 4) : [String(text || '')];
}

// Pure ranking (DB se alag, testable): diye gaye seller ke items mein
// se relevant entries. History ke aakhri customer words follow-up
// ("aur is ki delivery?") ko context dete hain, kam wazan ke saath.
function rankFAQItems(items, text, { limit = 12, history = [] } = {}) {
  const list = Array.isArray(items) ? items : [];
  const intents = splitIntents(text);
  const lastCustomer = [...(history || [])].reverse()
    .find((m) => String(m.role || '').toLowerCase() === 'user');
  const context = lastCustomer ? (lastCustomer.content || lastCustomer.text || '') : '';
  const scored = new Map();
  // Distinctive-word bonus (2026-12-31 college retest): generic FAQ
  // "Website banwani hai" containment se 1.175 score le kar college
  // wale specific facts ko daba raha tha, kyun ke "website/banwani"
  // har entry mein aam hain. Jo query lafz dataset mein nadir hai
  // (college, hotel, suit) aur sawal mein mile, usay bonus do.
  const df = new Map();
  for (const it of list) for (const w of new Set(meaningfulWords(it.question))) df.set(w, (df.get(w) || 0) + 1);
  const rareWords = (query) => meaningfulWords(query).filter((w) => { const d = df.get(w) || 0; return d >= 5 && d <= list.length * 0.15; });
  const addScores = (query, weight) => {
    const rare = rareWords(query);
    for (const it of list) {
      const qWords = meaningfulWords(it.question);
      const rareHits = rare.filter((w) => qWords.some((y) => wordMatch(w, y))).length;
      const s = (matchScore(query, it.question) + 0.35 * matchScore(query, it.answer || '') + Math.min(0.7, rareHits * 0.35)) * weight;
      if (s <= 0) continue;
      const key = String(it._id || it.question);
      const prev = scored.get(key);
      if (!prev || s > prev.score) scored.set(key, { item: it, score: s });
    }
  };
  for (const intent of intents) addScores(intent, 1);
  if (intents.length > 1) addScores(text, 0.8);
  // Follow-up context sirf tab jab jumla follow-up jaisa ho
  // (aur/is/us/yeh...). B1 live bug: "Suit ki price" (naya topic)
  // par pichle hotel sawal ka context hotel row rank kar gaya aur
  // bot ne hotel jawab dohra diya. Naya topic apne bal par khara ho.
  const followUp = /\b(aur|and|is|us|yeh|ye|woh|wo|iska|iski|uski|uska|phir)\b/i.test(String(text||''));
  if (context && followUp && meaningfulWords(text).length <= 5) addScores(context, 0.45);
  return [...scored.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

async function getFAQsFromDB(userId, limit = 1000) {
  const items = await FAQ.find({ userId }).limit(limit).lean();
  return Array.isArray(items) ? items : [];
}

async function getFAQsCached(userId, { ttlMs = DEFAULT_TTL_MS, limit = 1000 } = {}) {
  const id = String(userId);
  const now = Date.now();
  const cached = _faqCache.get(id);
  if (cached && cached.version === faqCacheVersion(id) && now - cached.loadedAt < ttlMs) return cached.items;
  const items = await getFAQsFromDB(id, limit);
  _faqCache.set(id, { items, loadedAt: now, version: faqCacheVersion(id) });
  return items;
}

function invalidateFAQCache(userId) {
  const id = String(userId);
  _faqCache.delete(id);
  _faqVersion.set(id, faqCacheVersion(id) + 1);
  return faqCacheVersion(id);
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

function faqOps(userId, list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && x.question && x.answer)
    .slice(0, 2000)
    .map((it) => ({ updateOne: {
      filter: { userId, question: String(it.question).trim() },
      update: { $set: { answer: String(it.answer).trim() } },
      upsert: true,
    }}));
}

async function upsertFAQs(userId, list, { model = FAQ } = {}) {
  const ops = faqOps(userId, list);
  if (!ops.length) return 0;
  const res = await model.bulkWrite(ops, { ordered: false });
  invalidateFAQCache(userId);
  return (res?.upsertedCount || 0) + (res?.modifiedCount || 0);
}

// Atomic FAQ replacement (PR #67 corrections): purana data PEHLE
// delete kabhi nahi hota. Tareeqa staging-and-swap hai jo Mongo
// standalone/replica dono par chalta hai (transaction replica-set
// mangta hai, har deployment par nahi milta):
//   1. Purane docs ka snapshot lo (rollback ke liye).
//   2. Naye items upsert karo — purana data ab bhi maujood hai.
//   3. Verify karo har naya sawal DB mein hai; na ho to rollback.
//   4. Sirf tab woh purane docs delete karo jo naye set mein nahi.
// Kisi step par write fail ho to snapshot se asal haalat wapas:
// naye ghusaye gaye docs hatao, badle gaye jawab purane karo.
// Delete-old step fail ho to data union reh jata hai (nuksan nahi,
// dobara import se saaf ho jata hai) aur error report hota hai.
async function replaceFAQs(userId, list, { model = FAQ } = {}) {
  const items = (Array.isArray(list) ? list : [])
    .filter((x) => x && x.question && x.answer)
    .map((x) => ({ question: String(x.question).trim(), answer: String(x.answer).trim() }))
    .slice(0, 2000);
  if (!items.length) throw new Error('replaceFAQs: khali dataset se purana FAQ replace nahi hota');

  const snapshot = await model.find({ userId }).lean();
  const oldByQuestion = new Map(snapshot.map((d) => [d.question, d]));
  const newQuestions = new Set(items.map((x) => x.question));

  const rollback = async () => {
    // Naye sawal jo pehle nahi thay: hatao. Badle gaye jawab: wapas.
    const added = items.filter((x) => !oldByQuestion.has(x.question)).map((x) => x.question);
    if (added.length) await model.deleteMany({ userId, question: { $in: added } });
    const restore = items
      .filter((x) => oldByQuestion.has(x.question))
      .map((x) => ({ updateOne: {
        filter: { userId, question: x.question },
        update: { $set: { answer: oldByQuestion.get(x.question).answer } },
        upsert: true,
      }}));
    if (restore.length) await model.bulkWrite(restore, { ordered: false });
    invalidateFAQCache(userId);
  };

  let written;
  try {
    written = await upsertFAQs(userId, items, { model });
    // Verify: har naya sawal waqai save hua hai.
    const saved = await model.find({ userId, question: { $in: [...newQuestions] } }).lean();
    const savedQuestions = new Set(saved.map((d) => d.question));
    const missing = items.filter((x) => !savedQuestions.has(x.question));
    if (missing.length) throw new Error(`verify fail: ${missing.length} naye sawal save nahi hue`);
  } catch (e) {
    try { await rollback(); } catch (rbErr) {
      e.message += ` (rollback bhi fail: ${rbErr?.message || rbErr})`;
    }
    throw e;
  }

  // Naya set pakka save + verify ho gaya — ab purane extra hatao.
  const stale = snapshot.filter((d) => !newQuestions.has(d.question)).map((d) => d.question);
  let removedOld = 0;
  if (stale.length) {
    const del = await model.deleteMany({ userId, question: { $in: stale } });
    removedOld = del?.deletedCount || 0;
  }
  invalidateFAQCache(userId);
  return { written, imported: items.length, removedOld, preservedOnFailure: true };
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

// Customer ke woh specific alfaaz jo seller ke kisi FAQ mein nahi
// (masalan website seller se "suit") — ye naya/ajnabi topic hai,
// generic price match par purana jawab nahi dena chahiye.
// Aam customer alfaaz jo kisi ek topic ke nahi — ye unknown topic
// KABHI nahi ban sakte. v12 live bug: "Website banvani hai iski
// price kya hai demo banakar do" par 'iski' + 'banakar' unknown ban
// gaye aur bot ne sab se aam customer jumle par "maloomat nahi"
// bhej diya, halanke retrieval ka top score 1.18 tha.
const GENERIC_WORDS = new Set(['price','delivery','charges','charge','order','payment','advance','time','din','day','days','available','milega','milegi','chahiye','banvani','banwani','banwana','banwanay','banana','banani','bananay','bana','banakar','banake','banado','banayein','banain','kar','kardo','kardain','karden','demo','website','web','site','details','detail','maloomat','info','rate','batayein','bata','karein','karna','hoga','hogi','dena','lena','poochhna','sawal','jawab','shukriya','salaam','assalam','walaikum','hello','hi','iski','iska','iskii','uski','uska','inki','inka','unka','unki','isay','usay','yehi','wohi','kitne','kaise','kab','kahan','kaun','konsa','konsi','wala','wali','walay','liye','lia','bhi','phir','abhi','bas','sirf','zaroor','please','bhai','janab']);
function unknownTopicWords(items, text) {
  const vocab = new Set();
  for (const it of (Array.isArray(items)?items:[])) {
    for (const w of meaningfulWords(`${it.question||''} ${it.answer||''}`)) vocab.add(w);
  }
  const words = meaningfulWords(text).filter((w)=> w.length>=3 && !GENERIC_WORDS.has(w));
  const unknown = words.filter((w)=> ![...vocab].some((v)=>wordMatch(w,v)));
  if (!unknown.length) return [];
  // Unknown sirf tab jab jumla asal mein usi ajnabi topic ka ho:
  // customer ke specific alfaaz mein se koi bhi seller ke data se
  // match na kare. Agar ek bhi known specific lafz hai (college,
  // hotel, demo/website ke saath asal topic) to jumla seller ke
  // kaam ka hai — kisi side lafz ki wajah se poora jawab rokna
  // galat hai. "Suit ki price": specific sirf 'suit', known koi
  // nahi, is liye unknown barqarar.
  const knownSpecific = words.filter((w)=> [...vocab].some((v)=>wordMatch(w,v)));
  if (knownSpecific.length) return [];
  return unknown;
}


// PDF dataset replace (Nasir 2026-12-28): seller 1 ya 100 PDF ek
// batch mein de, woh sab MIL KAR ek active dataset hai. Agli batch
// purane PDF dataset ko poora replace karti hai + cache saaf.
// Manual (haath se likhi) FAQ entries mehfooz rehti hain; manual
// sawal se takrane wali PDF entry skip hoti hai (manual jeet-ti hai).
// Atomic staging: naya set pehle save+verify, phir purani PDF
// entries delete; fail par snapshot rollback, purana data chal raha.
async function replacePdfDataset(userId, list, { model = FAQ, datasetId = null, fileHash = null } = {}) {
  const items = (Array.isArray(list) ? list : [])
    .filter((x) => x && x.question && x.answer)
    .map((x) => ({ question: String(x.question).trim(), answer: String(x.answer).trim() }))
    .slice(0, 5000);
  if (!items.length) throw new Error('replacePdfDataset: khali dataset se purana PDF data replace nahi hota');

  const all = await model.find({ userId }).lean();
  const oldPdf = all.filter((d) => d.source === 'pdf');
  const manualQuestions = new Set(all.filter((d) => d.source !== 'pdf').map((d) => d.question));
  const fresh = items.filter((x) => !manualQuestions.has(x.question));
  const skippedManual = items.length - fresh.length;
  if (!fresh.length) throw new Error('replacePdfDataset: saari entries manual FAQ se takra gayin, purana data mehfooz hai');
  const newQuestions = new Set(fresh.map((x) => x.question));
  const oldByQuestion = new Map(oldPdf.map((d) => [d.question, d]));

  const rollback = async () => {
    const added = fresh.filter((x) => !oldByQuestion.has(x.question)).map((x) => x.question);
    if (added.length) await model.deleteMany({ userId, source: 'pdf', question: { $in: added } });
    const restore = fresh.filter((x) => oldByQuestion.has(x.question)).map((x) => ({ updateOne: {
      filter: { userId, question: x.question },
      update: { $set: { answer: oldByQuestion.get(x.question).answer, source: 'pdf', datasetId: oldByQuestion.get(x.question).datasetId || null } },
      upsert: true,
    }}));
    if (restore.length) await model.bulkWrite(restore, { ordered: false });
    invalidateFAQCache(userId);
  };

  try {
    await model.bulkWrite(fresh.map((x) => ({ updateOne: {
      filter: { userId, question: x.question },
      update: { $set: { answer: x.answer, source: 'pdf', datasetId, fileHash } },
      upsert: true,
    }})), { ordered: false });
    const saved = await model.find({ userId, source: 'pdf', question: { $in: [...newQuestions] } }).lean();
    if (saved.length < newQuestions.size) throw new Error('verify fail: naya PDF dataset poora save nahi hua');
  } catch (e) {
    try { await rollback(); } catch (rb) { e.message += ` (rollback bhi fail: ${rb?.message || rb})`; }
    throw e;
  }

  const stale = oldPdf.filter((d) => !newQuestions.has(d.question)).map((d) => d.question);
  let removedOld = 0;
  if (stale.length) {
    const del = await model.deleteMany({ userId, source: 'pdf', question: { $in: stale } });
    removedOld = del?.deletedCount || 0;
  }
  const version = invalidateFAQCache(userId);
  return { imported: fresh.length, removedOld, skippedManual, datasetId, cacheVersion: version, snapshot: oldPdf.map((d) => ({ question: d.question, answer: d.answer })) };
}

module.exports = { replacePdfDataset, faqCacheVersion, bestFAQMatch, unknownTopicWords, upsertFAQs, replaceFAQs, normalize, jaccard, matchScore, meaningfulWords, cleanAnswer, getFAQs, getFAQsCached, invalidateFAQCache, rankFAQItems, splitIntents, wordMatch };
