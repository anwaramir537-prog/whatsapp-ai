// 2026-12-28 retest: service order parcel-style nahi hoga.
const assert = require('assert');
const { transition } = require('../services/orderAgent');
const { isUsableSpoken } = require('../utils/spokenVersion');
const { romanUrduToUrduScript } = require('../utils/romanUrduToUrduScript');
const { elevenLabsModelAttempts } = require('../services/tts');

let pass = 0;
function ok(cond, name) { assert(cond, name); pass++; console.log('PASS', name); }

const sellerA = [ // website service seller
  { name: 'Company / Business Website', price: 14999, stock: 99 },
  { name: 'College / School Website', price: 9999, stock: 99 },
  { name: 'Dukaan / General Store Website', price: 6999, stock: 99 },
];
const faqText = 'Pehle demo bana kar dikhayenge, pasand aye to paisay. Aadha advance, baqi tayyar hone par.';
const sellerB = [ // physical seller — parcel flow waisa hi
  { name: 'Kala Suit', price: 3500, stock: 10 },
];

// Exact sequence
let r = transition(null, 'Mujhe business website chahiye', { products: sellerA, faqText });
ok(r && /14,999/.test(r.reply) && !/demo|advance/i.test(r.reply), 'business website: price, demo/advance hardcode nahi (FAQ ka jawab alag)');
ok(!/quantity|parcel|delivery|address/i.test(r.reply), 'business website: no quantity/parcel/address');
ok((r.reply.match(/note kar liya/g) || []).length === 1, 'no repetition');
ok(r.state.step === 'business' && r.state.service === true, 'step=business service=true');

r = transition(r.state, '1', { products: sellerA, faqText });
ok(r.state.step === 'business' && !/quantity/i.test(r.reply), '"1" par quantity nahi, business naam dobara');

r = transition(r.state, 'Wahab', { products: sellerA, faqText });
ok(r.state.step === 'phone' && !/parcel|delivery|address/i.test(r.reply), 'Wahab ke baad WhatsApp number, parcel nahi');

r = transition(r.state, 'Yaar mujhe website aapse banvani hai college website', { products: sellerA, faqText });
ok(r.state.product === 'College / School Website', 'switch college website');
ok(/9,999/.test(r.reply) && !/address|delivery|parcel/i.test(r.reply), 'switch reply price, address capture se bahar');

r = transition(r.state, '03001234567', { products: sellerA, faqText });
ok(r.state.step === 'confirm' && /College/.test(r.reply) && !/Quantity|Address:/.test(r.reply), 'service confirm summary saaf');

r = transition(r.state, 'haan', { products: sellerA, faqText });
ok(r.action === 'save_order' && r.order.quantity === 1 && r.order.total === 9999, 'service order save, total 9999');
ok(!/delivery/i.test(r.reply), 'confirm reply mein delivery nahi');

// Physical seller B isolation: quantity/address lazmi
let b = transition(null, 'Mujhe kala suit chahiye', { products: sellerB });
ok(b.state.service === false, 'seller B physical');
b = transition(b.state, '2', { products: sellerB });
ok(/parcel|naam/i.test(b.reply), 'seller B naam/parcel flow barkarar');
b = transition(b.state, 'Ali Raza', { products: sellerB });
ok(/address/i.test(b.reply), 'seller B delivery address maanga jata hai');

// Voice guards
ok(isUsableSpoken('Address likh dein', 'पता लिख दीजिए') === false, 'Devanagari spoken reject');
const urdu = romanUrduToUrduScript('Shukriya. Ab apna mukammal address likh dein');
ok(/[\u0600-\u06FF]/.test(urdu) && !/[\u0900-\u097F]/.test(urdu), 'local conversion Urdu script, Devanagari nahi');
ok(elevenLabsModelAttempts({}).length === 1, 'ElevenLabs v2 Hindi fallback band');

console.log(`\n${pass} PASS`);
