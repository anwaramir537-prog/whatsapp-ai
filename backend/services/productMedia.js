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
const IMAGE_WORDS = new Set(['picture', 'pictures', 'photo', 'photos', 'foto', 'fotos', 'pic', 'pics', 'image', 'images', 'tasveer', 'tasaveer', 'tasvir', 'tasver']);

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
  return null;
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

  // Score per term: the product name is one term, each keyword is its own
  // term. A term matches by the fraction of its words present in the
  // message, so a customer using any single keyword ("sneakers") or the
  // full product name ("a9 camera") matches cleanly.
  const scored = [];
  for (const it of items) {
    const terms = [it.name, ...(it.keywords || [])].filter(Boolean);
    let score = 0;
    for (const term of terms) {
      const tt = [...new Set(tokens(term))];
      if (!tt.length) continue;
      const hit = tt.filter((t) => msg.has(t)).length;
      score = Math.max(score, hit / tt.length);
    }
    if (score >= 0.6) scored.push({ item: it, score });
  }

  if (scored.length) {
    scored.sort((a, b) => b.score - a.score);
    const top = scored[0].score;
    const tied = scored.filter((s) => top - s.score < 0.01);
    const kind = requestedKind(text);
    const preferred = kind && tied.find((s) => s.item.kind === kind);
    return preferred ? preferred.item : tied[0].item;
  }

  // Ek hi media aisi ho jis ke naam/keyword ka koi khaas lafz
  // message mein ho to wohi bhejo ("college picture" -> College
  // poster), chahe poora naam na likha ho. Do se zyada match hon
  // to andaza nahi — smartReply poochhe ga.
  const anyToken = items.filter((it) => {
    const terms = [it.name, ...(it.keywords || [])].filter(Boolean);
    return terms.some((term) => tokens(term).some((t) => t.length >= 4 && msg.has(t) && !MEDIA_WORDS.has(t)));
  });
  if (anyToken.length === 1) return anyToken[0];

  // Generic maang ("Demo ki picture bhejo") mein product ka naam nahi
  // hota — chalti baat ka product context hi poster chunta hai
  // (College / School Website -> college poster). Context ho aur
  // match na mile to random poster kabhi nahi.
  const ctxTokens = [...new Set(tokens(contextProduct).filter((t) => t.length >= 4 && !MEDIA_WORDS.has(t) && t !== 'demo'))];
  if (ctxTokens.length) {
    let best = null;
    for (const it of items) {
      const terms = [it.name, ...(it.keywords || [])].filter(Boolean);
      let score = 0;
      for (const term of terms) {
        const tt = [...new Set(tokens(term).filter((t) => !MEDIA_WORDS.has(t) && t !== 'demo'))];
        if (!tt.length) continue;
        const hit = tt.filter((t) => ctxTokens.includes(t)).length;
        score = Math.max(score, hit / tt.length);
      }
      if (score >= 0.34 && (!best || score > best.score)) best = { item: it, score };
    }
    return best ? best.item : null;
  }

  // Media asked for but no product named: with a single product there is
  // no ambiguity, so send that one.
  if (items.length === 1) return items[0];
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
