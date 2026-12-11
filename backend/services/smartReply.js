const { getFAQs, getFAQsCached, jaccard } = require('./faq');
const { askAI } = require('./ai');
const { buildAIPrompt, buildSmartPrompt } = require('../utils/prompt');

// Near-match floor: below the strict FAQ threshold, a best candidate at or
// above this score is very likely the right topic (e.g. Roman Urdu spelling
// variants like "kaisa karon" vs "kaise karun"), so let the AI answer from it
// instead of missing the FAQ entirely.
const NEAR_MATCH_FLOOR = 0.15;

async function rankFAQs(userId, text, limit = 3) {
  try {
    const items = await getFAQsCached(userId, { limit: 1000 });
    return (items || [])
      .map((it) => ({ item: it, score: jaccard(text, it.question) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  } catch {
    return [];
  }
}

async function composeFromFAQs({ text, history, ranked }) {
  const prompt = buildSmartPrompt({
    userMessage: text,
    faqItems: ranked.map((r) => r.item),
    history,
  });
  const ai = await askAI({ prompt, system: undefined });
  const txt = (typeof ai === 'string' ? ai : ai.text || '').trim();
  if (!txt) throw new Error('empty ai reply');
  return { text: txt, provider: typeof ai === 'string' ? undefined : ai.provider };
}

async function smartReply({ userId, text, history = [], aiEnabled = true, threshold = 0.42 }) {
  const ranked = await rankFAQs(userId, text);
  const best = ranked[0] || null;

  // 1) FAQ found (confident or near match): compose a natural, human-style
  //    answer from the FAQ facts instead of copying the stored text as-is.
  if (best && best.score >= NEAR_MATCH_FLOOR) {
    const confident = best.score >= threshold;
    if (aiEnabled) {
      try {
        const composed = await composeFromFAQs({ text, history, ranked });
        return {
          source: confident ? 'faq' : 'ai',
          text: composed.text,
          score: best.score,
          provider: composed.provider,
        };
      } catch (e) {
        console.warn('Smart compose failed, falling back:', e?.message || e);
      }
    }
    // Fallback: a confident match can safely use the stored answer as-is.
    if (confident && best.item?.answer) {
      return { source: 'faq', text: best.item.answer, score: best.score };
    }
    // Near match without AI: fall through to the generic AI/manual flow.
  }

  // 2) AI fallback with the full FAQ knowledge base (existing behaviour)
  if (!aiEnabled) {
    return { source: 'manual', text: 'Thanks for your message. Our team will get back to you shortly.' };
  }
  const faqItems = await getFAQs(userId, 40);
  const prompt = buildAIPrompt({ userMessage: text, faqItems, history });
  try {
    const ai = await askAI({ prompt, system: undefined });
    const txt = typeof ai === 'string' ? ai : ai.text;
    const provider = typeof ai === 'string' ? undefined : ai.provider;
    return { source: 'ai', text: (txt || '').trim() || 'Sorry, I could not find an answer.', provider };
  } catch (e) {
    console.warn('AI provider error:', e?.message || e);
    // Graceful fallback if AI fails or key missing
    return { source: 'manual', text: 'Thanks for your message. Our team will get back to you shortly.' };
  }
}

module.exports = { smartReply };
