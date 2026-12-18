// Collection/list/color/photo jawab (2026-12-18 live transcript):
// WhatsApp par hi naam+price list, website deflection nahi; rang sirf
// product ke naam/description/keywords se, invent kabhi nahi.
const { matchProductScored, extractColors, canonicalTokens } = require('./productMatch');

// Wazeh order jumla customerCare price-loop mein nahi phanse ga —
// orderFlow naam/address/phone lega (2026-12-18: "kala suit order
// karna hai" par bot phir "order karna hai likh dein" bol raha tha).
const CATALOG = /\b(catalog|catalogue|menu|collection|product list|products list|list dikhao|list bhejo|sari products|saari products|kya kya hai|items dikhayein|kaun si product|kaunsi product|konsi product|konsi products|kaun kaun si|kya sell|kaya sell|kia sell|kya bechte|kaya bechte|kya milta hai|products available|product available hain|available hain|dikhao|dikha dein|dikha do)\b/i;
const COLOR_Q = /\b(color|colors|colour|colours|rang)\b|رنگ/i;
const PHOTO_Q = /\b(photo|photos|foto|tasveer|tasveerein|picture|pictures|pic|pics|image|images)\b|تصویر/i;
const EXPLICIT_ORDER = /\b(order karna hai|order kar dein|order kar do|order karo|order karna|book kar dein|book kar do|book karo|booking kar|mangwana hai)\b/i;

function productLine(p) {
  return `• ${p.name}${p.price ? ` — Rs. ${p.price}` : ''}${p.stock > 0 ? ' (available)' : p.stock === 0 ? ' (stock khatam)' : ''}`;
}
// "suit ki collection/photo" jaisi maang par sirf wohi products jin ke
// naam/category mein woh lafz hai; warna poori list (max 15).
function relevantProducts(text, products) {
  const stop = new Set(['collection','photo','photos','foto','tasveer','picture','dikhao','dikha','bhejo','bajo','available','product','products','list','color','colors','colour','rang','kaun','konsi','hain','hai','maujud','mojood','pass','paas','aapke','aap','ki','ka','ke','mein','sell','karte','hain']);
  const toks = canonicalTokens(text).filter((t) => !stop.has(t));
  if (!toks.length) return products;
  const hit = products.filter((p) => {
    const pt = new Set(canonicalTokens(`${p.name} ${p.category || ''} ${p.keywords || ''}`));
    return toks.some((t) => pt.has(t));
  });
  return hit.length ? hit : products;
}
function catalogReply(text, products, intro = 'Hamari products ye hain:') {
  const lines = relevantProducts(text, products).slice(0, 15).map(productLine);
  return `${intro}\n${lines.join('\n')}\n\nJo pasand aye, us ka naam likh dein — main order note kar dunga.`;
}
function colorReply(text, products, contextProduct) {
  const matched = matchProductScored(text, products);
  const specific = (matched && matched.score >= 4) ? matched.product : contextProduct;
  if (specific) {
    const colors = extractColors(specific);
    if (colors.length) {
      return `${specific.name}${specific.price ? ` — Rs. ${specific.price}` : ''} mein ye rang darj hain: ${colors.join(', ')}. Order karne ke liye product ka naam likh dein.`;
    }
    const others = products.filter((p) => p.name !== specific.name && extractColors(p).length);
    const list = others.length ? `\nRangon wali products ye hain:\n${others.slice(0, 15).map((p) => `${productLine(p)} — rang: ${extractColors(p).join(', ')}`).join('\n')}` : '';
    return `${specific.name}${specific.price ? ` — Rs. ${specific.price}` : ''} ke rang hamari list mein darj nahi hain, is liye main rang invent nahi karunga.${list}\nJo pasand aye, us ka naam likh dein.`;
  }
  const colored = products.filter((p) => extractColors(p).length);
  if (colored.length) {
    return `Hamare paas rangon ke saath ye products hain:\n${colored.slice(0, 15).map((p) => `${productLine(p)} — rang: ${extractColors(p).join(', ')}`).join('\n')}\nJo pasand aye, us ka naam likh dein.`;
  }
  return catalogReply(text, products, 'Hamari products ye hain (rang list mein darj nahi, is liye invent nahi karunga):');
}
function photoReply(text, products) {
  return catalogReply(text, products, 'Ye rahi hamari collection — naam aur price ke saath:');
}

module.exports = { catalogReply, colorReply, photoReply, productLine, relevantProducts, CATALOG, COLOR_Q, PHOTO_Q, EXPLICIT_ORDER };
