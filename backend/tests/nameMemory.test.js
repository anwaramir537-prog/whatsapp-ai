// 2026-12-29 Nasir: "paly name bi Nahin pochta, Male female ko
// pachanta Nahin, memory teek nain". Wajah: naam sirf zindagi mein
// ek dafa poochha jata tha, naam capture sirf smart-reply path mein
// tha (order flow mein Wahab business naam ban gaya, customerName
// save nahi hua), aur order summary/booking mein bhai/sister
// address tha hi nahi.
const { extractCustomerName, extractAddressCorrection, addressFor, humanFirst } = require('../utils/customerName');
const { nameAskFor, todayPKT } = require('../utils/customerName');
const { transition } = require('../services/orderAgent');
let pass = 0, fail = 0;
const ok = (c, n) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const today = todayPKT();

// Fresh contact: pehle message par naam poochho.
ok(/naam kya hai/.test(nameAskFor({}, today)), 'fresh contact welcome naam poochhta hai');
ok(/naam kya hai/.test(nameAskFor({ nameAskedAt: new Date(Date.now() - 86400000) }, today)),
  'kal poochha tha naam na mila to aaj phir poochho');
ok(nameAskFor({ nameAskedAt: new Date() }, today) === '', 'aaj poochh liya to dobara tang nahi');
// Returning customer: naam yaad, izzat se pukaro, dobara na poochho.
ok(/Wahab bhai/.test(nameAskFor({ customerName: 'Wahab' }, today)), 'returning Wahab bhai');
ok(/Nadia sister/.test(nameAskFor({ customerName: 'Nadia' }, today)), 'returning Nadia sister');
ok(!/naam kya hai/.test(nameAskFor({ customerName: 'Wahab' }, today)), 'naam ho to dobara nahi poochhta');

// Male/female pehchan + ambiguous neutral + correction final.
ok(addressFor('Wahab') === 'Wahab bhai', 'Wahab -> bhai');
ok(addressFor('Nadia') === 'Nadia sister', 'Nadia -> sister');
ok(addressFor('Noor') === 'Noor', 'ambiguous Noor neutral');
ok(addressFor('Xyzabc') === 'Xyzabc', 'unknown naam neutral, guess nahi');
ok(addressFor('Wahab', extractAddressCorrection('bhai mat kaho, main larki hoon')) === 'Wahab sister', 'correction bhaari');
ok(addressFor('Wahab', extractAddressCorrection("I'm a woman, don't call me bhai")) === 'Wahab sister', 'English female correction overrides inferred address');
ok(addressFor('Nadia', extractAddressCorrection("I am a man, don't call me sister")) === 'Nadia bhai', 'English male correction overrides inferred address');
ok(extractCustomerName('Wahab', { asked: true }) === 'Wahab', 'poochhne par akela naam save');
ok(extractCustomerName('mera naam Nadia hai') === 'Nadia', 'mera naam Nadia save');
ok(extractCustomerName('College website ka demo bhej do', { asked: true }) === '', 'demo maang naam nahi banti');

// Summary/booking jawab mein address (whatsapp layer humanFirst lagata hai).
ok(/^Ji Wahab bhai, tafseel/.test(humanFirst('Tafseel ye hai:\nService: College', 'Wahab bhai')), 'summary Wahab bhai se shuru');
ok(/^Ji Nadia sister, mubarak/.test(humanFirst('Mubarak ho! Booking confirm', 'Nadia sister')), 'booking Nadia sister se shuru');

// Memory: booking ke baad demo maang purana context (college) use kare.
const done = { step: 'done', product: 'College / School Website', lastProduct: 'College / School Website', lastOrderNumber: 'WA-161961' };
const r = transition({ ...done }, 'College website ka demo bhej do',
  { products: [{ name: 'College / School Website', price: 9999, category: 'website service' }] });
ok(r && r.action === 'media_request' && /college/i.test(r.mediaProduct || ''), 'booking ke baad demo context yaad');

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
