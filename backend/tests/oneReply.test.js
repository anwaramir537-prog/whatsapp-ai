// Run: node backend/tests/oneReply.test.js
// 2026-12-27 real-WhatsApp FAIL: har customer message par DO jawab
// (product/catalog canned + FAQ/AI/fallback), Chat Test theek tha.
// Ye test inbound guard (dedupe/append/stale) + Nasir ke 5 + 4 sawalon
// par smartReply ka ek smart jawab verify karta hai (AI down = stored
// facts, canned fallback kabhi nahi jab jawab maujood ho).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req.includes('models/')) {
    return { find: () => ({ limit: () => ({ lean: async () => [] }) }), findOne: () => ({ lean: async () => null }) };
  }
  if (req === 'mongoose') {
    return { Schema: class { index() {} }, model: () => ({ find: () => ({ limit: () => ({ lean: async () => [] }) }) }) };
  }
  return origLoad.call(this, req, ...rest);
};

const { createInboundGuard, createContactQueue } = require('../utils/inboundGuard');
const { smartReply } = require('../services/smartReply');
const { parseFAQCSVWithReport } = require('../utils/csv');

let passed = 0;
const ok = (cond, name) => { assert.ok(cond, name); passed++; console.log('PASS', name); };

(async () => {
  // --- Inbound guard: ek message, ek dafa ---
  const guard = createInboundGuard();
  const now = Date.now();
  const key = { id: 'ABC123', remoteJid: '923001234567@s.whatsapp.net', fromMe: false };
  ok(guard.shouldProcess({ userId: 'u1', type: 'notify', key, messageTimestamp: now / 1000, nowMs: now }), 'live notify pehli dafa process');
  ok(!guard.shouldProcess({ userId: 'u1', type: 'notify', key, messageTimestamp: now / 1000, nowMs: now }), 'wohi message dobara (doosra socket/retry) skip');
  ok(!guard.shouldProcess({ userId: 'u1', type: 'append', key: { ...key, id: 'OLD1' }, messageTimestamp: now / 1000, nowMs: now }), 'history-sync append replay skip');
  ok(!guard.shouldProcess({ userId: 'u1', type: 'notify', key: { ...key, id: 'OLD2' }, messageTimestamp: (now - 60 * 60 * 1000) / 1000, nowMs: now }), 'purana (1 ghanta) message skip');
  ok(!guard.shouldProcess({ userId: 'u1', type: 'notify', key: { ...key, id: 'OWN1', fromMe: true }, messageTimestamp: now / 1000, nowMs: now }), 'apna message skip');
  ok(!guard.shouldProcess({ userId: 'u1', type: 'notify', key: { id: 'G1', remoteJid: '123@g.us' }, messageTimestamp: now / 1000, nowMs: now }), 'group skip');
  ok(guard.shouldProcess({ userId: 'u2', type: 'notify', key, messageTimestamp: now / 1000, nowMs: now }), 'doosra seller, wohi id = alag (isolation)');

  // --- Per-contact queue: tartib pakki, parallel nahi ---
  const q = createContactQueue();
  const order = [];
  await Promise.all([1, 2, 3].map((n) => q.enqueue('c1', async () => {
    await new Promise((r) => setTimeout(r, (4 - n) * 5));
    order.push(n);
  })));
  ok(order.join(',') === '1,2,3', 'ek customer ke jawab tartib se');

  // --- Nasir ke sawal: ek smart jawab, canned fallback nahi ---
  const csvPath = process.env.FAQ_CSV || path.join(__dirname, 'fixtures', 'website_faq_v5.csv');
  let items = [];
  if (fs.existsSync(csvPath)) {
    items = parseFAQCSVWithReport(fs.readFileSync(csvPath, 'utf8')).items;
  }
  if (!items.length) {
    items = [
      { question: 'Kis qusom ki website hai?', answer: 'College, hotel, restaurant, dukaan, clinic, mobile shop, company sab ki.' },
      { question: 'Ma na karobar ki website banani ha', answer: 'Zaroor bhai, karobar ki website Rs. 14,999 hai, pehle demo bana kar dikhayenge.' },
      { question: 'Is website ka rate kaya ha', answer: 'Rate type par hai: dukaan 6,999, college/hotel 9,999, company 14,999.' },
      { question: 'Design konsa banata ho?', answer: 'Modern mobile-friendly design hoga, aap ke business ke rang ke hisaab se.' },
      { question: 'AP kitna expert hain is kaam mein?', answer: 'Hum website banane mein mahir hain, pehle demo dekh kar faisla karein.' },
      { question: 'College website ki price kya hai?', answer: 'College website Rs. 9,999 mein banegi.' },
      { question: 'Demo bhej do', answer: 'Demo ke liye apne business ka naam bhej dein.' },
    ];
  }
  const deps = {
    loadFAQs: async () => items,
    identity: { businessName: 'Nasir Website Service' },
    products: [
      { name: 'College / School Website', price: 9999 },
      { name: 'Company / Business Website', price: 14999 },
    ],
    askAI: async () => { throw new Error('ai down (test)'); },
  };
  const cases = [
    ['kis qusom ki website ha', /college/i],
    ['Ma na karobar ki website banani ha', /14,?999/],
    ['Is website ka rate kaya ha', /9,?999|6,?999|14,?999/],
    ['Design Konsa banata ho', /design/i],
    ['AP Katna expert Hain is Kam ma', /mahir|demo/i],
    ['Mujhe college website banani hai', /9,?999/],
    ['Aap kitne expert Hain', /mahir|demo/i],
    ['Demo bhej de college website ka', /demo/i],
  ];
  for (const [text, expect] of cases) {
    const r = await smartReply({ userId: 'u1', text, history: [], deps });
    ok(r && r.text && expect.test(r.text), `smart jawab: ${text}`);
    ok(!/Shukriya message ke liye/.test(r.text), `canned fallback nahi: ${text}`);
    ok(!/available hai\. Is ki price/.test(r.text), `catalog canned nahi: ${text}`);
  }

  console.log(`\n${passed} passed`);
})().catch((e) => { console.error(e); process.exit(1); });
