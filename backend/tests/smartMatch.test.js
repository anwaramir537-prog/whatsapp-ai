// Run: node backend/tests/smartMatch.test.js
// 2026-12-26: "College ke liye banvani hai" par rata hua fallback aya tha
// halanke FAQ mein college price maujood thi. Smart keyword matching,
// Jawab: prefix strip aur relevant-FAQ ranking ke regression tests.
const assert = require('assert');
const { matchScore, cleanAnswer } = require('../services/faq');

// Customer ke asal jumle FAQ sawal se match hon (near floor 0.12 se upar,
// stored-answer floor 0.3 ke barabar ya upar).
assert.ok(matchScore('College ke liye banvani hai', 'College ki website ki price kya hai?') >= 0.3);
assert.ok(matchScore('Restaurant ke liye banvani hai', 'Restaurant website ki price kya hai?') >= 0.3);
assert.ok(matchScore('Mujhe website banani hai', 'Website banwani hai') >= 0.3);
assert.ok(matchScore('Hotel ki website chahiye', 'Hotel website ki price kya hai?') >= 0.3);
assert.strictEqual(matchScore('Advance kitna dena hoga?', 'Advance kitna dena hoga?'), 1);

// Ghair-mutaliqa sawal match na ho.
assert.strictEqual(matchScore('cricket match kab hai', 'College ki website ki price kya hai?'), 0);

// Stored answer se prefix strip ho.
assert.strictEqual(cleanAnswer('Jawab: Hotel Website Rs. 9,999 mein banegi.'), 'Hotel Website Rs. 9,999 mein banegi.');
assert.strictEqual(cleanAnswer('A: Aadha advance dena hoga.'), 'Aadha advance dena hoga.');
assert.strictEqual(cleanAnswer('Seedha jawab hai.'), 'Seedha jawab hai.');

console.log('smartMatch tests: ALL PASS');
