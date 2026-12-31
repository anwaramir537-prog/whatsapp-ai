// 2026-12-31 19:42 PKT: "Kali website ka demo bhej de" -> poster
// nahi aya, healthz media diag par koi naya attempt bhi nahi.
// Kali = college (boli hui shakal), bhej de = send verb variant,
// chalti baat College ki thi, purana context Online Shop tha.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const orig = Module._load;
Module._load = function (r, ...a) { if (r.includes('models/')) return {}; return orig.call(this, r, ...a); };

let pass = 0;
const ok = (name, cond) => { assert(cond, name); pass++; console.log('PASS', name); };

const { pickMedia, wantsMedia, requestedKind } = require('../services/productMedia');
const ITEMS = [
  { name: 'Restaurant Website Demo', kind: 'video', keywords: [] },
  { name: 'College Website Poster', kind: 'image', keywords: [] },
  { name: 'Online Shop Poster', kind: 'image', keywords: [] },
  { name: 'Clinic Website Poster', kind: 'image', keywords: [] },
  { name: 'Restaurant Website Poster', kind: 'image', keywords: [] },
  { name: 'Video', kind: 'video', keywords: [] },
  { name: 'Video', kind: 'video', keywords: [] },
  { name: 'Video', kind: 'video', keywords: [] },
  { name: 'Video', kind: 'video', keywords: [] },
];
const HIST = 'College website ki details share karin College Website discount mein sirf Rs. 9,999 mein banegi. College website: Admission ki maloomat, courses.';
const STALE = 'Online Shop / E-commerce Website';

// 1) Exact phrase: intent + college poster, stale context ke bawajood
ok('exact wantsMedia', wantsMedia('Kali website ka demo bhej de') && requestedKind('Kali website ka demo bhej de') === 'image');
ok('exact pick college (history)', pickMedia(ITEMS, 'Kali website ka demo bhej de', STALE, HIST)?.name === 'College Website Poster');
ok('exact pick college (no ctx, alias)', pickMedia(ITEMS, 'Kali website ka demo bhej de')?.name === 'College Website Poster');

// 2) Send verb variants: demo/picture/poster/design/sample + de/do/dain/dijiye/bhejo/bhejain
for (const t of [
  'demo bhej de', 'demo bhej do', 'demo bhej dain', 'demo dijiye',
  'demo bhejo', 'demo bhejain', 'picture bhej de', 'poster bhej dain',
  'design bhej de', 'sample dijiye', 'tasveer bhejain', 'demo de do',
  'College ka demo dijiye', 'colage website ka poster bhej de',
]) {
  ok(`wantsMedia variant: ${t}`, wantsMedia(t));
  ok(`pick college variant: ${t}`, pickMedia(ITEMS, t, STALE, HIST)?.name === 'College Website Poster');
}

// 3) Generic demo + recent college history beats stale online-shop context
ok('generic demo recent history wins', pickMedia(ITEMS, 'demo bhej de', STALE, HIST)?.name === 'College Website Poster');

// 4) No pick -> null (caller honest text bhejta hai, khamoshi nahi)
ok('unknown product null', pickMedia(ITEMS, 'hotel ka demo bhej de', '', 'hotel website ki details') === null);

// 5) Handler: name gate media nahi rokta, history hamesha load hoti hai
const wa = fs.readFileSync(path.join(__dirname, '../services/whatsappBaileys.js'), 'utf8');
ok('name gate bypass for media', wa.includes('namePromptJustIssued && !wantsMedia(text)'));
ok('history always loaded', !wa.includes("if (!mediaContext) {\n          try {\n            const recent"));
ok('honest fallback on no match', wa.includes("handlerDiag.lastMediaResult = 'not-matched'"));

console.log(`\n${pass} PASS`);
