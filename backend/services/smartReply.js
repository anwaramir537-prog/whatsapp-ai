const { getFAQs, getFAQsCached, matchScore, cleanAnswer } = require('./faq');
const { askAI } = require('./ai');
const { buildAIPrompt, buildSmartPrompt } = require('../utils/prompt');
const { fallbackReply } = require('../utils/fallbackReply');
const { getSellerIdentity } = require('./sellerIdentity');
const Product = require('../models/Product');

// Near-match floor: below the strict FAQ threshold, a best candidate at or
// above this score is very likely the right topic (e.g. Roman Urdu spelling
// variants like "kaisa karon" vs "kaise karun"), so let the AI answer from it
// instead of missing the FAQ entirely.
const NEAR_MATCH_FLOOR = 0.12;

async function rankFAQs(userId, text, limit = 12) {
  try {
    const items = await getFAQsCached(userId, { limit: 1000 });
    return (items || [])
      .map((it) => ({ item: it, score: matchScore(text, it.question) + 0.35 * matchScore(text, it.answer || '') }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  } catch {
    return [];
  }
}

async function composeFromFAQs({ text, history, ranked, identity, products }) {
  const prompt = buildSmartPrompt({
    userMessage: text,
    faqItems: ranked.map((r) => r.item),
    history,
    identity,
    products,
  });
  let ai = await askAI({ prompt, system: undefined });
  let txt = cleanAnswer((typeof ai === 'string' ? ai : ai.text || '').trim());
  const stored = ranked.map((r) => cleanAnswer(r.item?.answer || '').toLowerCase());
  // PDF parh kar jawab: stored line verbatim ya ek-line rata jawab qabool
  // nahi — AI ko ek dafa phir kaho ke apne alfaaz mein mukammal jawab de.
  if (txt && (stored.includes(txt.toLowerCase()) || txt.length < 60)) {
    try {
      const retry = await askAI({ prompt: prompt + '\n\nIMPORTANT: Pichla jawab stored line ki copy / bohat chhota tha. Ab knowledge pack parh kar APNE alfaaz mein 2-4 lines ka mukammal jawab do: customer ke har sawal ka jawab, sahi specific price (generic starting price nahi agar type bata diya hai), demo/agla step jahan knowledge mein ho, aakhir mein business ka naam poochho. Koi line copy mat karo.', system: undefined });
      const retryTxt = cleanAnswer((typeof retry === 'string' ? retry : retry.text || '').trim());
      if (retryTxt && !stored.includes(retryTxt.toLowerCase())) { txt = retryTxt; ai = retry; }
    } catch {}
  }
  if (!txt) throw new Error('empty ai reply');
  return { text: txt, provider: typeof ai === 'string' ? undefined : ai.provider };
}

async function smartReply({ userId, text, history = [], aiEnabled = true, threshold = 0.42 }) {
  // Seller/dukaan identity so replies greet with the business name and
  // sound like the shop itself. Fail-safe empty inside the loader.
  const identity = await getSellerIdentity(userId);
  // Seller ki Products list AI ko bhi do — warna FAQ-only prompt
  // listed product se inkaar kar deta hai (2026-12-18: "kala suit
  // bajo" -> "hamare paas suit ka kaam nahi hai").
  let products = [];
  try { products = await Product.find({ userId }).limit(50).lean(); } catch {}
  const ranked = await rankFAQs(userId, text);
  const best = ranked[0] || null;

  // 1) FAQ found (confident or near match): compose a natural, human-style
  //    answer from the FAQ facts instead of copying the stored text as-is.
  if (best) {
    const confident = best.score >= threshold;
    if (aiEnabled) {
      try {
        const composed = await composeFromFAQs({ text, history, ranked, identity, products });
        return {
          source: confident ? 'faq' : 'ai',
          text: composed.text,
          score: best.score,
          faqId: best.item?._id ? String(best.item._id) : null,
          faqQuestion: best.item?.question || '',
          provider: composed.provider,
        };
      } catch (e) {
        console.warn('Smart compose failed, falling back:', e?.message || e);
      }
    }
    // Fallback: a confident match can safely use the stored answer as-is.
    // AI down ho to near match ka stored jawab bhi rata hue fallback se
    // behtar hai — customer ko asal maloomat milti hai (2026-12-26:
    // "College ke liye banvani hai" par fallback gaya tha).
    if ((confident || best.score >= 0.3) && best.item?.answer) {
      return { source: 'faq', text: cleanAnswer(best.item.answer), score: best.score, faqId: best.item?._id ? String(best.item._id) : null, faqQuestion: best.item?.question || '' };
    }
    // Near match without AI: fall through to the generic AI/manual flow.
  }

  // 2) AI fallback with the full FAQ knowledge base (existing behaviour)
  if (!aiEnabled) {
    return { source: 'fallback', text: fallbackReply(text, history, identity) };
  }
  // AI ko pehle 40 FAQ nahi, sab se relevant FAQ do — warna 500 FAQ
  // mein asal jawab prompt mein hota hi nahi aur AI fallback de deta hai.
  const relevant = await rankFAQs(userId, text, 12);
  const faqItems = relevant.length ? relevant.map((r) => r.item) : await getFAQs(userId, 40);
  const prompt = buildAIPrompt({ userMessage: text, faqItems, history, identity, products });
  try {
    const ai = await askAI({ prompt, system: undefined });
    const txt = typeof ai === 'string' ? ai : ai.text;
    const provider = typeof ai === 'string' ? undefined : ai.provider;
    const clean = cleanAnswer((txt || '').trim());
    // Empty AI text means the canned fallback is what the customer gets —
    // label it 'fallback', not 'ai', so analytics counts stay honest.
    if (!clean) return { source: 'fallback', text: fallbackReply(text, history, identity), provider };
    return { source: 'ai', text: clean, provider };
  } catch (e) {
    console.warn('AI provider error:', e?.message || e);
    // AI down hai lekin relevant FAQ maujood hai to wohi jawab do,
    // rata hua fallback sirf tab jab waqai kuch na mile.
    const top = relevant[0];
    if (top && top.score >= 0.3 && top.item?.answer) {
      return { source: 'faq', text: cleanAnswer(top.item.answer), score: top.score, faqId: top.item?._id ? String(top.item._id) : null, faqQuestion: top.item?.question || '' };
    }
    return { source: 'fallback', text: fallbackReply(text, history, identity) };
  }
}

module.exports = { smartReply };
