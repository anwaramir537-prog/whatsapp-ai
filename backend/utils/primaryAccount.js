// Ek WhatsApp number = ek hi seller account jawab de (2026-12-27
// quality retest: global claim ke baad ek jawab to aya, lekin kabhi
// sahi FAQ wala, kabhi khaali/purane account wala canned/generic —
// wohi number do account par connected tha aur khaali account race
// jeet kar claim kar leta tha, phir us ke paas FAQ/products/media
// hi nahi thay).
//
// Faisla data ki richness par hai: jis account ke paas asal FAQ +
// products + media hain wohi primary hai. Khaali duplicate kabhi
// claim nahi karega, is liye sahi account hamesha jawab dega.
// Tie ho to purana account (pehle bana hua) primary — deterministic,
// har message par wohi faisla, race nahi.
function richness(c) {
  const faq = Number(c?.faqCount) || 0;
  const products = Number(c?.productCount) || 0;
  const media = Number(c?.mediaCount) || 0;
  return faq * 2 + products * 3 + media * 2;
}

function choosePrimaryAccount(candidates) {
  const list = (Array.isArray(candidates) ? candidates : [])
    .filter((c) => c && c.userId);
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => {
    const d = richness(b) - richness(a);
    if (d !== 0) return d;
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : Infinity;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : Infinity;
    if (ta !== tb) return ta - tb;
    return String(a.userId).localeCompare(String(b.userId));
  });
  return sorted[0];
}

function isPrimaryAccount(userId, candidates) {
  const primary = choosePrimaryAccount(candidates);
  if (!primary) return true; // maloomat na ho to jawab roko mat
  return String(primary.userId) === String(userId);
}

module.exports = { richness, choosePrimaryAccount, isPrimaryAccount };
