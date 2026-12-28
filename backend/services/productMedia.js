const ProductMedia = require('../models/ProductMedia');
const { normalize } = require('./faq');

// Words that signal the customer wants to SEE a product
// Includes common Pakistani misspellings (vedio, foto, tasver...) — customers
// write those at least as often as the correct spellings.
const MEDIA_WORDS = new Set([
  'picture', 'pictures', 'photo', 'photos', 'foto', 'fotos', 'pic', 'pics', 'image', 'images',
  'video', 'videos', 'vedio', 'vedios', 'vido', 'vidio', 'clip', 'clips',
  'tasveer', 'tasaveer', 'tasvir', 'tasver', 'poster', 'posters', 'sample',
]);
const VIDEO_WORDS = new Set(['video', 'videos', 'vedio', 'vedios', 'vido', 'vidio', 'clip', 'clips']);
const IMAGE_WORDS = new Set(['picture', 'pictures', 'photo', 'photos', 'foto', 'fotos', 'pic', 'pics', 'image', 'images', 'tasveer', 'tasaveer', 'tasvir', 'tasver', 'poster', 'posters']);
// Maang ke aam lafz product ki pehchan nahi hain. Seller ne kisi media
// par keyword "demo" / "video" / "picture" lagaya ho to woh akela
// full score le kar asal context wale poster ko hara deta tha
// (2026-12-29: college demo maang par Wrap AI ad video chali gayi).
// Ye lafz naam/keyword scoring se bahar rahenge; pehchan sirf
// product ke khaas lafz (college, hotel, suit...) se hogi.
const INTENT_WORDS = new Set([
  ...MEDIA_WORDS, 'demo', 'bhej', 'bhejo', 'bhejein', 'bajo', 'de', 'do', 'dein',
  'dikha', 'dikhao', 'dikhayein', 'chahiye', 'chahye', 'please', 'plz',
  'ki', 'ka', 'ke', 'kay', 'hai', 'ha', 'mein', 'par', 'aur', 'yeh', 'ye',
  'woh', 'wo', 'mujhe', 'mujay', 'muje', 'apna', 'apni', 'zara', 'to',
]);

function tokens(text) {
  return normalize(text).split(' ').filter(Boolean);
}

// "Demo bhej de please" bhi media maang hai (2026-12-28: demo lafz
// media trigger nahi tha, is liye poster ki jagah order field bhar gaya).
const DEMO_REQUEST = /(\bdemo\b[^.?!]*\b(bhej|bhejo|bhejein|bajo|de|do|dein|dikha|dikhayein|dikhao|chahiye|please|plz)\b|\b(bhej|bhejo|dikha|dikhao)\b[^.?!]*\bdemo\b|^\s*demo\s*[.!]?\s*$)/i;
function wantsMedia(text) {
  return tokens(text).some((t) => MEDIA_WORDS.has(t)) || DEMO_REQUEST.test(String(text || ''));
}

function requestedKind(text) {
  const toks = tokens(text);
  if (toks.some((t) => VIDEO_WORDS.has(t))) return 'video';
  if (toks.some((t) => IMAGE_WORDS.has(t))) return 'image';
  // Sirf "demo bhej do" = poster/picture maang hai, video nahi.
  // Video tabhi jayegi jab customer saaf video/clip kahe.
  if (DEMO_REQUEST.test(String(text || ''))) return 'image';
  return null;
}

// Naam/keyword ke sirf khaas lafz; maang wale aam lafz hata kar.
function termTokens(term) {
  return [...new Set(tokens(term).filter((t) => !INTENT_WORDS.has(t)))];
}

// With .lean(), Mongoose returns Buffer fields as BSON Binary objects, which
// Baileys cannot send (it crashes reading toString of undefined). Convert
// the stored bytes back into a real Node Buffer before returning.
function withBuffer(item) {
  if (item && item.data && !Buffer.isBuffer(item.data)) {
    const raw = item.data.buffer || item.data;
    item.data = Buffer.from(raw);
  }
  return item;
}

// Find the product media a customer is asking for, or null.
// A match needs media intent (picture/video/photo/tasveer...) plus the
// product's name (or most of its name + keyword tokens) in the message.
function pickMedia(items, text, contextProduct = '', historyText = '') {
  if (!contextProduct && historyText) contextProduct = historyText;
  if (!wantsMedia(text)) return null;
  const msg = new Set(tokens(text));
  if (!items.length) return null;

  // Type-aware: picture/demo maang par sirf image, video maang par
  // sirf video. Matlooba type ki media na mile to null (honest text
  // fallback) — ghalat type ki random media kabhi nahi.
  const kind = requestedKind(text);
  const eligible = kind ? items.filter((it) => it.kind === kind) : items;
  if (!eligible.length) return null;

  // Score per term: the product name is one term, each keyword is its own
  // term. A term matches by the fraction of its words present in the
  // message, so a customer using any single keyword ("sneakers") or the
  // full product name ("a9 camera") matches cleanly. Maang ke aam lafz
  // (demo/video/picture/bhej...) term se nikal jate hain, is liye sirf
  // "demo" keyword wali ad video generic demo maang jeet nahi sakti.
  // Jo lafz kai media mein aam hai (masalan "website" har poster par)
  // woh akela kisi ek media ki pehchan nahi ban sakta — warna
  // "college video" par bhi "website demo" keyword wali ad video
  // jeet jati hai. Term tab score dega jab poora term mile, ya
  // mila hua lafz sirf usi media ka khaas lafz ho.
  const tokenOwners = new Map();
  for (const it of items) {
    const own = new Set([it.name, ...(it.keywords || [])].filter(Boolean).flatMap(termTokens));
    for (const t of own) tokenOwners.set(t, (tokenOwners.get(t) || 0) + 1);
  }
  const termScore = (term, tokenSet) => {
    const tt = termTokens(term);
    if (!tt.length) return 0;
    const hit = tt.filter((t) => tokenSet.has(t));
    if (!hit.length) return 0;
    const distinctive = hit.some((t) => tokenOwners.get(t) === 1);
    if (hit.length === tt.length && (tt.length > 1 || distinctive)) return 1;
    return distinctive ? hit.length / tt.length : 0;
  };

  const scored = [];
  for (const it of eligible) {
    const terms = [it.name, ...(it.keywords || [])].filter(Boolean);
    let score = 0;
    for (const term of terms) score = Math.max(score, termScore(term, msg));
    if (score >= 0.6) scored.push({ item: it, score });
  }

  if (scored.length) {
    scored.sort((a, b) => b.score - a.score);
    const top = scored[0].score;
    const tied = scored.filter((s) => top - s.score < 0.01);
    if (tied.length === 1) return tied[0].item;
    // Barabar score par chalti baat ka context faisla karega; context
    // bhi na mile to andaze se pehli media nahi — null, taake bot
    // saaf poochhe konsi picture chahiye.
    const ctx = new Set(tokens(contextProduct).filter((t) => t.length >= 4 && !INTENT_WORDS.has(t)));
    if (ctx.size) {
      const byContext = tied
        .map((s) => ({
          ...s,
          ctxScore: Math.max(0, ...[s.item.name, ...(s.item.keywords || [])].filter(Boolean).map((term) => termScore(term, ctx))),
        }))
        .sort((a, b) => b.ctxScore - a.ctxScore);
      if (byContext[0].ctxScore > 0 && byContext[0].ctxScore - byContext[1].ctxScore >= 0.01) return byContext[0].item;
    }
    return null;
  }

  // Ek hi media aisi ho jis ke naam/keyword ka koi khaas lafz
  // message mein ho to wohi bhejo ("college picture" -> College
  // poster), chahe poora naam na likha ho. Do se zyada match hon
  // to andaza nahi — smartReply poochhe ga.
  const anyToken = eligible.filter((it) => {
    const terms = [it.name, ...(it.keywords || [])].filter(Boolean);
    return terms.some((term) => termTokens(term).some((t) => t.length >= 4 && msg.has(t) && tokenOwners.get(t) === 1));
  });
  if (anyToken.length === 1) return anyToken[0];

  // Generic maang ("Demo ki picture bhejo") mein product ka naam nahi
  // hota — chalti baat ka product context hi poster chunta hai
  // (College / School Website -> college poster). Context ho aur
  // match na mile to random poster kabhi nahi.
  const ctxTokens = [...new Set(tokens(contextProduct).filter((t) => t.length >= 4 && !INTENT_WORDS.has(t)))];
  if (ctxTokens.length) {
    const ctxSet = new Set(ctxTokens);
    let best = null;
    let second = 0;
    for (const it of eligible) {
      const terms = [it.name, ...(it.keywords || [])].filter(Boolean);
      let score = 0;
      for (const term of terms) score = Math.max(score, termScore(term, ctxSet));
      if (score < 0.34) continue;
      if (!best || score > best.score) { second = best ? best.score : second; best = { item: it, score }; }
      else if (score > second) second = score;
    }
    // Barabar context score = andaza nahi, honest fallback.
    return best && best.score - second >= 0.01 ? best.item : null;
  }

  // Media asked for but no product named: with a single eligible item
  // there is no ambiguity, so send that one. (Demo maang + sirf ek
  // video ho to eligible khaali hoga, video nahi jayegi.)
  if (eligible.length === 1) return eligible[0];
  return null;
}

async function findMediaForMessage(userId, text, contextProduct = '', historyText = '') {
  // Context order state se na mile to chalti baat (history) se lo:
  // AI jawab ke baad productContext save nahi hota tha, is liye
  // "Demo bhej do" par poster ruk jata tha (2026-12-28 retest).
  if (!contextProduct && historyText) contextProduct = historyText;
  if (!wantsMedia(text)) return null;
  const items = await ProductMedia.find({ userId }).lean();
  const picked = pickMedia(items, text, contextProduct, historyText);
  return picked ? withBuffer(picked) : null;
}

module.exports = { findMediaForMessage, wantsMedia, requestedKind, pickMedia };
