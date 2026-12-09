const BusinessLink = require('../models/BusinessLink');
const { normalize } = require('./faq');

// Words that signal the customer wants a link sent to them. STRONG words
// ("link", "website"...) make the intent unmistakable; WEAK words ("page",
// "address"...) only count when a saved link's name/keywords also match,
// because they are often ordinary questions for the FAQ.
const STRONG_WORDS = new Set(['link', 'links', 'url', 'website', 'site', 'webpage', 'web']);
const WEAK_WORDS = new Set(['page', 'location', 'map', 'address', 'shop', 'store', 'order']);

function tokens(text) {
  return normalize(text).split(' ').filter(Boolean);
}

function intentLevel(text) {
  const toks = tokens(text);
  if (toks.some((t) => STRONG_WORDS.has(t))) return 'strong';
  if (toks.some((t) => WEAK_WORDS.has(t))) return 'weak';
  return null;
}

// Find the business link a customer is asking for, or null.
// A match needs link intent plus the link's label (or most of a keyword)
// in the message — the same scoring as product media.
async function findLinkForMessage(userId, text) {
  const level = intentLevel(text);
  if (!level) return null;
  const msg = new Set(tokens(text));
  const items = await BusinessLink.find({ userId }).lean();
  if (!items.length) return null;

  let best = null;
  for (const it of items) {
    const terms = [it.label, ...(it.keywords || [])].filter(Boolean);
    let score = 0;
    for (const term of terms) {
      const tt = [...new Set(tokens(term))];
      if (!tt.length) continue;
      const hit = tt.filter((t) => msg.has(t)).length;
      score = Math.max(score, hit / tt.length);
    }
    if (score >= 0.6 && (!best || score > best.score)) best = { item: it, score };
  }
  if (best) return best.item;

  // A link was clearly asked for but nothing named it: with a single saved
  // link there is no ambiguity, so send that one. Strong intent only.
  if (level === 'strong' && items.length === 1) return items[0];
  return null;
}

module.exports = { findLinkForMessage, intentLevel };
