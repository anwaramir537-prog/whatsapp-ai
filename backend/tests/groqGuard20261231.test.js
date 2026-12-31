// 2026-12-31 19:30 PKT retest: Groq ok (lastOk 14:29:15Z) phir bhi
// stored-facts fallback + Mirpur fact. Healthz lastError:
// llama-3.3-70b-versatile does not exist (14:29:40Z) — corrective
// retry usi nonexistent fallback model par mar gayi.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const orig = Module._load;
Module._load = function (r, ...a) { if (r.includes('models/')) return {}; return orig.call(this, r, ...a); };

let pass = 0;
const ok = (name, cond) => { assert(cond, name); pass++; console.log('PASS', name); };

// 1) ai.js: nonexistent fallback model code mein nahi, same-model
// retry + gpt-oss reasoning low + bara token budget hai.
const aiSrc = fs.readFileSync(path.join(__dirname, '../services/ai.js'), 'utf8');
ok('no llama fallback model call', !/groqCall\([^)]*llama/.test(aiSrc) && !aiSrc.includes('GROQ_FALLBACK_MODEL'));
ok('same-model retry', aiSrc.includes('same-model retry'));
ok('reasoning_effort low for gpt-oss', aiSrc.includes("reasoning_effort: 'low'"));
ok('groq max_tokens 2048', /max_tokens: 2048/.test(aiSrc));

// 2) Mirpur/city fact: sheher na poochha ho to stitch nahi hoga,
// poochha ho to ayega.
const { composeStoredFacts, cityFactNotAsked } = require('../services/smartReply');
ok('cityFactNotAsked mirpur', cityFactNotAsked('Ji, Mirpur ke college ki website ban jayegi.', 'College website ki details share karin') === true);
ok('city asked allowed', cityFactNotAsked('Ji, Mirpur ke college ki website ban jayegi.', 'Mirpur college website') === false);
const ranked = [
  { score: 1.157, item: { question: 'price', answer: 'College Website discount mein sirf Rs. 9,999 mein banegi.' } },
  { score: 1.157, item: { question: 'features', answer: 'College website: Admission ki maloomat, courses (FSc, ICS.' } },
  { score: 1.10, item: { question: 'mirpur', answer: 'Ji, Mirpur ke college ki website ban jayegi.' } },
];
const facts = composeStoredFacts(ranked, 'College website ki details share karin');
ok('fallback no Mirpur', !/mirpur/i.test(facts));
ok('fallback clean courses', facts.includes('courses.') && !facts.includes('(FSc'));
ok('fallback price present', facts.includes('9,999'));

// 3) Guard: pack mein discount ho to discount wala jawab pass,
// pack se bahar number reject (corrective retry ka mauqa banta hai).
const { checkHallucination } = require('../utils/hallucinationGuard');
ok('guard discount in pack ok', checkHallucination('College website discount mein Rs. 9,999 mein banegi.', 'College Website discount mein sirf Rs. 9,999 mein banegi.').ok);
ok('guard invented number rejected', !checkHallucination('Sirf Rs. 5,555 mein banegi.', 'College Website discount mein sirf Rs. 9,999 mein banegi.').ok);

console.log(`\n${pass} PASS`);
