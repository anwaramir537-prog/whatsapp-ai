const ProductMedia = require('../models/ProductMedia');
const { normalize } = require('./faq');
const { withTimeout } = require('../utils/withTimeout');

// Words that signal the customer wants to SEE a product
// Includes common Pakistani misspellings (vedio, foto, tasver...) — customers
// write those at least as often as the correct spellings.
const MEDIA_WORDS = new Set([
  'picture', 'pictures', 'photo', 'photos', 'foto', 'fotos', 'pic', 'pics', 'image', 'images',
  'video', 'videos', 'vedio', 'vedios', 'vido', 'vidio', 'clip', 'clips',
  'tasveer', 'tasaveer', 'tasvir', 'tasver', 'tasweer', 'poster', 'posters', 'postar', 'sample',
  'pickuture', 'pickture', 'pikchar', 'pikture', 'pichar', 'picchar', 'pictur', 'picter', 'photu', 'phootu', 'vidoe', 'vidiyo',
  'design', 'dezain', 'desgin', 'layout', 'namuna', 'namoonah',
]);
const VIDEO_WORDS = new Set(['video', 'videos', 'vedio', 'vedios', 'vido', 'vidio', 'vidoe', 'vidiyo', 'clip', 'clips']);
const IMAGE_WORDS = new Set(['picture', 'pictures', 'photo', 'photos', 'foto', 'fotos', 'pic', 'pics', 'image', 'images', 'tasveer', 'tasaveer', 'tasvir', 'tasver', 'tasweer', 'poster', 'posters', 'postar', 'sample',
  'pickuture', 'pickture', 'pikchar', 'pikture', 'pichar', 'picchar', 'pictur', 'picter', 'photu', 'phootu', 'vidoe', 'vidiyo', 'design', 'dezain', 'desgin', 'layout', 'namuna', 'namoonah']);
// Maang ke aam lafz product ki pehchan nahi hain. Seller ne kisi media
// par keyword "demo" / "video" / "picture" lagaya ho to woh akela
// full score le kar asal context wale poster ko hara deta tha
// A seller's generic demo keyword must never outrank the current product context.
// Ye lafz naam/keyword scoring se bahar rahenge; pehchan sirf
// product ke khaas lafz (college, hotel, suit...) se hogi.
const INTENT_WORDS = new Set([
  ...MEDIA_WORDS, 'demo', 'bhej', 'bhejo', 'bhejein', 'bhejain', 'bhejen', 'bajo', 'bajain', 'de', 'do', 'dein', 'dain', 'dijiye', 'dijye',
  'dikha', 'dikhao', 'dikhayein', 'chahiye', 'chahye', 'please', 'plz',
  'ki', 'ka', 'ke', 'kay', 'hai', 'ha', 'mein', 'par', 'aur', 'yeh', 'ye',
  'woh', 'wo', 'mujhe', 'mujay', 'muje', 'apna', 'apni', 'zara', 'to',
]);

// Typo tolerance (2026-12-29: "demo pickuture bhej do" — customer
// picture ghalat likhe tab bhi maang samjho). Pehla harf wohi +
// edit distance <=2, sirf lambay media lafzon par, taake aam lafz
// galti se media na ban jayein.
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
const FUZZY_IMAGE = ['picture', 'photo', 'poster', 'tasveer', 'design'];
const FUZZY_VIDEO = ['video'];
function fuzzyKind(tok) {
  if (!tok || tok.length < 5) return null;
  for (const w of FUZZY_VIDEO) if (tok[0] === w[0] && editDistance(tok, w) <= 2) return 'video';
  for (const w of FUZZY_IMAGE) if (tok[0] === w[0] && editDistance(tok, w) <= 2) return 'image';
  return null;
}
function isDemoWord(tok) { return /^(demo|damo|demmo|deemo)$/.test(tok || ''); }

// Bhejne ke tamam aam andaaz (2026-12-31: "Kali website ka demo
// bhej de" par poster nahi aya). de/do/dain/dijiye/bhejo/bhejain
// sab ek hi maang hai, koi variant khamoshi na bane.
const SEND_VERBS = new Set([
  'bhej', 'bhejo', 'bhejein', 'bhejain', 'bhejen', 'bajo', 'bajain',
  'de', 'do', 'dein', 'dain', 'dijiye', 'dijye', 'dikha', 'dikhao',
  'dikhayein', 'dikhain', 'send', 'chahiye', 'chahye', 'milega',
  'milegi', 'milayga', 'karo', 'kar', 'please', 'plz',
]);
const SEND_VERB_RE = '(?:bhej|bhejo|bhejein|bhejain|bhejen|bajo|bajain|de|do|dein|dain|dijiye|dijye|dikha|dikhao|dikhayein|dikhain|send|chahiye|chahye|milega|milegi|milayga|karo|kar|please|plz)';

// Customer product ka naam apne andaaz mein likhta hai: "Kali"
// college ke liye (kaalij ki boli hui shakal), "colage/collage"
// aam ghaltiyan. Alias sirf scoring ke liye hai, asal lafz bhi
// rehta hai.
const TOKEN_ALIASES = {
  kali: 'college', kalij: 'college', kalej: 'college',
  colage: 'college', collage: 'college', collge: 'college',
  colege: 'college', onlin: 'online', resturent: 'restaurant',
  resturant: 'restaurant', clinik: 'clinic', websit: 'website',
  webiste: 'website', shoping: 'shopping',
};
function withAliases(tokSet) {
  const out = new Set(tokSet);
  for (const t of tokSet) if (TOKEN_ALIASES[t]) out.add(TOKEN_ALIASES[t]);
  return out;
}

function tokens(text) {
  return normalize(text).split(' ').filter(Boolean);
}

// "Demo bhej de please" bhi media maang hai (2026-12-28: demo lafz
// media trigger nahi tha, is liye poster ki jagah order field bhar gaya).
const DEMO_REQUEST = new RegExp('(\\b(demo|damo|demmo|deemo)\\b[^.?!]*\\b' + SEND_VERB_RE + '\\b|\\b(bhej|bhejo|bhejain|dikha|dikhao|send)\\b[^.?!]*\\b(demo|damo|demmo|deemo)\\b|^\\s*(demo|damo|demmo|deemo)\\s*[.!?]?\\s*$|ڈیمو)', 'i');
const URDU_MEDIA = /(تصویر|فوٹو|ویڈیو|ڈیمو)/;
const DESIGN_REQUEST = new RegExp('\\b(design|dezain|desgin|layout|sample|namuna|namoonah)\\b[^.?!]*\\b' + SEND_VERB_RE + '\\b|\\b(bhej|bhejo|bhejain|dikha|dikhao|send)\\b[^.?!]*\\b(design|dezain|layout|sample|namuna)\\b', 'i');
function wantsMedia(text) {
  const toks = tokens(text);
  if (toks.some((t) => MEDIA_WORDS.has(t) && !['design','dezain','desgin','layout','sample','namuna','namoonah'].includes(t))) return true;
  const hasSendVerb = toks.some((t) => SEND_VERBS.has(t));
  if (toks.some((t) => fuzzyKind(t) && (hasSendVerb || editDistance(t, 'design') > 2))) return true;
  // Demo + koi bhi bhejne wala lafz = media maang, picture ka lafz
  // ghalat likha ho ya ho hi na.
  if (toks.some(isDemoWord) && toks.some((t) => SEND_VERBS.has(t))) return true;
  return DESIGN_REQUEST.test(String(text || '')) || DEMO_REQUEST.test(String(text || '')) || URDU_MEDIA.test(String(text || ''));
}

function requestedKind(text) {
  const toks = tokens(text);
  if (toks.some((t) => VIDEO_WORDS.has(t) || fuzzyKind(t) === 'video') || /ویڈیو/.test(String(text || ''))) return 'video';
  if (toks.some((t) => IMAGE_WORDS.has(t) || fuzzyKind(t) === 'image') || /(تصویر|فوٹو)/.test(String(text || ''))) return 'image';
  // Sirf "demo bhej do" = poster/picture maang hai, video nahi.
  // Video tabhi jayegi jab customer saaf video/clip kahe.
  if (DEMO_REQUEST.test(String(text || ''))) return 'image';
  return null;
}

// Naam/keyword ke sirf khaas lafz; maang wale aam lafz hata kar.
function termTokens(term) {
  return [...new Set(tokens(term).filter((t) => !INTENT_WORDS.has(t) && !fuzzyKind(t) && !isDemoWord(t)))];
}

// With .lean(), Mongoose returns Buffer fields as BSON Binary objects, which
// Baileys cannot send (it crashes reading toString of undefined). Convert
// the stored bytes back into a real Node Buffer before returning.
// Poster "sent" record hota tha lekin customer ko nahi milta tha
// (2026-12-31 21:05 PKT). Payload ki asal shakal check karo:
// BSON Binary ko us ki asal lambai tak kaato, magic bytes se
// mimetype theek karo, kharab/khaali data par null (honest text).
function detectMediaType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'image', mimetype: 'image/jpeg', magic: 'jpeg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) return { kind: 'image', mimetype: 'image/png', magic: 'png' };
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return { kind: 'image', mimetype: 'image/webp', magic: 'webp' };
  if (buf.slice(0, 3).toString('ascii') === 'GIF') return { kind: 'image', mimetype: 'image/gif', magic: 'gif' };
  if (buf.slice(4, 8).toString('ascii') === 'ftyp') return { kind: 'video', mimetype: 'video/mp4', magic: 'mp4' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { kind: 'video', mimetype: 'video/webm', magic: 'webm' };
  return null;
}
function withBuffer(item) {
  if (!item || !item.data) return item;
  if (!Buffer.isBuffer(item.data)) {
    const bin = item.data;
    const raw = bin.buffer || bin;
    let buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    const len = typeof bin.length === 'function' ? bin.length() : (typeof bin.position === 'number' ? bin.position : buf.length);
    if (len > 0 && len < buf.length) buf = buf.slice(0, len);
    item.data = Buffer.from(buf);
  }
  const detected = detectMediaType(item.data);
  if (!detected) return null;
  item.magic = detected.magic;
  item.mimetype = detected.mimetype;
  item.kind = detected.kind;
  item.bytes = item.data.length;
  return item;
}

// Find the product media a customer is asking for, or null.
// A match needs media intent (picture/video/photo/tasveer...) plus the
// product's name (or most of its name + keyword tokens) in the message.
function pickMedia(items, text, contextProduct = '', historyText = '') {
  if (!wantsMedia(text)) return null;
  const msg = withAliases(new Set(tokens(text)));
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
  // Score item ke TAMAM naam/keyword lafzon par: mile hue lafz +
  // khaas lafz ka bonus. Qualify tab jab khaas lafz mile YA 2+ lafz
  // milein ("college website" — dono lafz doosri media/video mein
  // bhi hon tab bhi saaf pehchan hai; 2026-12-29 done-state retest
  // mein yehi maang null ho kar khamoshi bani thi). Akela aam lafz
  // ("website") kabhi qualify nahi — ad video wali ghalti wapas
  // nahi ayegi.
  const itemScore = (it, tokenSet) => {
    const own = new Set([it.name, ...(it.keywords || [])].filter(Boolean).flatMap(termTokens));
    const hit = [...own].filter((t) => tokenSet.has(t));
    if (!hit.length) return 0;
    const distinctiveHits = hit.filter((t) => tokenOwners.get(t) === 1).length;
    if (!distinctiveHits && hit.length < 2) return 0;
    return hit.length + distinctiveHits;
  };

  const sig = (it) => [it.name, ...(it.keywords || [])].join('|').toLowerCase();
  const scored = [];
  for (const it of eligible) {
    const score = itemScore(it, msg);
    if (score > 0) scored.push({ item: it, score });
  }

  if (scored.length) {
    scored.sort((a, b) => b.score - a.score);
    const top = scored[0].score;
    const tied = scored.filter((s) => top - s.score < 0.01);
    if (tied.length === 1) return tied[0].item;
    // Exact naam tie-break (2026-12-31 college demo): "College
    // Website" aur "School College Website" barabar score par tie
    // ho kar null de dete thay, halanke customer ne saaf college
    // manga tha. Jis ka poora naam message mein ho aur naam chhota
    // (zyada exact) ho, wohi jeete.
    const exact = tied
      .map((s) => ({ ...s, nameToks: termTokens(s.item.name || '') }))
      .filter((s) => s.nameToks.length && s.nameToks.every((t) => msg.has(t)))
      .sort((a, b) => a.nameToks.length - b.nameToks.length);
    if (exact.length && (exact.length === 1 || exact[0].nameToks.length < exact[1].nameToks.length)) return exact[0].item;
    // Duplicate upload (aik hi naam/keywords dobara) par andaza
    // nahi, wohi poster hai — pehla bhej do, khamoshi nahi.
    if (tied.every((s) => sig(s.item) === sig(tied[0].item))) return tied[0].item;
    // Barabar score par chalti baat ka context faisla karega; context
    // bhi na mile to andaze se pehli media nahi — null, taake bot
    // saaf poochhe konsi picture chahiye.
    const ctx = withAliases(new Set(tokens(`${contextProduct} ${historyText}`).filter((t) => t.length >= 4 && !INTENT_WORDS.has(t))));
    if (ctx.size) {
      const byContext = tied
        .map((s) => ({
          ...s,
          ctxScore: itemScore(s.item, ctx),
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
  // Chalti baat (history) purane order context se zyada taza hai:
  // pehle Online Shop ki baat, phir College ki, phir "demo bhej
  // de" — poster College ka jana chahiye, purana context nahi
  // jeetna chahiye. History score ko zyada wazan do.
  // "Iska demo bhej de" jaisi anaphora maang mein sab se taza
  // explicit topic jeetega (2026-12-31 20:53 PKT: college ki baat
  // ke baad bhi purana Online Shop poster gaya, kyun ke history
  // unordered token set thi aur stale order context score jod raha
  // tha). History ko message segments mein ulta scan karo: sab se
  // naye message mein jis media ka khaas (distinctive) lafz aye,
  // wohi current topic hai. Order context sirf tab, jab recent
  // history mein koi topic na mile.
  const eligibleOwners = new Map();
  for (const it of eligible) {
    const own = new Set([it.name, ...(it.keywords || [])].filter(Boolean).flatMap(termTokens));
    for (const t of own) eligibleOwners.set(t, (eligibleOwners.get(t) || 0) + 1);
  }
  const segments = String(historyText || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
  for (let i = segments.length - 1; i >= 0; i--) {
    const segToks = tokens(segments[i]).map((t) => TOKEN_ALIASES[t] || t);
    const candidates = [];
    for (const it of eligible) {
      const own = new Set([it.name, ...(it.keywords || [])].filter(Boolean).flatMap(termTokens));
      const distinctive = [...own].filter((t) => t.length >= 4 && eligibleOwners.get(t) === 1);
      const positions = distinctive.map((t) => segToks.indexOf(t)).filter((p) => p >= 0);
      if (positions.length) candidates.push({ item: it, firstPos: Math.min(...positions), hits: positions.length });
    }
    if (candidates.length === 1) return candidates[0].item;
    if (candidates.length > 1) {
      // Ek hi message mein kai topic hon to pehle zikr wala topic
      // aam tor par us message ka asal topic hota hai (bot jawab
      // "aapke college ke liye..." se shuru hota hai). Barabar
      // position par andaza nahi, score wale raste par jao.
      candidates.sort((a, b) => a.firstPos - b.firstPos || b.hits - a.hits);
      if (candidates[0].firstPos < candidates[1].firstPos) return candidates[0].item;
      break;
    }
  }

  const ctxTokens = [...new Set(tokens(contextProduct).filter((t) => t.length >= 4 && !INTENT_WORDS.has(t)))];
  const histTokens = [...new Set(tokens(historyText).filter((t) => t.length >= 4 && !INTENT_WORDS.has(t)))];
  if (ctxTokens.length || histTokens.length) {
    const ctxSet = withAliases(new Set(ctxTokens));
    const histSet = withAliases(new Set(histTokens));
    const ctxScored = eligible
      .map((it) => ({ item: it, score: itemScore(it, histSet) * 2 + itemScore(it, ctxSet) }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score);
    if (!ctxScored.length) return null;
    const tiedCtx = ctxScored.filter((s) => ctxScored[0].score - s.score < 0.01);
    if (tiedCtx.length === 1) return tiedCtx[0].item;
    // Context tie par bhi exact chhota naam jeete (College Website
    // vs School College Website, generic "Website demo bhej do").
    const exactCtx = tiedCtx
      .map((s) => ({ ...s, nameToks: termTokens(s.item.name || '') }))
      .filter((s) => s.nameToks.length && s.nameToks.every((t) => histSet.has(t) || ctxSet.has(t)))
      .sort((a, b) => a.nameToks.length - b.nameToks.length);
    if (exactCtx.length && (exactCtx.length === 1 || exactCtx[0].nameToks.length < exactCtx[1].nameToks.length)) return exactCtx[0].item;
    // Duplicate poster tie = wohi poster, pehla bhej do.
    if (tiedCtx.every((s) => sig(s.item) === sig(tiedCtx[0].item))) return tiedCtx[0].item;
    // Barabar context score = andaza nahi, honest fallback.
    return null;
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
  if (!wantsMedia(text)) return null;
  // Pehle sirf metadata (naam/keywords/kind) — har media ka data
  // (ad video ke MBs) har maang par load karna slow/crash risk hai.
  // Chuni hui media ka data alag se lo; data khaali ho to null,
  // taake caller honest text bhejay, khamoshi nahi.
  // DB latke to bhi khamoshi nahi: timeout par null, caller honest
  // text fallback bhejega (2026-12-29 demo silence audit).
  let items;
  try {
    items = await withTimeout(ProductMedia.find({ userId }).select('-data').lean(), 8000, 'media list');
  } catch (e) {
    console.warn('Product media list failed:', e?.message || e);
    return null;
  }
  const picked = pickMedia(items, text, contextProduct, historyText);
  if (!picked) return null;
  let full;
  try {
    full = picked._id
      ? await withTimeout(ProductMedia.findOne({ _id: picked._id, userId }).lean(), 8000, 'media data')
      : picked;
  } catch (e) {
    console.warn('Product media data failed:', e?.message || e);
    return null;
  }
  if (!full || !full.data || !full.data.length) return null;
  return withBuffer(full);
}

module.exports = { findMediaForMessage, wantsMedia, requestedKind, pickMedia, detectMediaType, withBuffer };
