const { getFAQs, getFAQsCached, rankFAQItems, cleanAnswer, unknownTopicWords } = require('./faq');
const { checkHallucination } = require('../utils/hallucinationGuard');
const { askAI } = require('./ai');
const { buildAIPrompt, buildSmartPrompt } = require('../utils/prompt');
const { fallbackReply } = require('../utils/fallbackReply');
const { getSellerIdentity } = require('./sellerIdentity');
const Product = require('../models/Product');
const { humanFirst } = require('../utils/customerName');
const { serviceAddressAsk } = require('../utils/addressGuard');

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
// Sheher wala fact (Mirpur/Lahore/...) sirf tab jab customer ne
// woh sheher khud poochha ho. 2026-12-31 retest: college details
// par "Mirpur ke college" fact stitch ho gaya, sheher poochha hi
// nahi tha — history/ranking usay upar le ayi thi.
const CITY_WORDS = ['mirpur','lahore','karachi','islamabad','rawalpindi','faisalabad','multan','peshawar','quetta','gujranwala','sialkot','hyderabad','bahawalpur','sargodha','abbottabad','muzaffarabad','bagh','dhirkot','kotli','bhimber','rawalakot','gilgit','skardu'];
function cityFactNotAsked(answer, text) {
  const a = String(answer || '').toLowerCase();
  const t = String(text || '').toLowerCase();
  return CITY_WORDS.some((c) => new RegExp('\\b' + c + '\\b').test(a) && !new RegExp('\\b' + c + '\\b').test(t));
}
function composeStoredFacts(ranked, text) {
  const seen = new Set();
  const facts = [];
  // Sirf top match ke qareeb wale facts: college price par karobar
  // 14,999 wala fact ghusna customer ko confuse karta hai.
  const bestScore = ranked.length ? ranked[0].score : 0;
  // 0.55 floor bohat loose tha (2026-12-31 college retest): top
  // college facts 0.807, lekin 0.54 score wala "Mirpur ke college"
  // fact bhi stitch ho gaya jo customer ne poochha hi nahi tha.
  // Sirf top ke qareeb wale facts jodo.
  const factFloor = Math.max(RELEVANT_FLOOR, bestScore * 0.75);
  for (const r of ranked) {
    if (r.score < factFloor) continue;
    // Relevant floor (0.12) se upar har entry fact hai. Purani 0.3
    // hadd par AI reject hote hi facts khaali reh jate aur canned
    // fallback chala jata tha, halanke FAQ mein jawab maujood tha
    // (2026-12-27: college price 9,999 par canned jawab).
    if (r.score < RELEVANT_FLOOR) continue;
    const a = cleanAnswer(r.item?.answer || '');
    if (cityFactNotAsked(a, text)) continue;
    const key = a.toLowerCase();
    // Near-duplicate facts (2026-12-31: "Kis business ki website
    // banwani hai?" + "Kis business ki website banani hai?" dono
    // stitch ho gaye) — token overlap zyada ho to doosra chhoro.
    const toks = new Set(key.split(/[^a-z0-9]+/).filter((w) => w.length >= 3));
    const nearDup = facts.some((f) => {
      const ft = new Set(f.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3));
      const inter = [...toks].filter((w) => ft.has(w)).length;
      return inter / Math.max(1, Math.min(toks.size, ft.size)) >= 0.6;
    });
    if (a && !seen.has(key) && !nearDup) { seen.add(key); facts.push(a); }
    if (facts.length >= 3) break;
  }
  if (!facts.length) return '';
  // Statement fact ho to pure clarifying-question facts hatao:
  // customer ne type bata diya, bot phir "kis business?" poochhe
  // to wohi farigh lagta hai (2026-12-31 retest).
  const statements = facts.filter((f) => !/\?\s*$/.test(f));
  const useFacts = statements.length ? statements : facts.slice(0, 1);
  const body = useFacts.map((f) => (/[.!?؟]$/.test(f) ? f : f + '.')).join(' ');
  return body + ' Aur kuch maloom karna hai to bata dein, main hazir hoon.';
}


// Price sawal + product match: FAQ/AI fail ho jaye tab bhi seller ke
// apne product ki price seedhi batao — canned kabhi nahi.
function productPriceReply(text, products) {
  if (!/\b(price|qeemat|rate|kitne|kitna|kitni|cost|charges)\b/i.test(text)) return '';
  const words = String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  let best = null; let bestHits = 0;
  for (const prod of products || []) {
    if (!prod?.name || !prod?.price) continue;
    const nameWords = String(prod.name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    const hits = nameWords.filter((w) => words.includes(w)).length;
    if (hits > bestHits) { bestHits = hits; best = prod; }
  }
  if (!best || !bestHits) return '';
  return `Ji, ${best.name} ki price Rs. ${Number(best.price).toLocaleString('en-PK')} hai. Pehle demo bana kar dikhayenge, pasand aye to aage barhenge. Aur kuch maloom karna hai to bata dein, main hazir hoon.`;
}

// Demo/expert/design jaisi aam baat par seller data mein kuch na mile
// tab bhi canned "confirm karke batata hoon" nahi — agla step
// poochho, dukaan-daar andaaz mein. Koi jhoota dawa nahi.
function intentClarifyReply(text) {
  const t = String(text || '').toLowerCase();
  if (/\bdemo\b|sample/.test(t)) {
    return 'Ji zaroor, pehle demo bana kar dikhayenge taake aap dekh kar faisla karein. Apne business ka naam aur type bhej dein, demo shuru karte hain.';
  }
  if (/expert|mahir|tajurba|experience|bharosa/.test(t)) {
    return 'Ji, kaam dekh kar faisla karein — pehle demo bana kar dikhayenge, pasand aye to paisay. Apne business ka naam bhej dein, demo shuru karte hain.';
  }
  if (/design|look|style/.test(t)) {
    return 'Ji, design aap ke business ke hisaab se hoga, pehle demo mein dikha denge. Apne business ka naam aur type bhej dein.';
  }
  return '';
}

// AI ka invent kiya hua dawa (team/experts/tasdeeq) jo seller data
// mein nahi — reject. Guard sirf numbers dekhta tha, ye alfaaz nahi.
function inventedClaim(txt, pack) {
  const claim = /(experienced|experts? ki team|developers? ki team|hamari team|tasdeeq karke|confirm karke (aapko )?(jald )?batata)/i;
  if (!claim.test(txt)) return false;
  return !claim.test(pack || '');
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
  const validate = (t) => {
    if (inventedClaim(t, pack)) return 'invented_claim: team/expert dawa data mein nahi';
    if (serviceAddressAsk(t, text, products)) return 'service_address: service par address maanga';
    const g = checkHallucination(t, pack, text);
    if (!g.ok) return 'hallucination_guard rejected: ' + g.rejectedTokens.join(', ');
    return '';
  };
  let rejectReason = validate(txt);
  if (rejectReason) {
    // Ek corrective retry: guard reject par seedha stored-facts
    // fallback farigh lagta hai; AI ko wajah bata kar dobara mauqa do.
    try {
      const retry = await ask({
        prompt: prompt + '\n\nIMPORTANT: Pichla jawab reject hua (' + rejectReason + '). Ab sirf knowledge pack wale facts/numbers istemal karo, koi naya number/offer/free/discount mat likho jo pack mein na ho, service par address mat maango. Apne alfaaz mein 2-4 lines ka jawab do.',
        system: undefined,
      });
      const retryTxt = cleanAnswer((typeof retry === 'string' ? retry : retry.text || '').trim());
      if (retryTxt && !validate(retryTxt)) { txt = retryTxt; ai = retry; rejectReason = ''; }
    } catch {}
  }
  if (rejectReason) throw new Error(rejectReason);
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

async function smartReply(args) {
  // Human behaviour pehle (izzat se pukaro), phir FAQ ki detail.
  const result = await smartReplyInner(args);
  if (result?.text && args.customerAddress) result.text = humanFirst(result.text, args.customerAddress);
  return result;
}

async function smartReplyInner({ userId, text, history = [], aiEnabled = true, threshold = 0.42, deps = {} }) {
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
      const priced = productPriceReply(text, products);
      if (priced) return { source: 'faq', text: priced, score: best.score };
      const clarify = intentClarifyReply(text);
      if (clarify) return { source: 'faq', text: clarify, score: best.score };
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
    const pack = (products || []).map((p) => `${p.name || ''} ${p.price || ''}`).join(' ');
    // Generic AI par bhi wohi guard: number/team ka jhoota dawa ya
    // price sawal par price ka na hona = reject, phir seller data /
    // clarify jawab. Canned sirf tab jab kuch bhi na ho.
    const bad = !clean || inventedClaim(clean, pack) || serviceAddressAsk(clean, text, products)
      || !checkHallucination(clean, pack, text).ok
      || (/\b(price|qeemat|rate|kitne|kitna|kitni|cost|charges)\b/i.test(text)
        && /\d[\d,]{2,}/.test(pack) && !/\d[\d,]{2,}/.test(clean));
    if (bad) {
      const priced = productPriceReply(text, products);
      if (priced) return { source: 'faq', text: priced, provider };
      const clarify = intentClarifyReply(text);
      if (clarify) return { source: 'faq', text: clarify, provider };
      if (!clean) return { source: 'fallback', text: fallbackReply(text, history, identity), provider };
      return { source: 'fallback', text: fallbackReply(text, history, identity), provider };
    }
    return { source: 'ai', text: clean, provider };
  } catch (e) {
    console.warn('AI provider error:', e?.message || e);
    const priced = productPriceReply(text, products);
    if (priced) return { source: 'faq', text: priced };
    const clarify = intentClarifyReply(text);
    if (clarify) return { source: 'faq', text: clarify };
    return { source: 'fallback', text: fallbackReply(text, history, identity) };
  }
}

module.exports = { smartReply, composeStoredFacts, cityFactNotAsked, rankFAQs, productPriceReply, intentClarifyReply, inventedClaim, serviceAddressAsk };
