// Bilingual product matching for ANY seller sheet (Nasir, 2026-12-18):
// customer says "black suit", seller's Excel says "Kale Suit" — same
// cheez hai. Har seller ki sheet different hoti hai (kapray, electronics,
// cosmetics...), is liye matching sirf exact alfaaz par nahi chal sakti:
// English/Urdu synonyms, Urdu script, aur halki spelling ghalti (fuzzy)
// sab normalize karke match karo. Price/stock phir bhi sirf seller ki
// apni list se aata hai — match na ho to guess kabhi nahi.

// Canonical token -> saari shaklein jo customer/seller likh sakta hai.
const SYNONYMS = {
  // Rang (colors)
  kala: ['black', 'kala', 'kale', 'kaala', 'kaale', 'کالا', 'کالے', 'سیاہ'],
  safed: ['white', 'safed', 'safaid', 'سفید'],
  laal: ['red', 'laal', 'lal', 'لال', 'سرخ'],
  neela: ['blue', 'neela', 'nila', 'نیلا'],
  hara: ['green', 'hara', 'sabz', 'ہرا', 'سبز'],
  peela: ['yellow', 'peela', 'pila', 'پیلا'],
  gulabi: ['pink', 'gulabi', 'گلابی'],
  bhoora: ['brown', 'bhoora', 'bhura', 'بھورا'],
  slate: ['grey', 'gray', 'slate', 'sarmaee', 'سرمئی'],
  narangi: ['orange', 'narangi', 'نارنجی'],
  jamni: ['purple', 'jamni', 'baingani', 'جامنی', 'بینگنی'],
  sunehra: ['golden', 'gold', 'sunehra', 'سنہرا'],
  chandi: ['silver', 'chandi', 'چاندی'],
  maroon: ['maroon', 'mehroon'],
  beige: ['beige', 'biscuit'],
  navy: ['navy'],
  olive: ['olive', 'mehndi'],
  ferozi: ['ferozi', 'turquoise', 'aqua'],
  peach: ['peach', 'aaru'],
  // Kapray (clothing)
  suit: ['suit', 'سوٹ'],
  lawn: ['lawn', 'lawan', 'لان'],
  cotton: ['cotton', 'suti'],
  chiffon: ['chiffon', 'shafoon'],
  kurta: ['kurta', 'kurti', 'کرتا', 'کرتی'],
  kameez: ['kameez', 'qameez', 'قمیض'],
  shalwar: ['shalwar', 'salwar', 'شلوار'],
  dupatta: ['dupatta', 'chunri', 'دوپٹہ'],
  frock: ['frock', 'فراک'],
  shirt: ['shirt', 'شرٹ'],
  pant: ['pant', 'pants', 'trouser', 'پینٹ'],
  jeans: ['jeans', 'jean', 'جینز'],
  jacket: ['jacket', 'جیکٹ'],
  shawl: ['shawl', 'شال'],
  kapra: ['kapra', 'kapray', 'cloth', 'fabric', 'کپڑا', 'کپڑے'],
  ladies: ['ladies', 'women', 'woman', 'female', 'auraton', 'لیڈیز'],
  gents: ['gents', 'men', 'man', 'male', 'mardon', 'جینٹس'],
  bachon: ['bachon', 'bachay', 'kids', 'kid', 'children', 'child', 'بچوں'],
  // Electronics / aam cheezein
  mobile: ['mobile', 'phone', 'smartphone', 'موبائل', 'فون'],
  charger: ['charger', 'چارجر'],
  cable: ['cable', 'wire', 'کیبل'],
  earbuds: ['earbuds', 'earbud', 'airpods', 'ایئربڈز'],
  headphone: ['headphone', 'headphones', 'ہیڈفون'],
  watch: ['watch', 'ghari', 'گھڑی'],
  fan: ['fan', 'pankha', 'پنکھا'],
  // Cosmetics / beauty
  cream: ['cream', 'کریم'],
  lipstick: ['lipstick', 'لپ اسٹک'],
  perfume: ['perfume', 'itar', 'attar', 'fragrance', 'پرفیوم', 'عطر'],
  shampoo: ['shampoo', 'شیمپو'],
  soap: ['soap', 'sabun', 'صابن'],
  // Size / type
  bara: ['bara', 'bari', 'large', 'big', 'بڑا', 'بڑی'],
  chota: ['chota', 'choti', 'small', 'چھوٹا', 'چھوٹی'],
  naya: ['naya', 'nayi', 'new', 'نیا', 'نئی'],
};

const CANON = new Map();
for (const [canonical, forms] of Object.entries(SYNONYMS)) {
  for (const f of forms) CANON.set(f, canonical);
}

function rawTokens(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/[\s-]+/)
    .filter(Boolean);
}

// Token ko canonical shakl mein lao: black/kale/کالے -> kala.
function canonicalToken(tok) {
  return CANON.get(tok) || tok;
}

function canonicalTokens(s) {
  return rawTokens(s).map(canonicalToken).filter((w) => w.length > 2 || CANON.has(w));
}

// Halki spelling ghalti: "sute"/"kurtta"/"mobail" jaisi. Sirf lambay
// alfaaz par, aik edit tak — ghalat product guess karne se behtar hai
// match na ho.
function editDistanceAtMost1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function tokenMatches(queryTok, productTok) {
  if (queryTok === productTok) return true;
  if (queryTok.length >= 5 && productTok.length >= 5 && editDistanceAtMost1(queryTok, productTok)) return true;
  return false;
}

// Score: query ke kitne tokens product ke naam/category/keywords mein
// mile. Naam wale match ko zyada wazan (category aam hoti hai).
function scoreProduct(queryTokens, product) {
  const nameToks = canonicalTokens(product.name);
  const otherToks = canonicalTokens(`${product.category || ''} ${product.keywords || ''} ${product.description || ''}`);
  let score = 0;
  for (const q of queryTokens) {
    if (nameToks.some((t) => tokenMatches(q, t))) score += 2;
    else if (otherToks.some((t) => tokenMatches(q, t))) score += 1;
  }
  return score;
}

// Best product ya null. Tie par null — agent poochhe ga, guess nahi
// kare ga (ghalat product ka order sab se bura hai).
function matchProduct(hint, products) {
  if (!hint || !Array.isArray(products) || !products.length) return null;
  const q = [...new Set(canonicalTokens(hint))];
  if (!q.length) return null;
  // Exact naam hamesha jeet-ta hai (purani state revalidation: 'Kale Suit'
  // vs 'Kale Suit Premium' tie par order rukna nahi chahiye).
  const hintNorm = canonicalTokens(hint).join(' ');
  const exact = products.find((p) => p && p.name && canonicalTokens(p.name).join(' ') === hintNorm);
  if (exact) return exact;
  let best = null, bestScore = 0, tied = false;
  for (const p of products) {
    if (!p || !p.name) continue;
    const score = scoreProduct(q, p);
    if (score > bestScore) { best = p; bestScore = score; tied = false; }
    else if (score === bestScore && score > 0) tied = true;
  }
  return best && bestScore >= 2 && !tied ? best : null;
}

function matchProductScored(hint, products) {
  const best = matchProduct(hint, products);
  if (!best) return null;
  const q = [...new Set(canonicalTokens(hint))];
  return { product: best, score: scoreProduct(q, best) };
}

module.exports = { matchProduct, matchProductScored, canonicalTokens, canonicalToken, scoreProduct, extractColors };

const COLOR_KEYS = ['kala','safed','laal','neela','hara','peela','gulabi','bhoora','slate','narangi','jamni','sunehra','chandi','maroon','beige','navy','olive','ferozi','peach'];
// Product ke naam/description/keywords mein jo rang waqai darj hain,
// sirf wohi — rang invent kabhi nahi (2026-12-18: color sawal par bot
// website bhej deta tha / ghalat product pakra deta tha).
function extractColors(product) {
  if (!product) return [];
  const toks = new Set(canonicalTokens(`${product.name || ''} ${product.description || ''} ${product.keywords || ''}`));
  return COLOR_KEYS.filter((c) => toks.has(c));
}
