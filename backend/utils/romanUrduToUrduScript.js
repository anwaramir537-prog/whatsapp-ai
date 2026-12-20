// Deterministic Roman Urdu -> Pakistani Urdu script conversion for Voxora.
// Nasir (2026-12-20): Voxora does not pronounce Roman Urdu correctly, so
// voice text must reach it in Urdu script with language "ur". This local
// converter is the safety net when the AI paraphrase/conversion is
// unavailable (quota/key) — Roman Urdu must never be sent as roman-ur.
//
// Strategy: exact phrase dictionary first, then a large common-word
// dictionary (shop/order/delivery vocabulary + everyday Urdu), then a
// phonetic transliteration fallback for unknown words/names so no Latin
// letters remain for Voxora to misread. Numbers are handled before this
// by sanitizeForSpeech/amountsToUrduWords; Roman number words are in the
// dictionary too.

const PHRASES = [
  ['assalam o alaikum', 'السلام علیکم'],
  ['assalamu alaikum', 'السلام علیکم'],
  ['assalamualaikum', 'السلام علیکم'],
  ['walaikum assalam', 'وعلیکم السلام'],
  ['khush aamdeed', 'خوش آمدید'],
  ['khush amdeed', 'خوش آمدید'],
  ['bohat shukriya', 'بہت شکریہ'],
  ['bohot shukriya', 'بہت شکریہ'],
  ['bari meharbani', 'بڑی مہربانی'],
  ['meharbani karke', 'مہربانی کر کے'],
  ['meharbani kar ke', 'مہربانی کر کے'],
  ['order confirm ho gaya hai', 'آرڈر کنفرم ہو گیا ہے'],
  ['order confirm ho gaya', 'آرڈر کنفرم ہو گیا'],
  ['confirm ho gaya hai', 'کنفرم ہو گیا ہے'],
  ['confirm ho gaya', 'کنفرم ہو گیا'],
  ['order number', 'آرڈر نمبر'],
  ['mubarak ho', 'مبارک ہو'],
  ['koi baat nahi', 'کوئی بات نہیں'],
  ['koi masla nahi', 'کوئی مسئلہ نہیں'],
  ['theek hai', 'ٹھیک ہے'],
  ['bilkul theek', 'بالکل ٹھیک'],
  ['ji haan', 'جی ہاں'],
  ['ji han', 'جی ہاں'],
  ['ji bilkul', 'جی بالکل'],
  ['in sha allah', 'ان شاء اللہ'],
  ['inshallah', 'ان شاء اللہ'],
  ['mashallah', 'ماشاء اللہ'],
  ['alhamdulillah', 'الحمد للہ'],
  ['wrap ai', 'ریپ اے آئی'],
  ['noorvia enterprise', 'نورویا انٹرپرائز'],
  ['cash on delivery', 'کیش آن ڈیلیوری'],
  ['free trial', 'فری ٹرائل'],
  ['voice note', 'وائس نوٹ'],
  ['voice message', 'وائس پیغام'],
  ['kar dein', 'کر دیں'],
  ['kar de', 'کر دے'],
  ['kar diya hai', 'کر دیا ہے'],
  ['kar diya', 'کر دیا'],
  ['kar di', 'کر دی'],
  ['kar raha hai', 'کر رہا ہے'],
  ['kar rahi hai', 'کر رہی ہے'],
  ['kar raha hun', 'کر رہا ہوں'],
  ['kar raha hoon', 'کر رہا ہوں'],
  ['kar rahe hain', 'کر رہے ہیں'],
  ['ho gaya hai', 'ہو گیا ہے'],
  ['ho gayi hai', 'ہو گئی ہے'],
  ['ho gaya', 'ہو گیا'],
  ['ho gayi', 'ہو گئی'],
  ['ho jayega', 'ہو جائے گا'],
  ['ho jaye ga', 'ہو جائے گا'],
  ['ho jayegi', 'ہو جائے گی'],
  ['bhej dein', 'بھیج دیں'],
  ['bhej diya hai', 'بھیج دیا ہے'],
  ['bhej diya', 'بھیج دیا'],
  ['bhej deta hun', 'بھیج دیتا ہوں'],
  ['bhej deta hoon', 'بھیج دیتا ہوں'],
  ['bata dein', 'بتا دیں'],
  ['bata deta hun', 'بتا دیتا ہوں'],
  ['bata deta hoon', 'بتا دیتا ہوں'],
  ['likh dein', 'لکھ دیں'],
  ['de dein', 'دے دیں'],
  ['le lein', 'لے لیں'],
  ['rabta karegi', 'رابطہ کرے گی'],
  ['rabta karega', 'رابطہ کرے گا'],
  ['rabta karein', 'رابطہ کریں'],
  ['jawab dega', 'جواب دے گا'],
  ['jawab degi', 'جواب دے گی'],
  ['jawab dein', 'جواب دیں'],
  ['intezar karein', 'انتظار کریں'],
  ['thora intezar', 'تھوڑا انتظار'],
  ['thoda intezar', 'تھوڑا انتظار'],
];

const WORDS = {
  // greetings / politeness
  assalam: 'السلام', alaikum: 'علیکم', walaikum: 'وعلیکم', shukriya: 'شکریہ',
  meharbani: 'مہربانی', maazrat: 'معذرت', mazrat: 'معذرت', mubarak: 'مبارک',
  khush: 'خوش', amdeed: 'آمدید', aamdeed: 'آمدید', ji: 'جی', haan: 'ہاں', han: 'ہاں',
  nahi: 'نہیں', nahin: 'نہیں', bilkul: 'بالکل', theek: 'ٹھیک', thik: 'ٹھیک',
  bohat: 'بہت', bohot: 'بہت', bahut: 'بہت', baji: 'باجی', bhai: 'بھائی',
  sahab: 'صاحب', sir: 'سر', madam: 'میڈم',
  // pronouns / grammar
  main: 'میں', mein: 'میں', mai: 'میں', aap: 'آپ', ap: 'آپ', aapka: 'آپ کا',
  aapki: 'آپ کی', aapke: 'آپ کے', apka: 'آپ کا', apki: 'آپ کی', apke: 'آپ کے',
  mera: 'میرا', meri: 'میری', mere: 'میرے', mujhe: 'مجھے', mujhay: 'مجھے',
  hum: 'ہم', ham: 'ہم', hamara: 'ہمارا', hamari: 'ہماری', hamare: 'ہمارے',
  humein: 'ہمیں', hamein: 'ہمیں', woh: 'وہ', wo: 'وہ', ye: 'یہ', yeh: 'یہ',
  is: 'اس', iss: 'اس', us: 'اس', in: 'ان', un: 'ان', ka: 'کا', ki: 'کی',
  ke: 'کے', ko: 'کو', se: 'سے', par: 'پر', pe: 'پر', mein2: 'میں',
  aur: 'اور', ya: 'یا', bhi: 'بھی', hi: 'ہی', to: 'تو', tou: 'تو',
  lekin: 'لیکن', magar: 'مگر', agar: 'اگر', phir: 'پھر', ab: 'اب',
  abhi: 'ابھی', kab: 'کب', kahan: 'کہاں', kaha: 'کہا', kya: 'کیا',
  kyun: 'کیوں', kyon: 'کیوں', kaise: 'کیسے', kaisa: 'کیسا', kaisi: 'کیسی',
  kitna: 'کتنا', kitni: 'کتنی', kitne: 'کتنے', kaun: 'کون', kon: 'کون',
  koi: 'کوئی', kuch: 'کچھ', sab: 'سب', har: 'ہر', sirf: 'صرف',
  zyada: 'زیادہ', ziada: 'زیادہ', kam: 'کم', thora: 'تھوڑا', thoda: 'تھوڑا',
  wala: 'والا', wali: 'والی', wale: 'والے', liye: 'لیے', liya: 'لیا',
  saath: 'ساتھ', sath: 'ساتھ', baghair: 'بغیر', pehle: 'پہلے', baad: 'بعد',
  andar: 'اندر', bahar: 'باہر', upar: 'اوپر', neeche: 'نیچے', samne: 'سامنے',
  // be / have / common verbs
  hai: 'ہے', hain: 'ہیں', hun: 'ہوں', hoon: 'ہوں', ho: 'ہو', tha: 'تھا',
  thi: 'تھی', thay: 'تھے', hoga: 'ہو گا', hogi: 'ہو گی', honge: 'ہوں گے',
  karna: 'کرنا', karne: 'کرنے', karke: 'کر کے', kar: 'کر', karein: 'کریں',
  karega: 'کرے گا', karegi: 'کرے گی', karenge: 'کریں گے', karta: 'کرتا',
  karti: 'کرتی', karte: 'کرتے', kiya: 'کیا', kiye: 'کیے', karen: 'کریں',
  dena: 'دینا', dein: 'دیں', diya: 'دیا', di: 'دی', deta: 'دیتا',
  deti: 'دیتی', dete: 'دیتے', dega: 'دے گا', degi: 'دے گی', denge: 'دیں گے',
  lena: 'لینا', lein: 'لیں', le: 'لے', liye2: 'لیے', leta: 'لیتا',
  bhejna: 'بھیجنا', bhejein: 'بھیجیں', bhejo: 'بھیجو', bhej: 'بھیج',
  bheja: 'بھیجا', bheji: 'بھیجی', bhejta: 'بھیجتا',
  batana: 'بتانا', bataein: 'بتائیں', batao: 'بتاؤ', bata: 'بتا',
  batata: 'بتاتا', batati: 'بتاتی', batayein: 'بتائیں',
  likhna: 'لکھنا', likhein: 'لکھیں', likho: 'لکھو', likha: 'لکھا',
  poochna: 'پوچھنا', poochein: 'پوچھیں', poocha: 'پوچھا', pooch: 'پوچھ',
  chahiye: 'چاہیے', chahte: 'چاہتے', chahta: 'چاہتا', chahti: 'چاہتی',
  chahenge: 'چاہیں گے', milega: 'ملے گا', milegi: 'ملے گی', mila: 'ملا',
  mili: 'ملی', mil: 'مل', sakta: 'سکتا', sakti: 'سکتی', sakte: 'سکتے',
  hota: 'ہوتا', hoti: 'ہوتی', hote: 'ہوتے', gaya: 'گیا', gayi: 'گئی',
  gaye: 'گئے', jayega: 'جائے گا', jayegi: 'جائے گی', jayenge: 'جائیں گے',
  aayega: 'آئے گا', aayegi: 'آئے گی', aya: 'آیا', aaya: 'آیا', aayi: 'آئی',
  aye: 'آئے', aaye: 'آئے', raha: 'رہا', rahi: 'رہی', rahe: 'رہے',
  lagta: 'لگتا', lagti: 'لگتی', samajh: 'سمجھ', maloom: 'معلوم',
  pata: 'پتا', dekhein: 'دیکھیں', dekho: 'دیکھو', dekh: 'دیکھ',
  sunain: 'سنیں', sunein: 'سنیں', bolo: 'بولو', bol: 'بول',
  // shop / order vocabulary
  order: 'آرڈر', confirm: 'کنفرم', confirmed: 'کنفرم', delivery: 'ڈیلیوری',
  deliver: 'ڈیلیور', price: 'قیمت', qeemat: 'قیمت', qimat: 'قیمت',
  rate: 'ریٹ', discount: 'ڈسکاؤنٹ', offer: 'آفر', sale: 'سیل',
  product: 'پروڈکٹ', products: 'پروڈکٹس', item: 'آئٹم', items: 'آئٹمز',
  suit: 'سوٹ', suits: 'سوٹ', kapra: 'کپڑا', kapray: 'کپڑے', kapron: 'کپڑوں',
  kala: 'کالا', kaala: 'کالا', kale: 'کالے', kaale: 'کالے', safed: 'سفید',
  laal: 'لال', neela: 'نیلا', hara: 'ہرا', peela: 'پیلا', gulabi: 'گلابی',
  rang: 'رنگ', size: 'سائز', quantity: 'مقدار', piece: 'پیس', pieces: 'پیس',
  stock: 'اسٹاک', available: 'دستیاب', availability: 'دستیابی',
  khatam: 'ختم', filhal: 'فی الحال', abhi2: 'ابھی', jald: 'جلد', jaldi: 'جلدی',
  team: 'ٹیم', customer: 'کسٹمر', seller: 'سیلر', dukaan: 'دکان',
  dukan: 'دکان', shop: 'شاپ', business: 'بزنس', website: 'ویب سائٹ',
  link: 'لنک', number: 'نمبر', phone: 'فون', mobile: 'موبائل',
  whatsapp: 'واٹس ایپ', message: 'پیغام', msg: 'پیغام', call: 'کال',
  naam: 'نام', name: 'نام', address: 'پتہ', pata2: 'پتہ', sheher: 'شہر',
  shahar: 'شہر', gali: 'گلی', mohalla: 'محلہ', ghar: 'گھر',
  total: 'کل', amount: 'رقم', payment: 'ادائیگی', pay: 'ادائیگی',
  cash: 'کیش', cod: 'کیش آن ڈیلیوری', jazzcash: 'جاز کیش', sadapay: 'سادہ پے',
  screenshot: 'اسکرین شاٹ', photo: 'تصویر', tasveer: 'تصویر', video: 'ویڈیو',
  detail: 'تفصیل', tafseel: 'تفصیل', maloomat: 'معلومات', info: 'معلومات',
  sawal: 'سوال', jawab: 'جواب', masla: 'مسئلہ', problem: 'مسئلہ',
  zaroorat: 'ضرورت', zarurat: 'ضرورت', sahulat: 'سہولت', asaan: 'آسان',
  asan: 'آسان', mushkil: 'مشکل', sahi: 'صحیح', galat: 'غلط', ghalat: 'غلط',
  naya: 'نیا', nayi: 'نئی', purana: 'پرانا', acha: 'اچھا', accha: 'اچھا',
  achi: 'اچھی', behtar: 'بہتر', best: 'بہترین', quality: 'معیار',
  original: 'اصل', copy: 'کاپی', guarantee: 'گارنٹی', warranty: 'وارنٹی',
  return: 'واپسی', exchange: 'تبدیلی', cancel: 'منسوخ', cancelled: 'منسوخ',
  status: 'حالت', halat: 'حالت', tracking: 'ٹریکنگ', parcel: 'پارسل',
  package: 'پیکیج', monthly: 'ماہانہ', mahina: 'مہینہ', month: 'مہینہ',
  trial: 'ٹرائل', free: 'فری', din: 'دن', dinon: 'دنوں', hafte: 'ہفتے',
  hafta: 'ہفتہ', week: 'ہفتہ', aaj: 'آج', kal: 'کل', parso: 'پرسوں',
  subah: 'صبح', shaam: 'شام', raat: 'رات', waqt: 'وقت', time: 'وقت',
  ghanta: 'گھنٹہ', ghante: 'گھنٹے', minute: 'منٹ', mint: 'منٹ',
  rupay: 'روپے', rupaye: 'روپے', rupee: 'روپیہ', rupees: 'روپے', rs: 'روپے',
  pkr: 'روپے', paisay: 'پیسے', paise: 'پیسے',
  // Roman number words
  sifar: 'صفر', aik: 'ایک', ek: 'ایک', do: 'دو', teen: 'تین', char: 'چار',
  chaar: 'چار', paanch: 'پانچ', panch: 'پانچ', chhe: 'چھ', chhay: 'چھ',
  saat: 'سات', aath: 'آٹھ', nau: 'نو', das: 'دس', gyarah: 'گیارہ',
  barah: 'بارہ', terah: 'تیرہ', chaudah: 'چودہ', pandrah: 'پندرہ',
  solah: 'سولہ', satrah: 'سترہ', atharah: 'اٹھارہ', unnees: 'انیس',
  bees: 'بیس', tees: 'تیس', chalees: 'چالیس', pachaas: 'پچاس',
  saath2: 'ساٹھ', sattar: 'ستر', assi: 'اسی', navay: 'نوے', naway: 'نوے',
  so: 'سو', sau: 'سو', hazaar: 'ہزار', hazar: 'ہزار', lakh: 'لاکھ',
  crore: 'کروڑ', karor: 'کروڑ', pehla: 'پہلا', pehli: 'پہلی',
  doosra: 'دوسرا', dusra: 'دوسرا', teesra: 'تیسرا',
  // common everyday
  baat: 'بات', cheez: 'چیز', cheezein: 'چیزیں', log: 'لوگ', banda: 'بندہ',
  aadmi: 'آدمی', aurat: 'عورت', bacha: 'بچہ', bachay: 'بچے',
  khana: 'کھانا', paani: 'پانی', pani: 'پانی', chai: 'چائے',
  kaam: 'کام', kam2: 'کام', madad: 'مدد', help: 'مدد', khidmat: 'خدمت',
  service: 'سروس', services: 'سروسز', feature: 'فیچر', features: 'فیچرز',
  system: 'سسٹم', app: 'ایپ', account: 'اکاؤنٹ', plan: 'پلان',
  standard: 'اسٹینڈرڈ', premium: 'پریمیم', basic: 'بیسک',
  umeed: 'امید', khairiyat: 'خیریت', sehat: 'صحت', zindagi: 'زندگی',
  duniya: 'دنیا', pakistan: 'پاکستان', pakistani: 'پاکستانی',
  urdu: 'اردو', english: 'انگلش', zaban: 'زبان', zabaan: 'زبان',
  awaz: 'آواز', awaaz: 'آواز', voice: 'وائس', note: 'نوٹ',
  tasdeeq: 'تصدیق', yaqeen: 'یقین', bharosa: 'بھروسا',
  fikar: 'فکر', tension: 'ٹینشن', pareshani: 'پریشانی',
  intezar: 'انتظار', intazar: 'انتظار', koshish: 'کوشش',
  wajah: 'وجہ', sabab: 'سبب', matlab: 'مطلب', maqsad: 'مقصد',
  tareeqa: 'طریقہ', tariqa: 'طریقہ', hal: 'حل', faisla: 'فیصلہ',
  ijazat: 'اجازت', manzoor: 'منظور', qabool: 'قبول', inkaar: 'انکار',
  khabar: 'خبر', ittela: 'اطلاع', notice: 'نوٹس', alert: 'الرٹ', rabta: 'رابطہ',
  ninanway: 'ننانوے', ninanve: 'ننانوے', ninnanway: 'ننانوے',
  hazir: 'حاضر', mojood: 'موجود', maujood: 'موجود', ghair: 'غیر',
  mukammal: 'مکمل', poora: 'پورا', pura: 'پورا', adhoora: 'ادھورا',
  shuru: 'شروع', khatam2: 'ختم', band: 'بند', khula: 'کھلا',
  online: 'آن لائن', offline: 'آف لائن', internet: 'انٹرنیٹ',
  computer: 'کمپیوٹر', laptop: 'لیپ ٹاپ', camera: 'کیمرہ',
  // verbs / adjectives more
  acha2: 'اچھا', bura: 'برا', bara: 'بڑا', badi: 'بڑی', chhota: 'چھوٹا',
  choti: 'چھوٹی', lamba: 'لمبا', lambi: 'لمبی', garam: 'گرم', thanda: 'ٹھنڈا',
  naram: 'نرم', sakht: 'سخت', halka: 'ہلکا', bhari: 'بھاری',
  tez: 'تیز', dheere: 'دھیرے', ahista: 'آہستہ', foran: 'فوراً', fauran: 'فوراً',
  zaroor: 'ضرور', lazmi: 'لازمی', shayad: 'شاید', mumkin: 'ممکن',
  naamumkin: 'ناممکن', aam: 'عام', khaas: 'خاص', khaas2: 'خاص',
  ahem: 'اہم', zaroori: 'ضروری', zaruri: 'ضروری',
  khush2: 'خوش', naraaz: 'ناراض', naraz: 'ناراض', udaas: 'اداس',
  thak: 'تھک', thaka: 'تھکا', bhool: 'بھول', yaad: 'یاد',
  soch: 'سوچ', samjha: 'سمجھا', samjhi: 'سمجھی', janta: 'جانتا',
  janti: 'جانتی', maloom2: 'معلوم',
  // collection / catalogue words seen in replies
  collection: 'کلیکشن', catalogue: 'کیٹلاگ', catalog: 'کیٹلاگ',
  design: 'ڈیزائن', designs: 'ڈیزائنز', style: 'اسٹائل', brand: 'برانڈ',
  lawn: 'لان', cotton: 'کاٹن', silk: 'سلک', chiffon: 'شفون',
  embroidered: 'کڑھائی والا', printed: 'پرنٹڈ', plain: 'سادہ',
  ladies: 'لیڈیز', gents: 'جینٹس', kids: 'بچوں', baby: 'بچہ',
  shoes: 'جوتے', shoe: 'جوتا', jootay: 'جوتے', joota: 'جوتا',
  watch: 'گھڑی', ghari: 'گھڑی', bag: 'بیگ', purse: 'پرس',
  makeup: 'میک اپ', cosmetics: 'کاسمیٹکس', cream: 'کریم', oil: 'تیل',
  shampoo: 'شیمپو', soap: 'صابن', perfume: 'پرفیوم', khushboo: 'خوشبو',
};

// Phonetic fallback for unknown words / names: digraphs first, then
// single letters. Vowels: long aa/ee/oo, short a/i/u mostly unwritten in
// Urdu script, final -a/-i/-e get ا/ی/ے. This only needs to be close
// enough for Piper Urdu phonemes, never exact spelling.
function transliterateWord(word) {
  let w = String(word || '').toLowerCase();
  if (!w) return '';
  let out = '';
  let i = 0;
  const atStart = () => i === 0;
  while (i < w.length) {
    const rest = w.slice(i);
    const take = (n, urdu) => { out += urdu; i += n; };
    if (rest.startsWith('kh')) { take(2, 'کھ'); continue; }
    if (rest.startsWith('gh')) { take(2, 'گھ'); continue; }
    if (rest.startsWith('chh')) { take(3, 'چھ'); continue; }
    if (rest.startsWith('ch')) { take(2, 'چ'); continue; }
    if (rest.startsWith('sh')) { take(2, 'ش'); continue; }
    if (rest.startsWith('zh')) { take(2, 'ژ'); continue; }
    if (rest.startsWith('ph')) { take(2, 'پھ'); continue; }
    if (rest.startsWith('bh')) { take(2, 'بھ'); continue; }
    if (rest.startsWith('th')) { take(2, 'تھ'); continue; }
    if (rest.startsWith('dh')) { take(2, 'دھ'); continue; }
    if (rest.startsWith('jh')) { take(2, 'جھ'); continue; }
    if (rest.startsWith('rh')) { take(2, 'ڑھ'); continue; }
    if (rest.startsWith('aa')) { take(2, atStart() ? 'آ' : 'ا'); continue; }
    if (rest.startsWith('ee')) { take(2, atStart() ? 'ای' : 'ی'); continue; }
    if (rest.startsWith('oo')) { take(2, atStart() ? 'او' : 'و'); continue; }
    if (rest.startsWith('ai')) { take(2, atStart() ? 'ای' : 'ے'); continue; }
    if (rest.startsWith('au')) { take(2, atStart() ? 'او' : 'و'); continue; }
    if (rest.startsWith('ay')) { take(2, 'ے'); continue; }
    if (rest.startsWith('ey')) { take(2, 'ے'); continue; }
    if (rest.startsWith('ck')) { take(2, 'ک'); continue; }
    const c = w[i];
    const last = i === w.length - 1;
    switch (c) {
      case 'a': take(1, atStart() ? 'ا' : (last ? 'ا' : '')); break;
      case 'b': take(1, 'ب'); break;
      case 'c': take(1, 'ک'); break;
      case 'd': take(1, 'د'); break;
      case 'e': take(1, atStart() ? 'ای' : (last ? 'ے' : 'ی')); break;
      case 'f': take(1, 'ف'); break;
      case 'g': take(1, 'گ'); break;
      case 'h': take(1, 'ہ'); break;
      case 'i': take(1, atStart() ? 'ا' : 'ی'); break;
      case 'j': take(1, 'ج'); break;
      case 'k': take(1, 'ک'); break;
      case 'l': take(1, 'ل'); break;
      case 'm': take(1, 'م'); break;
      case 'n': take(1, last && w.length > 2 ? 'ں' : 'ن'); break;
      case 'o': take(1, atStart() ? 'او' : 'و'); break;
      case 'p': take(1, 'پ'); break;
      case 'q': take(1, 'ق'); break;
      case 'r': take(1, 'ر'); break;
      case 's': take(1, 'س'); break;
      case 't': take(1, 'ت'); break;
      case 'u': take(1, atStart() ? 'ا' : 'و'); break;
      case 'v': take(1, 'و'); break;
      case 'w': take(1, 'و'); break;
      case 'x': take(1, 'کس'); break;
      case 'y': take(1, atStart() ? 'ی' : 'ی'); break;
      case 'z': take(1, 'ز'); break;
      default: i += 1; break;
    }
  }
  return out || word;
}

function convertWord(word) {
  const key = String(word || '').toLowerCase().replace(/['’]/g, '');
  if (Object.prototype.hasOwnProperty.call(WORDS, key)) return WORDS[key];
  // Common suffixes on unknown stems: -on/-un (plural oblique), -ein.
  return transliterateWord(key);
}

// Convert a (possibly mixed) reply to Urdu script. Existing Urdu-script
// spans pass through untouched; Latin words are converted; punctuation
// becomes Urdu punctuation for natural pauses.
function romanUrduToUrduScript(text) {
  let t = String(text || '');
  if (!t.trim()) return t;
  // Phrase replacements on a lowercased working copy, longest first.
  const sorted = [...PHRASES].sort((a, b) => b[0].length - a[0].length);
  for (const [roman, urdu] of sorted) {
    const re = new RegExp(`\\b${roman.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
    t = t.replace(re, urdu);
  }
  // Word-by-word for remaining Latin words.
  t = t.replace(/[A-Za-z][A-Za-z']*/g, (m) => convertWord(m));
  // Urdu punctuation + tidy spacing.
  t = t.replace(/\?/g, '؟').replace(/;/g, '؛').replace(/,/g, '،');
  t = t.replace(/\.(?=\s|$)/g, '۔');
  t = t.replace(/\s+([۔،؟؛!])/g, '$1').replace(/\s+/g, ' ').trim();
  return t;
}

function hasLatinLetters(text) {
  return /[A-Za-z]/.test(String(text || ''));
}

module.exports = { romanUrduToUrduScript, transliterateWord, hasLatinLetters };
