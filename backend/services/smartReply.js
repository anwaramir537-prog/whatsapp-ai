const { getFAQs, getFAQsCached, rankFAQItems, cleanAnswer, unknownTopicWords } = require('./faq');
const { checkHallucination } = require('../utils/hallucinationGuard');
const { askAI } = require('./ai');
const { buildAIPrompt, buildSmartPrompt } = require('../utils/prompt');
const { fallbackReply } = require('../utils/fallbackReply');
const { getSellerIdentity } = require('./sellerIdentity');
const Product = require('../models/Product');

// Universal dynamic FAQ reply (2026-12-26 master prompt).
// Wrap AI multi-tenant SaaS hai: jawab sirf usi seller ke uploaded
// FAQ/products se banta hai jis ka customer message hai. Koi sample
// dataset, price ya business naam code mein hardcode nahi.
//
// Root cause jo Chat Test mein ek-line rate hue jawab de raha tha:
// stored-answer path sirf tab chalta tha jab AI compose fail ho
// (quota/rate-limit/provider down) — aur woh ek hi stored line
// bhejta tha. Ab AI fail ho to relevant entries ke facts mila kar
// mukammal jawab banta hai, ek line kabhi nahi.

const RELEVANT_FLOOR = 0.12;

async function rankFAQs(userId, text, history, limit = 12, deps = {}) {
  try {
    const load = deps.loadFAQs || ((id) => getFAQsCached(id, { limit: 1000 }));
    const items = await load(userId);
    const ranked = rankFAQItems(items || [], text, { limit, history });
    ranked.items = items || [];
    return ranked;
  } catch {
    return [];
  }
}

// AI down ho to deterministic multi-fact jawab: top relevant entries
// ke jawab saaf kar ke jodo. Ek hi entry mile to bhi agla step
// poochho taake jawab ek-line rata hua na lage. Fact sirf seller ke
// data se — kuch invent nahi hota.
function composeStoredFacts(ranked, text) {
  const seen = new Set();
  const facts = [];
  for (const r of ranked) {
    if (r.score < 0.3) continue;
    const a = cleanAnswer(r.item?.answer || '');
    const key = a.toLowerCase();
    if (a && !seen.has(key)) { seen.add(key); facts.push(a); }
    if (facts.length >= 3) break;
  }
  if (!facts.length) return '';
  const body = facts.map((f) => (/[.!?؟]$/.test(f) ? f : f + '.')).join(' ');
  return body + ' Aur kuch maloom karna hai to bata dein, main hazir hoon.';
}

async function composeFromFAQs({ text, history, ranked, identity, products, deps }) {
  const prompt = buildSmartPrompt({
    userMessage: text,
    faqItems: ranked.map((r) => r.item),
    history,
    identity,
    products,
  });
  const ask = deps.askAI || askAI;
  let ai = await ask({ prompt, system: undefined });
  let txt = cleanAnswer((typeof ai === 'string' ? ai : ai.text || '').trim());
  const stored = ranked.map((r) => cleanAnswer(r.item?.answer || '').toLowerCase());
  // Stored line verbatim ya ek-line rata jawab qabool nahi — AI ko
  // ek dafa phir kaho ke knowledge parh kar apne alfaaz mein
  // mukammal jawab de, har sawal ka jawab ek saath.
  if (txt && (stored.includes(txt.toLowerCase()) || txt.length < 60)) {
    try {
      const retry = await ask({
        prompt: prompt + '\n\nIMPORTANT: Pichla jawab stored line ki copy / bohat chhota tha. Ab knowledge pack parh kar APNE alfaaz mein 2-4 lines ka mukammal jawab do: customer ke har sawal ka jawab, sirf knowledge wale facts, koi line copy mat karo, aakhir mein halka sa follow-up sawal.',
        system: undefined,
      });
      const retryTxt = cleanAnswer((typeof retry === 'string' ? retry : retry.text || '').trim());
      if (retryTxt && !stored.includes(retryTxt.toLowerCase())) { txt = retryTxt; ai = retry; }
    } catch {}
  }
  if (!txt) throw new Error('empty ai reply');
  // B2 hallucination guard: jawab ke numbers/offer knowledge pack
  // mein na hon to reject — caller verbatim multi-fact fallback dega.
  const pack = ranked.map((r)=>`${r.item?.question||''} ${r.item?.answer||''}`).join(' ')
    + ' ' + (products||[]).map((p)=>`${p.name||''} ${p.price||''}`).join(' ');
  const guard = checkHallucination(txt, pack, text);
  if (!guard.ok) throw new Error('hallucination_guard rejected: ' + guard.rejectedTokens.join(', '));
  // Price sawal par jawab mein price lazmi: generic 'cost details
  // par depend karti hai' qabool nahi jab knowledge mein price hai
  // (2026-12-27 retest: college price 9,999 FAQ mein thi, AI ne
  // generic jawab diya). Reject -> stored-facts price wala jawab.
  if (/\b(price|qeemat|rate|kitne|kitna|kitni|cost|charges)\b/i.test(text)
      && /\d[\d,]{2,}/.test(pack) && !/\d[\d,]{2,}/.test(txt)) {
    throw new Error('price_grounding: price sawal, jawab mein price nahi');
  }
  return { text: txt, provider: typeof ai === 'string' ? undefined : ai.provider };
}

async function smartReply({ userId, text, history = [], aiEnabled = true, threshold = 0.42, deps = {} }) {
  const identity = deps.identity || await getSellerIdentity(userId);
  let products = deps.products;
  if (!products) {
    products = [];
    try { products = await Product.find({ userId }).limit(50).lean(); } catch {}
  }
  const ranked = await rankFAQs(userId, text, history, 12, deps);
  // B1: ajnabi topic (seller ke data mein woh cheez hi nahi) par
  // generic price/context match se purana jawab repeat nahi hoga —
  // polite saaf jawab ke is baare mein maloomat nahi.
  const unknown = ranked.items ? unknownTopicWords(ranked.items, text) : [];
  if (unknown.length && ranked.items.length) {
    const biz = String(identity?.businessName||'').trim();
    const who = biz ? `${biz} ke paas` : 'Hamare paas';
    return { source:'fallback', text:`Ji, ${who} is baare mein maloomat nahi hai. Aap hamari products/services ke baare mein poochhna chahein to bata dein, main hazir hoon.` };
  }
  const relevant = ranked.filter((r) => r.score >= RELEVANT_FLOOR);
  const best = relevant[0] || null;

  // 1) Relevant seller data mila: AI usi knowledge se apne alfaaz
  //    mein jawab banaye (multiple intents + follow-up context
  //    retrieval mein shamil hain).
  if (best && aiEnabled) {
    try {
      const composed = await composeFromFAQs({ text, history, ranked: relevant, identity, products, deps });
      return {
        source: best.score >= threshold ? 'faq' : 'ai',
        text: composed.text,
        score: best.score,
        faqId: best.item?._id ? String(best.item._id) : null,
        faqQuestion: best.item?.question || '',
        provider: composed.provider,
      };
    } catch (e) {
      console.warn('Smart compose failed, stored-facts fallback:', e?.message || e);
      const facts = composeStoredFacts(relevant, text);
      if (facts) {
        return { source: 'faq', text: facts, score: best.score, faqId: best.item?._id ? String(best.item._id) : null, faqQuestion: best.item?.question || '' };
      }
    }
  }
  if (best && !aiEnabled) {
    const facts = composeStoredFacts(relevant, text);
    if (facts) return { source: 'faq', text: facts, score: best.score, faqId: best.item?._id ? String(best.item._id) : null, faqQuestion: best.item?.question || '' };
    return { source: 'fallback', text: fallbackReply(text, history, identity) };
  }

  // 2) Relevant data nahi mila: AI ko seller ki aam maloomat
  //    (pehli entries nahi — koi relevant na ho to khali pack) ke
  //    saath clarification/fallback ka mauqa do. Fact invent
  //    prompt rules se mana hai.
  if (!aiEnabled) {
    return { source: 'fallback', text: fallbackReply(text, history, identity) };
  }
  const faqItems = relevant.map((r) => r.item);
  const prompt = buildAIPrompt({ userMessage: text, faqItems, history, identity, products });
  try {
    const ask = deps.askAI || askAI;
    const ai = await ask({ prompt, system: undefined });
    const txt = typeof ai === 'string' ? ai : ai.text;
    const provider = typeof ai === 'string' ? undefined : ai.provider;
    const clean = cleanAnswer((txt || '').trim());
    if (!clean) return { source: 'fallback', text: fallbackReply(text, history, identity), provider };
    return { source: 'ai', text: clean, provider };
  } catch (e) {
    console.warn('AI provider error:', e?.message || e);
    return { source: 'fallback', text: fallbackReply(text, history, identity) };
  }
}

module.exports = { smartReply, composeStoredFacts, rankFAQs };
