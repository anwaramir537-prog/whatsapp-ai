// Order Agent core (Nasir, 2026-12-16): pure, testable logic for taking a
// WhatsApp order end to end. No DB, no network here — orderFlow.js is the
// adapter that loads state/products, calls transition(), and saves.
//
// Safety rules baked in:
// - Price/stock only ever come from the seller's own Products list.
//   An unmatched/garbage product NEVER becomes an order (2026-12-18
//   live bug WA-524005: voice-transcription garbage was confirmed).
//   The agent asks for clarification / escalates instead.
// - Discount / refund / payment disputes are never decided by the agent:
//   transition() returns action 'escalate' so the seller is alerted.
// - Incomplete details are re-asked, never guessed.

const { matchProduct, scoreProduct, canonicalTokens } = require('../utils/productMatch');
const { isServiceProduct } = require('../utils/serviceType');
const { rememberProduct, resolveContextProduct, resolveCandidates } = require('./productContext');

const QTY_WORDS = {
  ek: 1, aik: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4,
  four: 4, paanch: 5, panch: 5, five: 5, chhe: 6, six: 6, saat: 7, seven: 7,
  aath: 8, eight: 8, nau: 9, nine: 9, dus: 10, das: 10, ten: 10,
};

const ORDER_WORDS = /\b(order|book|booking|mangwana|mangwa|bhej|bhejo|bajo|bhejdo|bhej dein|bhej den|bhej do)\b|آرڈر|بکنگ|بھیج/i;
const WANT_WORDS = /\b(chahiye|chahye|chieay|chaiye|lena hai|leina hai|banvani|banwani|banani|banwana|banwayein)\b|\b(mujay|mujhe|mujhy|muje)\b[^.?!]*\b(ha|hai|chahiye|chahye)\b/i;
const CANCEL = /\b(cancel|rehne dein|rehne do|nahi chahiye|nahin chahiye|band karein)\b/i;
const YES = /^(haan|han|ji|yes|theek|theek hai|ok|okay|confirm|bilkul|sahi hai|g)\b/i;
const NO = /^(nahi|nahin|no|galat|ghalat)\b/i;
const STATUS_QUERY = /\b(mera order|order status|order kahan|parcel kahan|delivery kab|order kab|tracking)\b/i;
// Product context ke follow-ups: ye jumlay akelay product nahi hain,
// pichli baat ke context mein samjhe jate hain (2026-12-18 bug:
// "order karna hai" ko bot ne product ka naam samajh liya tha).
const FOLLOWUP_ORDER = /\b(order karna hai|order kar dein|order kar do|order karo|book kar dein|book kar do|book karo|booking kar|haan chahiye|han chahiye|yehi chahiye|yeh wala chahiye|ye wala|yehi wala|theek hai bhej dein|bhej dein|mangwa dein)\b/i;
const EXPLICIT_CHANGE = /\b(actually|asal mein|nahi woh nahi|woh nahi|us ki jagah|iski jagah|change kar|badal|dusra chahiye|doosra chahiye)\b/i;
const QUANTITY_ONLY = /^\s*(quantity|qty|adad)?\s*[:\-]?\s*(\d{1,2}|ek|aik|do|teen|char|chaar|paanch|panch|chhe|saat|aath|nau|dus|das)\s*(piece|pieces|adad)?\s*$/i;

// Bot ki apni bheji hui summary/confirmation customer forward/paste kar
// de to woh NAYA order nahi hai (2026-12-18 bug ki jad).
const BOT_TEXT = /(order ki tafseel ye hai|mubarak ho! aap ka order confirm|confirm karne ke liye ["']?haan|aap ka order number hai\s*:\s*WA-|product\s*:[^\n]*\n\s*quantity\s*:|bohat shukriya! .* note kar liya\. ab apna naam|ji haan,? .* available hai|order karne ke liye ["']?order karna hai["']? likh dein|hamari list mein nahi mila|ye product hamari list mein samajh nahi aya|shukriya message ke liye|availability main hamari team se confirm|team jald aap se rabta karegi|main hamari team ko bata deta hun|stock filhal khatam hai|hamari products ye hain|is ki price rs\.?\s*[\d,]+ hai)/i;
const BOT_TEXT_URDU = /(جی ہاں.*اویلیبل|لسٹ میں نہیں ملا|شکریہ پیغام کے لیے|ٹیم.*رابطہ کرے گی|آرڈر کرنے کے لیے.*لکھ دیں|اس کی پرائز|اسٹاک.*ختم ہے)/;
function isBotEcho(text) { const t = String(text || ''); return BOT_TEXT.test(t) || BOT_TEXT_URDU.test(t); }

// Naam/address mein bot-jumlay, sawal ya transcription-garbage aye to
// qabool nahi — dobara poochho, phir park + seller alert.
const GARBAGE_PHRASE = /(shukriya message|message ke liye|confirm kar|jawab deta|jawab degi|tafseel|quantity|order number|note kar liya|likh dein|bhej do|bhejo number|stars? pe|record|airport)/i;
const NAME_STOP = new Set(['record','airport','star','stars','number','product','quantity','address','phone','order','message','shukriya','confirm','tafseel','naam','bhejo','bhej','likh','dein','kya','hai','hoon','deta','deti','wala','wali','team','delivery','parcel','ok','okay','haan','han','nahi','nahin','theek','yes','no','g','ji','bilkul','sahi','acha','achha','mujhe','chahiye','chieay','chahye','suit','kurta','kapray','kapra']);
// Naam naram check (2026-12-18): 'Ali', 'Nargis Baby', 'Nargis Bibi'
// jaisay asal naam qabool. 'Ok'/'haan' jaisa jawab, digits, bot-jumla
// ya product ka naam kabhi customer ka naam nahi.
function isSaneName(text, product = '') {
  const t = String(text || '').trim();
  if (t.length < 2 || t.length > 60 || /\d/.test(t) || GARBAGE_PHRASE.test(t) || isBotEcho(t)) return false;
  const words = t.toLowerCase().replace(/[^\p{L}\s'-]/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 5) return false;
  if (words.some((w) => w.length < 2 || NAME_STOP.has(w))) return false;
  const productWords = new Set(String(product || '').toLowerCase().split(/[^a-z]+/).filter(Boolean));
  if (words.some((w) => productWords.has(w))) return false;
  // Jumla-numa naam (verb wale alfaaz) reject.
  if (/\b(kar|karo|karein|deta|deti|hoon|hai|hain|chahiye|chieay|bhejein|likhein|mujhe)\b/i.test(t)) return false;
  return true;
}
const ADDRESS_SIGNAL = /\b(house|ghar|makan|makaan|gali|mohalla|muhalla|road|street|block|sector|town|colony|near|paas|pas|chowk|bazaar|bazar|village|gaon|tehsil|district|zila|flat|floor|plaza|market|phase|avenue|lane|main)\b/i;
const CITY_SIGNAL = /\b(lahore|karachi|islamabad|rawalpindi|faisalabad|multan|peshawar|quetta|gujranwala|sialkot|hyderabad|bahawalpur|sargodha|sukkur|abbottabad|mardan|gujrat|jhang|rahim yar khan|sahiwal|okara|kasur|sheikhupura|jhelum|chakwal|attock|mirpur|muzaffarabad)\b/i;
function isSaneAddress(text) {
  const t = String(text || '').trim();
  if (t.length < 12 || t.length > 140 || GARBAGE_PHRASE.test(t)) return false;
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length < 3 || words.length > 16) return false;
  if (/\?/.test(t)) return false;
  if (/\b(shukriya|confirm|jawab|message|tafseel|quantity|hoon|deta hun|deti hun)\b/i.test(t)) return false;
  // Product maangne wala jumla address nahi (live bug: 'Mujhe Kale suit chieay').
  if (/\b(mujhe|mujhy|chahiye|chieay|chahye|bhej do|bhej dein|lena hai|leina hai|mangwana|order karna)\b/i.test(t)) return false;
  // Asal address ki nishani lazmi: ghar/gali/mohalla/sheher ya number+alfaaz.
  const hasSignal = ADDRESS_SIGNAL.test(t) || CITY_SIGNAL.test(t) || (/\d/.test(t) && words.length >= 4);
  if (!hasSignal) return false;
  return true;
}

// Demo/picture maang har stage par media hai, field ka jawab nahi
// (2026-12-28 retest: "Demo bhej de please" business naam ban gaya tha,
// booking ke baad "Demo ki picture bhejo" par picture nahi gayi).
const MEDIA_WORDS_RE = /\b(picture|pictures|photo|photos|foto|fotos|pic|pics|image|images|video|videos|vedio|vedios|poster|sample|tasveer|tasaveer|tasvir|tasver)\b/i;
const DEMO_REQUEST = /(\bdemo\b[^.?!]*\b(bhej|bhejo|bhejein|bajo|de|do|dein|dikha|dikhayein|dikhao|chahiye|please|plz)\b|\b(bhej|bhejo|dikha|dikhao)\b[^.?!]*\bdemo\b|^\s*demo\s*[.!]?\s*$)/i;
function isMediaRequest(text) {
  const t = String(text || '');
  return MEDIA_WORDS_RE.test(t) || DEMO_REQUEST.test(t);
}

// Business/college naam: request/sawal jumla kabhi naam nahi.
const BUSINESS_STOP = new Set(['demo','picture','photo','poster','bhej','bhejo','bhejein','please','plz','price','rate','qeemat','kitna','kitni','kitne','kya','kaya','mujhe','chahiye','chahye','banvani','banwani','hai','hain','de','do','dein','dikhao','dikha','order','confirm','haan','nahi','number','phone','whatsapp']);
function isSaneBusinessName(text) {
  const t = String(text || '').trim();
  if (t.length < 2 || t.length > 80 || /\?/.test(t) || isMediaRequest(t) || isBotEcho(t) || GARBAGE_PHRASE.test(t)) return false;
  if (normalizePhone(t)) return false; // number naam nahi
  const words = t.toLowerCase().replace(/[^\p{L}\s'&-]/gu, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 7) return false;
  if (words.some((w) => BUSINESS_STOP.has(w))) return false;
  return true;
}

// Money decisions the agent must never make alone.
const ESCALATION = [
  { reason: 'Customer discount maang raha hai.', re: /\b(discount|kam kar|kam karo|qeemat kam|price kam|offer lagao|sasta)\b/i },
  { reason: 'Customer refund maang raha hai.', re: /\b(refund|paisay wapis|paise wapis|paisay wapas|paise wapas|return karna|wapis karna)\b/i },
  { reason: 'Customer payment ki baat kar raha hai.', re: /\b(payment kar di|payment bhej|advance bhej|jazzcash|easypaisa|screenshot bhej)\b/i },
];

function needsEscalation(text) {
  const hit = ESCALATION.find((e) => e.re.test(String(text || '')));
  return hit ? hit.reason : null;
}

function isStatusQuery(text) {
  return STATUS_QUERY.test(String(text || ''));
}

function extractQuantity(text) {
  const t = String(text || '').toLowerCase();
  const digit = t.match(/\b(\d{1,2})\b(?!\s*(rupees|rs|%))/);
  if (digit) {
    const n = parseInt(digit[1], 10);
    if (n >= 1 && n <= 99) return n;
  }
  for (const [word, n] of Object.entries(QTY_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(t)) return n;
  }
  return null;
}

const FILLER = /\b(yaar|yar|aapse|aap se|banvani|banwani|banani|banwana|mujhe|mujhy|mujay|muje|ha|please|plz|order|book|booking|karna|karna hai|karein|karo|kar dein|kar do|mangwana|mangwa|bhej|bhejo|bajo|bhejdo|do|dein|dena|chahiye|chahye|chieay|chaiye|lena|hai|ye|yeh|wala|wali|piece|pieces|adad|ka|ki|ke|liye|liyeh|waste|mere|meri|mera|apni|apna|apne)\b/gi;

function productHint(text) {
  const hint = String(text || '')
    .replace(/\b\d{1,2}\b/g, ' ')
    .replace(new RegExp(`\\b(${Object.keys(QTY_WORDS).join('|')})\\b`, 'gi'), ' ')
    .replace(FILLER, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return hint.length >= 3 ? hint : '';
}

// "2 kaale suit bhej do" / "order karna hai" / "ek piece chahiye"
function parseOrderIntent(text) {
  const t = String(text || '');
  const quantity = extractQuantity(t);
  const hint = productHint(t);
  const intent =
    ORDER_WORDS.test(t) ||
    (WANT_WORDS.test(t) && (quantity !== null || hint.length >= 3) && !/\b(price|qeemat|rate|maloomat|info)\b/i.test(t));
  return { intent, quantity, productHint: intent ? hint : '' };
}

// Pakistani mobile har aam format mein qabool karo (Nasir live bug
// 2026-12-17: number qabool na honay par bot loop mein phans gaya tha):
// 03xxxxxxxxx, 03xx-xxxxxxx, spaces, +92/92/0092 3xx..., Urdu/Arabic
// digits (۰۱۲۳ / ٠١٢٣), jumlay ke andar number, aur voice se suna hua
// digit-by-digit (sifar teen aik aik...). Hamesha "03xxxxxxxxx" return.
function toAsciiDigits(text) {
  return String(text || '').replace(/[\u0660-\u0669\u06F0-\u06F9\uFF10-\uFF19]/g, (ch) => {
    const c = ch.charCodeAt(0);
    if (c >= 0x0660 && c <= 0x0669) return String(c - 0x0660);
    if (c >= 0x06F0 && c <= 0x06F9) return String(c - 0x06F0);
    return String(c - 0xFF10);
  });
}

const DIGIT_WORDS = {
  sifar: '0', shunya: '0', zero: '0', ek: '1', aik: '1', one: '1',
  do: '2', two: '2', teen: '3', three: '3', char: '4', chaar: '4', four: '4',
  paanch: '5', panch: '5', five: '5', chhe: '6', chhay: '6', six: '6',
  saat: '7', seven: '7', aath: '8', eight: '8', nau: '9', nine: '9',
  'صفر': '0', 'ایک': '1', 'دو': '2', 'تین': '3', 'چار': '4',
  'پانچ': '5', 'چھ': '6', 'سات': '7', 'آٹھ': '8', 'نو': '9',
};

function canonicalPhone(digits) {
  let n = String(digits || '');
  if (n.startsWith('0092')) n = '0' + n.slice(4);
  else if (n.startsWith('92') && n.length === 12) n = '0' + n.slice(2);
  else if (/^3\d{9}$/.test(n)) n = '0' + n; // 0 ke baghair 3xx...
  return /^03\d{9}$/.test(n) ? n : null;
}

function normalizePhone(text) {
  const ascii = toAsciiDigits(text);
  // 1) Jumlay ke andar phone-jaisa hissa dhoondo (spaces/dash/() ke saath).
  const embedded = ascii.match(/(?:\+?92|0092|0)?[\s\-()]*3\d(?:[\s\-()]*\d){8}/);
  if (embedded) {
    const found = canonicalPhone(embedded[0].replace(/\D/g, ''));
    if (found) return found;
  }
  // 2) Poora text sirf digits samajh kar.
  const whole = canonicalPhone(ascii.replace(/\D/g, ''));
  if (whole) return whole;
  // 3) Voice-transcribed digit words: sifar teen aik aik...
  const tokens = ascii.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let run = '';
  let best = '';
  for (const t of tokens) {
    if (DIGIT_WORDS[t] !== undefined) { run += DIGIT_WORDS[t]; if (run.length > best.length) best = run; }
    else if (/^\d+$/.test(t)) { run += t; if (run.length > best.length) best = run; }
    else run = '';
  }
  if (best.length >= 10) return canonicalPhone(best.slice(-12)) || canonicalPhone(best);
  return null;
}

function makeOrderNumber(seed) {
  const base = String(seed || `${Date.now()}${Math.random()}`).replace(/[^a-z0-9]/gi, '');
  return `WA-${base.slice(-6).toUpperCase().padStart(6, '0')}`;
}

function blankState() {
  return { step: 'product', product: '', productId: null, unitPrice: null, quantity: null, name: '', address: '', phone: '', phoneAttempts: 0, productAttempts: 0, nameAttempts: 0, addressAttempts: 0, parkedOrderId: null, lastOrderNumber: '', lastOrderKey: '', service: false, businessName: '', businessAttempts: 0 };
}

function nextMissing(state) {
  if (!state.product) return 'product';
  // Service/digital order: quantity, parcel aur delivery address
  // nahi hota. Business/college ka naam + WhatsApp number bas.
  if (state.service) {
    if (!state.businessName) return 'business';
    if (!state.phone) return 'phone';
    return 'confirm';
  }
  if (!state.quantity) return 'quantity';
  if (!state.name) return 'name';
  if (!state.address) return 'address';
  if (!state.phone) return 'phone';
  return 'confirm';
}

// Service intro universal hai (Nasir 2026-12-28: seller koi bhi FAQ
// dal sakta hai, har seller web developer nahi). Demo-first/advance
// jaisi koi baat hardcode nahi — woh seller ki apni FAQ ka jawab hai,
// customer poochhe to FAQ/smartReply wahi batayega.
function serviceIntro(state, faqText = '') {
  const price = state.unitPrice ? ` Price Rs. ${Number(state.unitPrice).toLocaleString('en-PK')} hai.` : '';
  return `Bohat shukriya! "${state.product}" note kar liya.${price} `;
}

function askFor(step, state) {
  switch (step) {
    case 'product': return 'Bohat shukriya! Main aap ka order note kar leta hun. Aap konsi cheez order karna chahenge? Product ka naam likh dein.';
    case 'quantity': return 'Kitni quantity chahiye? Sirf number likh dein, masalan 1 ya 2.';
    case 'business': return 'Apna naam ya apne business ka naam likh dein.';
    case 'name': return 'Ab apna naam likh dein, taake parcel par sahi naam likha jaye.';
    case 'address': return 'Shukriya. Ab apna mukammal address likh dein (ghar number, gali/mohalla, sheher), taake delivery asaan ho.';
    case 'phone': return state.service ? 'Ab apna WhatsApp number likh dein (masalan 03001234567), taake tafseel bhej sakain.' : 'Ab apna mobile number likh dein (masalan 03001234567), taake delivery wala rabta kar sake.';
    default: return '';
  }
}

function confirmText(state) {
  if (state.service) {
    const lines = ['Tafseel ye hai:', `Service: ${state.product}`];
    if (state.unitPrice) lines.push(`Price: Rs. ${Number(state.unitPrice).toLocaleString('en-PK')}`);
    lines.push(`Naam/Business: ${state.businessName}`, `WhatsApp: ${state.phone}`);
    lines.push('', 'Kya ye theek hai? Confirm karne ke liye "haan" likh dein, ya tabdeeli ke liye "nahi" likh dein.');
    return lines.join('\n');
  }
  const lines = ['Order ki tafseel ye hai:', `Product: ${state.product}`, `Quantity: ${state.quantity}`];
  if (state.unitPrice) {
    lines.push(`Price: Rs. ${state.unitPrice} x ${state.quantity} = Rs. ${state.unitPrice * state.quantity}`);
  }
  lines.push(`Naam: ${state.name}`, `Address: ${state.address}`, `Phone: ${state.phone}`);
  lines.push('', 'Kya ye theek hai? Confirm karne ke liye "haan" likh dein, ya tabdeeli ke liye "nahi" likh dein.');
  return lines.join('\n');
}

// Media bhejne ke baad flow wahin se resume ho jahan ruka tha.
function resumePrompt(state) {
  if (!state || !state.step) return '';
  if (state.step === 'done') return ''; // purani booking caption mein dobara kabhi nahi (2026-12-28 retest)
  if (state.step === 'confirm') return 'Upar wali tafseel theek hai to "haan" likh dein.';
  if (['product','quantity','business','name','address','phone'].includes(state.step)) return askFor(state.step, state);
  return '';
}

function applyProduct(state, hint, products) {
  const matched = matchProduct(hint, products);
  if (matched) {
    if (matched.stock !== undefined && matched.stock !== null && Number(matched.stock) <= 0) {
      return { outOfStock: matched.name };
    }
    state.product = matched.name;
    state.productId = matched._id ? String(matched._id) : null;
    state.unitPrice = matched.price ? Number(matched.price) : null;
    state.service = isServiceProduct(matched);
    if (state.service) { state.quantity = 1; state.address = ''; }
  } else {
    // List mein nahi = order nahi. Garbage product confirm karna hi
    // 2026-12-18 wala bug tha; clarification/escalation caller karega.
    return { unmatched: hint };
  }
  return {};
}

function productListText(products) {
  const names = (products || []).filter((x) => x && x.name && !(Number(x.stock) <= 0 && x.stock !== null && x.stock !== undefined)).slice(0, 5).map((x) => x.name);
  return names.length ? ` Hamare paas ye hai: ${names.join(', ')}. In mein se konsa chahiye?` : '';
}

// Unmatched product: pehle clarification, doosri dafa seller ko escalate.
// Seller ki product list hi khaali ho to bhi invent nahi — escalate.
function unmatchedProduct(next, hint, products) {
  next.product = ''; next.productId = null; next.unitPrice = null;
  next.productAttempts = (Number(next.productAttempts) || 0) + 1;
  next.step = 'product';
  if (!products || !products.length) {
    next.step = 'escalated';
    return { state: next, reply: 'Shukriya! Is product ki availability main hamari team se confirm karke batata hun. Team jald aap se rabta karegi.', action: 'escalate', escalateReason: `Customer ne "${hint}" order karna chaha lekin seller ki Products list khaali hai — availability/price aap confirm karein, bot ne order nahi banaya.` };
  }
  if (next.productAttempts >= 2) {
    next.step = 'escalated';
    return { state: next, reply: 'Maazrat, ye product hamari list mein samajh nahi aya. Main hamari team ko bata deta hun, woh khud aap se rabta karke confirm kar legi. Shukriya!', action: 'escalate', escalateReason: `Customer ka product "${hint}" Products list se match nahi hua (2 koshishein). Bot ne garbage order nahi banaya, aap khud rabta karein.` };
  }
  // Barabar score wale candidates hon (masalan "shop liye website"
  // Online Shop aur Mobile Shop dono se milta hai) to aam list ki
  // jagah sirf wohi naam poochho — customer aik lafz mein chun lega.
  const q = [...new Set(canonicalTokens(hint))];
  const scored = (products || []).filter((x) => x && x.name)
    .map((x) => ({ name: x.name, score: scoreProduct(q, x) }))
    .filter((x) => x.score >= 2).sort((a, b) => b.score - a.score);
  const tied = scored.filter((x) => scored[0] && x.score === scored[0].score);
  if (tied.length > 1) {
    return { state: next, reply: `Ji, "${hint}" se ye samajh aya: ${tied.map((x) => x.name).join(' ya ')}. In mein se konsa chahiye? Naam likh dein.`, action: null };
  }
  return { state: next, reply: `Maazrat, "${hint}" hamari list mein nahi mila.${productListText(products)} Product ka sahi naam likh dein.`, action: null };
}

function parkIncomplete(next, reason) {
  next.step = 'pending_contact';
  return {
    state: next,
    reply: 'Koi baat nahi, aap ka order note kar liya hai. Hamari team khud aap se rabta karke tafseel confirm kar legi. Shukriya!',
    action: 'park_order',
    escalateReason: reason,
    order: {
      customerName: next.name || '', product: next.product, quantity: next.quantity || 1,
      phone: next.phone || '', address: next.address || '', unitPrice: next.unitPrice,
      total: next.unitPrice ? next.unitPrice * (next.quantity || 1) : null,
      orderNumber: makeOrderNumber(), status: 'pending_contact',
    },
  };
}

function orderKey(o) {
  return [o.product, o.quantity, o.customerName || o.name, o.phone, o.address].join('|').toLowerCase();
}

// Context product se order shuru karo. Price/stock seller ki list se
// dobara liye jate hain (applyProduct), context se kabhi nahi.
function startFromContext(context, products, { quantity = null, address = '', faqText = '', now = Date.now(), senderPhone = null } = {}) {
  const matched = resolveContextProduct(context, products, now);
  if (!matched) return null;
  const next = blankState();
  const r = applyProduct(next, matched.name, products);
  if (r.outOfStock) {
    next.product = ''; next.unitPrice = null; next.productId = null; next.step = 'product';
    return { state: next, reply: `Maazrat, "${r.outOfStock}" ka stock filhal khatam hai. Aap koi aur cheez order karna chahenge? Product ka naam likh dein.`, action: null, productContext: rememberProduct(context, matched, { now }) };
  }
  if (quantity) next.quantity = quantity;
  else if (context.quantity) next.quantity = context.quantity;
  if (address) next.address = address;
  if (!next.phone && senderPhone) next.phone = senderPhone;
  next.step = nextMissing(next);
  const intro = next.service ? serviceIntro(next, faqText)
    : `Bohat shukriya! "${next.product}"${next.quantity ? ` x ${next.quantity}` : ''} note kar liya. `;
  return {
    state: next,
    reply: next.step === 'confirm' ? confirmText(next) : intro + askFor(next.step, next),
    action: null,
    productContext: rememberProduct(context, matched, { quantity: next.quantity, now }),
  };
}

function ambiguousReply(candidates) {
  const names = candidates.map((p) => p.name);
  return {
    state: null,
    reply: `Ji, aap ne ${names.join(' aur ')} dono ki baat ki thi. Konsa order karna hai? Product ka naam likh dein.`,
    action: null,
    awaitingClarification: true,
  };
}

// Pure state machine. state=null means no active order.
// Returns { state, reply, action, order?, escalateReason? } or null when
// this message is not order-related (let FAQ/smart reply handle it).
function transition(state, text, { products = [], productContext = null, faqText = '', now = Date.now(), senderPhone = '', ownPhone = '' } = {}) {
  const clean = String(text || '').trim();
  const active = state && state.step && state.step !== 'done' && state.step !== 'escalated';
  const contextProduct = resolveContextProduct(productContext, products, now);
  const candidates = resolveCandidates(productContext, products, now);
  // Seller ka apna (connected/demo) number kabhi customer ka number nahi
  // (2026-12-28 summary mein WhatsApp: seller number aa gaya tha).
  // Asal sender JID mile to wohi customer number hai, warna poochho.
  const own = normalizePhone(String(ownPhone || '').split('@')[0]);
  const senderRaw = normalizePhone(String(senderPhone || '').split('@')[0]);
  const sender = senderRaw && senderRaw !== own ? senderRaw : null;
  if (state && state.phone && own && normalizePhone(state.phone) === own) {
    state = { ...state, phone: '' }; // purani state mein seller number saaf
  }
  // Demo/picture maang HAR stage par media hai — mid-order field
  // capture nahi khayegi, confirm/booking ke baad bhi picture jayegi.
  // WhatsApp layer pehle poster bhejta hai; yahan tab aata hai jab
  // poster na mile (ya Chat Test), to saaf batao + flow resume karo.
  if (isMediaRequest(clean)) {
    const mediaProduct = (state && (state.product || state.lastProduct)) ||
      (contextProduct && contextProduct.name) ||
      (() => { const h = productHint(clean); const m = h ? matchProduct(h, products) : null; return m ? m.name : ''; })();
    if (active || (state && state.step === 'done') || mediaProduct) {
      const resume = resumePrompt(state);
      return {
        state: state || null,
        reply: `Maazrat, is ki picture abhi mere paas available nahi hai.${resume ? ' ' + resume : ''}`,
        action: 'media_request',
        mediaProduct,
        resume,
      };
    }
    // Context na ho tab bhi khamoshi nahi: media maang ka jawab lazmi,
    // konsi picture chahiye ye poochho (2026-12-28: demo maang par koi jawab nahi aya).
    return { state: state || null, reply: 'Ji bilkul, picture bhej deta hun. Konsi cheez ki picture chahiye? Naam likh dein, masalan college website.', action: 'media_request', mediaProduct: '', resume: '' };
  }

  // Forwarded/pasted bot summary kabhi naya order nahi banti, aur
  // confirm ke baad dobara "haan"/summary par order dobara confirm
  // nahi hota, naam/address dobara nahi poochha jata.
  // Naam/address/phone lete waqt bot-jumla aye to woh garbage input hai:
  // neeche validation usay reject/park kare gi, echo-jawab nahi.
  const collecting = active && ['name', 'address', 'phone', 'quantity', 'business'].includes(state.step);
  if (isBotEcho(clean) && !collecting) {
    if (state && state.step === 'done' && state.lastOrderNumber) {
      return { state, reply: `Ji, aap ka order pehle hi confirm hai. Order number: ${state.lastOrderNumber}. Hamari team jald rabta karegi. Shukriya!`, action: null };
    }
    if (active) return { state, reply: 'Ji, tafseel note hai. Meharbani karke sirf apni maloomat likh dein.', action: null };
    // Bot ki apni baat forward hui hai — naya order nahi, fallback loop
    // bhi nahi. Seedha poochho customer ko kya chahiye.
    return { state: null, reply: 'Ji, main hazir hun. Aap ko konsi cheez chahiye? Product ka naam likh dein, main price aur availability bata deta hun.', action: null };
  }
  if (state && state.step === 'done' && YES.test(clean) && clean.split(/\s+/).length <= 3) {
    return { state, reply: state.lastOrderNumber ? `Ji, aap ka order pehle hi confirm hai. Order number: ${state.lastOrderNumber}. Shukriya!` : 'Ji, shukriya!', action: null };
  }

  const escalation = needsEscalation(clean);
  if (escalation && (active || ORDER_WORDS.test(clean) || /\b(refund|discount)\b/i.test(clean))) {
    return {
      state: active ? state : null,
      reply: 'Ji bilkul, ye baat main hamari team se confirm kar ke aap ko batata hun. Meharbani karke thora intezar karein, team jald jawab degi. Shukriya!',
      action: 'escalate',
      escalateReason: escalation,
    };
  }

  if (!active) {
    const parsed = parseOrderIntent(clean);
    const explicitChange = EXPLICIT_CHANGE.test(clean);
    const hintProduct = parsed.productHint ? matchProduct(parsed.productHint, products) : null;

    // Clarification ka jawab: sirf product ka naam, koi order lafz nahi.
    if (contextProduct && productContext.awaitingClarification) {
      const chosen = matchProduct(clean, products);
      if (chosen && candidates.some((p) => p.name === chosen.name)) {
        const ctx = rememberProduct(null, chosen, { explicitChange: true, now });
        return startFromContext(ctx, products, { quantity: parsed.quantity || 1, now, senderPhone: sender });
      }
    }

    // Naya product wazeh tor par mention ho to context update hota hai
    // ("actually white suit chahiye" / "2 white suit bhej do").
    if (hintProduct && (parsed.intent || explicitChange || WANT_WORDS.test(clean))) {
      const next = blankState();
      // "kala suit order karna hai" = aik piece ka wazeh order; quantity
      // dobara poochh kar loop nahi, seedha naam (2026-12-18 live).
      if (parsed.quantity) next.quantity = parsed.quantity;
      else if (/\b(order|book|booking|mangwana)\b/i.test(clean)) next.quantity = 1;
      const r = applyProduct(next, parsed.productHint, products);
      const ctx = rememberProduct(productContext, hintProduct, { explicitChange, quantity: parsed.quantity, now });
      if (r.outOfStock) {
        next.product = ''; next.unitPrice = null; next.productId = null;
        next.step = 'product';
        return { state: next, reply: `Maazrat, "${r.outOfStock}" ka stock filhal khatam hai. Aap koi aur cheez order karna chahenge? Product ka naam likh dein.`, action: null, productContext: ctx };
      }
      if (!next.phone && sender) next.phone = sender;
      next.step = nextMissing(next);
      const intro = next.service ? serviceIntro(next, faqText)
        : `Bohat shukriya! "${next.product}"${next.quantity ? ` x ${next.quantity}` : ''} note kar liya. `;
      return { state: next, reply: next.step === 'confirm' ? confirmText(next) : intro + askFor(next.step, next), action: null, productContext: ctx };
    }

    // Context follow-ups: "order karna hai" / "book kar dein" /
    // "haan chahiye" / "quantity 2" / seedha address. Ye kabhi naya
    // product nahi bante — pichla recognized product hi order hota hai.
    if (contextProduct) {
      const qtyOnly = QUANTITY_ONLY.test(clean) ? extractQuantity(clean) : null;
      const isFollowup = FOLLOWUP_ORDER.test(clean) || qtyOnly !== null || isSaneAddress(clean);
      if (isFollowup) {
        if (candidates.length >= 2 && !hintProduct) {
          const amb = ambiguousReply(candidates);
          return { ...amb, productContext: { ...productContext, awaitingClarification: true } };
        }
        return startFromContext(productContext, products, {
          faqText, senderPhone: sender,
          // Address ke number (House 12, Gali 3) quantity nahi hain —
          // seedha address aye to quantity alag se poochho.
          quantity: qtyOnly || (isSaneAddress(clean) ? null : parsed.quantity),
          address: isSaneAddress(clean) ? clean : '',
          now,
        });
      }
    }

    if (!parsed.intent) return null;
    const next = blankState();
    if (parsed.quantity) next.quantity = parsed.quantity;
    if (parsed.productHint) {
      const r = applyProduct(next, parsed.productHint, products);
      if (r.outOfStock) {
        next.product = ''; next.unitPrice = null; next.productId = null;
        next.step = 'product';
        return { state: next, reply: `Maazrat, "${r.outOfStock}" ka stock filhal khatam hai. Aap koi aur cheez order karna chahenge? Product ka naam likh dein.`, action: null };
      }
      if (r.unmatched) return unmatchedProduct(next, r.unmatched, products);
    }
    if (!next.phone && sender) next.phone = sender;
    next.step = nextMissing(next);
    const intro = next.service ? serviceIntro(next, faqText)
      : next.product
        ? `Bohat shukriya! "${next.product}"${next.quantity ? ` x ${next.quantity}` : ''} note kar liya. `
        : '';
    return { state: next, reply: next.step === 'confirm' ? confirmText(next) : intro + askFor(next.step, next), action: null };
  }

  if (CANCEL.test(clean)) {
    return { state: { step: 'done' }, reply: 'Theek hai, order cancel kar diya hai. Jab bhi zaroorat ho, hum hazir hain. Shukriya!', action: 'cancel', productContext: null };
  }

  const next = { ...blankState(), ...state };

  // Purani active state (masalan guardrail se pehle bani hui) bhi
  // summary/confirm tak nahi ja sakti jab tak product seller ki
  // maujooda Products list se match na ho. List khaali (Products 0)
  // ho to naam/address/phone lene ke bajaye foran escalate — yehi
  // 2026-12-18 wala Kale suit bug tha: list khaali, phir bhi summary.
  if (next.product) {
    const matched = matchProduct(next.product, products);
    if (!matched || matched.name !== next.product) {
      return unmatchedProduct(next, next.product, products);
    }
  }

  // Order ke beech product change: "actually white suit chahiye" —
  // product badal jata hai, customer ki maloomat (naam/address/phone)
  // wohi rehti hai, mix nahi hoti.
  if (next.step !== 'confirm') {
    const parsedChange = parseOrderIntent(clean);
    const changed = parsedChange.productHint ? matchProduct(parsedChange.productHint, products) : null;
    const switchWords = EXPLICIT_CHANGE.test(clean) || WANT_WORDS.test(clean) || ORDER_WORDS.test(clean) ||
      /\b(banvani|banwani|banani|chahiye|lena hai)\b/i.test(clean);
    if (changed && changed.name !== next.product && switchWords) {
      const keep = { quantity: parsedChange.quantity || next.quantity, name: next.name, address: next.address, phone: next.phone, businessName: next.businessName, businessAttempts: 0 };
      const r = applyProduct(next, changed.name, products);
      if (r.outOfStock) {
        return { state: next, reply: `Maazrat, "${r.outOfStock}" ka stock filhal khatam hai. "${keep && next.product}" hi rakhoon ya koi aur cheez chahiye?`, action: null };
      }
      Object.assign(next, keep);
      if (next.service) { next.quantity = 1; next.address = ''; }
      next.productAttempts = 0;
      next.step = nextMissing(next);
      return {
        state: next,
        reply: next.step === 'confirm' ? confirmText(next)
          : (next.service ? serviceIntro(next, faqText) : `Theek hai, "${next.product}" kar diya. `) + askFor(next.step, next),
        action: null,
        productContext: rememberProduct(null, changed, { explicitChange: true, quantity: next.quantity, now }),
      };
    }
  }

  // Purani state step='product' par atki ho aur customer sirf
  // "order karna hai" bole to woh product ka naam nahi hai — context
  // wala product hi liya jata hai (2026-12-18 live loop ki jad).
  if (next.step === 'product' && !next.product && contextProduct &&
      (FOLLOWUP_ORDER.test(clean) || QUANTITY_ONLY.test(clean))) {
    if (candidates.length >= 2) {
      const amb = ambiguousReply(candidates);
      return { ...amb, state: next, productContext: { ...productContext, awaitingClarification: true } };
    }
    const qty = extractQuantity(clean);
    return startFromContext(productContext, products, { quantity: qty || next.quantity, now, senderPhone: sender });
  }

  // Parked order (number na milne par seller ko alert gaya tha): customer
  // sahi number bhej de to wahin se confirm par jao; warna FAQ/smart
  // reply ko handle karne do — loop kabhi nahi.
  if (next.step === 'pending_contact') {
    const phone = normalizePhone(clean);
    if (phone) { next.phone = phone; next.phoneAttempts = 0; }
    else if (!next.name && isSaneName(clean, next.product)) { next.name = clean; next.nameAttempts = 0; }
    else if (!next.address && isSaneAddress(clean)) { next.address = clean; next.addressAttempts = 0; }
    else return null; // loop nahi, FAQ/smart reply handle kare
    next.step = nextMissing(next);
    if (next.step === 'confirm' && !isSaneName(next.name, next.product)) {
      next.step = 'name'; next.name = '';
      return { state: next, reply: 'Maazrat, naam samajh nahi aya. Meharbani karke sirf apna naam likh dein, masalan: Ali Raza.', action: null };
    }
    if (next.step === 'confirm' && !isSaneAddress(next.address)) {
      next.step = 'address'; next.address = '';
      return { state: next, reply: 'Address thora mukammal likh dein (ghar number, gali/mohalla, sheher), taake delivery mein mushkil na ho.', action: null };
    }
    return { state: next, reply: next.step === 'confirm' ? confirmText(next) : askFor(next.step, next), action: null };
  }

  if (next.step === 'product') {
    const parsed = parseOrderIntent(clean);
    if (parsed.quantity && !next.quantity) next.quantity = parsed.quantity;
    const hint = parsed.productHint || clean;
    const r = applyProduct(next, hint, products);
    if (r.outOfStock) {
      next.product = ''; next.unitPrice = null; next.productId = null;
      return { state: next, reply: `Maazrat, "${r.outOfStock}" ka stock filhal khatam hai. Aap koi aur cheez order karna chahenge? Product ka naam likh dein.`, action: null };
    }
    if (r.unmatched) return unmatchedProduct(next, r.unmatched, products);
  } else if (next.step === 'business') {
    const bn = clean.replace(/^(mera|meri|hamara|hamari|business ka naam|naam)\s*(hai|:)?\s*/i, '').trim();
    if (!isSaneBusinessName(bn)) {
      next.businessAttempts = (Number(next.businessAttempts) || 0) + 1;
      if (next.businessAttempts >= 2) return parkIncomplete(next, `Customer ka naam/business 2 koshishon mein nahi mila. Service order pending_contact park hai: ${next.product}. Aap khud rabta karein.`);
      return { state: next, reply: 'Meharbani karke apna naam ya business ka naam likh dein, masalan: Ali Raza.', action: null };
    }
    next.businessName = bn.slice(0, 80); next.businessAttempts = 0;
    if (!next.name) next.name = bn.slice(0, 80);
  } else if (next.step === 'quantity') {
    const q = extractQuantity(clean);
    if (!q) return { state: next, reply: 'Meharbani karke quantity sirf number mein likh dein, masalan 1 ya 2.', action: null };
    next.quantity = q;
  } else if (next.step === 'name') {
    if (!isSaneName(clean, next.product)) {
      next.nameAttempts = (Number(next.nameAttempts) || 0) + 1;
      if (next.nameAttempts >= 2) return parkIncomplete(next, `Customer ka naam 2 koshishon mein sahi nahi mila (aakhri jawab: "${clean.slice(0, 80)}"). Order pending_contact park hai: ${next.product} x ${next.quantity || 1}. Aap khud rabta karke naam confirm karein.`);
      return { state: next, reply: 'Maazrat, naam samajh nahi aya. Meharbani karke sirf apna naam likh dein, masalan: Ali Raza.', action: null };
    }
    next.name = clean; next.nameAttempts = 0;
  } else if (next.step === 'address') {
    if (!isSaneAddress(clean)) {
      next.addressAttempts = (Number(next.addressAttempts) || 0) + 1;
      if (next.addressAttempts >= 2) return parkIncomplete(next, `Customer ka address 2 koshishon mein sahi nahi mila (aakhri jawab: "${clean.slice(0, 80)}"). Order pending_contact park hai: ${next.product} x ${next.quantity || 1}, ${next.name}. Aap khud rabta karke address confirm karein.`);
      return { state: next, reply: 'Address thora mukammal likh dein (ghar number, gali/mohalla, sheher), taake delivery mein mushkil na ho.', action: null };
    }
    next.address = clean; next.addressAttempts = 0;
  } else if (next.step === 'phone') {
    const phone = normalizePhone(clean);
    if (phone && own && phone === own) {
      return { state: next, reply: 'Ye hamara apna number hai. Meharbani karke apna WhatsApp number likh dein, masalan: 03001234567.', action: null };
    }
    if (!phone) {
      next.phoneAttempts = (Number(next.phoneAttempts) || 0) + 1;
      if (next.phoneAttempts === 1) {
        return { state: next, reply: 'Ye number sahi nahi lag raha. Apna mobile number is tarah likh dein: 03001234567', action: null };
      }
      if (next.phoneAttempts === 2) {
        return { state: next, reply: 'Maazrat, number phir bhi samajh nahi aya. Meharbani karke number voice mein nahi, text mein likh kar bhejein, masalan: 03001234567. Agar phir bhi na ho to hamari team khud aap se rabta kar legi.', action: null };
      }
      // Loop breaker: teesri dafa bhi na mile to seller ko alert, order
      // pending_contact park — aik hi sawal baar baar kabhi nahi.
      next.step = 'pending_contact';
      return {
        state: next,
        reply: 'Koi baat nahi, aap ka order note kar liya hai. Hamari team khud aap se rabta karke number confirm kar legi. Shukriya!',
        action: 'park_order',
        escalateReason: `Customer ka mobile number 3 koshishon mein nahi mila. Order pending_contact park kar diya hai: ${next.product} x ${next.quantity || 1}, ${next.name}, ${next.address}. Aap khud rabta karein.`,
        order: {
          customerName: next.name, product: next.product, quantity: next.quantity,
          phone: '', address: next.address, unitPrice: next.unitPrice,
          total: next.unitPrice ? next.unitPrice * next.quantity : null,
          orderNumber: makeOrderNumber(), status: 'pending_contact',
        },
      };
    }
    next.phone = phone;
    next.phoneAttempts = 0;
  } else if (next.step === 'confirm') {
    if (YES.test(clean)) {
      // Aakhri hifazat: purani/garbage state se bhi order confirm na ho.
      const matched = matchProduct(next.product, products);
      if (!matched || matched.name !== next.product) return unmatchedProduct(next, next.product, products);
      if (!next.service && !isSaneName(next.name, next.product)) { next.step = 'name'; next.name = ''; return { state: next, reply: 'Maazrat, naam dobara confirm kar dein. Sirf apna naam likh dein, masalan: Ali Raza.', action: null }; }
      if (next.service && !next.businessName) { next.step = 'business'; return { state: next, reply: askFor('business', next), action: null }; }
      if (!next.service && !isSaneAddress(next.address)) { next.step = 'address'; next.address = ''; return { state: next, reply: 'Maazrat, address dobara confirm kar dein (ghar number, gali/mohalla, sheher).', action: null }; }
      if (!normalizePhone(next.phone)) { next.step = 'phone'; next.phone = ''; return { state: next, reply: 'Maazrat, mobile number dobara likh dein, masalan: 03001234567.', action: null }; }
      const order = {
        customerName: next.service ? (next.businessName || next.name) : next.name,
        product: next.product,
        quantity: next.service ? 1 : next.quantity,
        phone: next.phone,
        address: next.service ? (next.businessName || '') : next.address,
        unitPrice: next.unitPrice,
        total: next.service ? next.unitPrice : (next.unitPrice ? next.unitPrice * next.quantity : null),
        orderNumber: makeOrderNumber(),
        parkedOrderId: next.parkedOrderId || null,
      };
      return {
        state: { step: 'done', lastOrderNumber: order.orderNumber, lastOrderKey: orderKey(order), lastProduct: next.product, lastService: !!next.service },
        reply: next.service ? `Mubarak ho! Aap ki booking confirm ho gayi hai. Order number hai: ${order.orderNumber}. Hamari team jald rabta karke agli tafseel bata degi. Shukriya!` : `Mubarak ho! Aap ka order confirm ho gaya hai. Aap ka order number hai: ${order.orderNumber}. Hamari team jald hi aap se rabta karke delivery ki tafseel bata degi. Shukriya!`,
        action: 'save_order',
        order,
        productContext: null, // order complete — context khatam
      };
    }
    if (NO.test(clean)) {
      const fresh = blankState();
      return { state: fresh, reply: 'Koi baat nahi, dobara shuru karte hain. ' + askFor('product', fresh), action: null };
    }
    // Summary mein number ki correction: naya number aye to wohi save,
    // summary dobara (seller ka apna number kabhi nahi).
    const corrected = normalizePhone(clean);
    if (corrected && corrected !== own && corrected !== next.phone) {
      next.phone = corrected;
      return { state: next, reply: confirmText(next), action: null };
    }
    // Confirm prompt sirf EK dafa (summary mein). Doosra prompt nahi —
    // sawal ho to FAQ/smartReply jawab de, state confirm par rehti hai.
    return null;
  }

  if (!next.phone && sender) next.phone = sender;
  next.step = nextMissing(next);
  // Summary dikhane se pehle bhi naam/address dobara check — garbage
  // state kabhi confirm screen tak na pahunche.
  if (next.step === 'confirm' && !next.service && !isSaneName(next.name, next.product)) {
    next.step = 'name'; next.name = '';
    return { state: next, reply: 'Maazrat, naam samajh nahi aya. Meharbani karke sirf apna naam likh dein, masalan: Ali Raza.', action: null };
  }
  if (next.step === 'confirm' && !next.service && !isSaneAddress(next.address)) {
    next.step = 'address'; next.address = '';
    return { state: next, reply: 'Address thora mukammal likh dein (ghar number, gali/mohalla, sheher), taake delivery mein mushkil na ho.', action: null };
  }
  if (next.step === 'confirm' && next.service && !isSaneBusinessName(next.businessName)) {
    next.step = 'business'; next.businessName = '';
    return { state: next, reply: askFor('business', next), action: null };
  }
  return {
    state: next,
    reply: next.step === 'confirm' ? confirmText(next) : askFor(next.step, next),
    action: null,
  };
}

module.exports = {
  parseOrderIntent, matchProduct, normalizePhone, makeOrderNumber,
  needsEscalation, isStatusQuery, extractQuantity, transition, isBotEcho, isSaneName, isSaneAddress,
  isMediaRequest, isSaneBusinessName, resumePrompt,
};
