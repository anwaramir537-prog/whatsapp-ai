// 2026-12-31 20:52-20:53 PKT: smart Gemini jawab college website
// Rs9,999, customer "Please iska demo bhej de" -> Online Shop
// poster gaya, College poster jana chahiye tha. Stale order
// context + unordered history ne taza college topic hara diya.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const orig = Module._load;
Module._load = function (r, ...a) { if (r.includes('models/')) return {}; return orig.call(this, r, ...a); };

let pass = 0;
const ok = (name, cond) => { assert(cond, name); pass++; console.log('PASS', name); };

const { pickMedia } = require('../services/productMedia');
const ITEMS = [
  { name: 'Restaurant Website Demo', kind: 'video', keywords: [] },
  { name: 'College Website Poster', kind: 'image', keywords: ['college', 'website'] },
  { name: 'Online Shop / E-commerce Website', kind: 'image', keywords: ['online shop', 'ecommerce', 'website'] },
  { name: 'Clinic Website Poster', kind: 'image', keywords: [] },
  { name: 'Restaurant Website Poster', kind: 'image', keywords: [] },
  { name: 'Video', kind: 'video', keywords: [] },
];
const STALE = 'Online Shop / E-commerce Website';
const BOT_COLLEGE = 'Bilkul, hum aapke college ke liye behtareen website bana denge. Iska kharcha sirf 9,999 rupay hai aur is mein admission ki maloomat aur courses wagera ki detail shamil hogi. Agar aap kaam shuru karwana chahte hain toh apna naam aur contact number bata dein taake main aapka order note kar sakoon. Aur kuch maloom karna hai?';

// 1) Exact sequence: purani online shop baat + media, phir college
const HIST = [
  'Online shop website',
  '[image] Online Shop / E-commerce Website',
  'College website ki details share karin',
  BOT_COLLEGE,
  'Please iska demo bhej de',
].join('\n');
ok('exact iska demo -> college poster', pickMedia(ITEMS, 'Please iska demo bhej de', STALE, HIST)?.name === 'College Website Poster');

// 2) Topic ulta ho to ulta poster: college pehle, online shop baad mein
const HIST2 = [
  'College website ki details share karin',
  BOT_COLLEGE,
  'Online shop ki website bhi banani hai',
  'Ji bilkul, online shop website ban jayegi, products aur order system ke saath.',
  'iska demo bhej de',
].join('\n');
ok('recent online shop topic wins', pickMedia(ITEMS, 'iska demo bhej de', 'College Website', HIST2)?.name === 'Online Shop / E-commerce Website');

// 3) Recent history mein topic na ho to order context fallback
ok('no recent topic -> order context', pickMedia(ITEMS, 'iska demo bhej de', STALE, 'Assalamu Alaikum\nJi farmaiye')?.name === 'Online Shop / E-commerce Website');

// 4) Explicit naam current message mein hamesha jeete
ok('explicit college in message', pickMedia(ITEMS, 'College website ka demo bhej do', STALE, HIST2)?.name === 'College Website Poster');
ok('explicit clinic in message', pickMedia(ITEMS, 'Clinic ka demo bhej de', STALE, HIST)?.name === 'Clinic Website Poster');

// 5) Caller: history segments + naye messages mehfooz
const wa = fs.readFileSync(path.join(__dirname, '../services/whatsappBaileys.js'), 'utf8');
ok('history newline segments', wa.includes("join('\\n').slice(-1500)"));

console.log(`\n${pass} PASS`);
