// 2026-12-31 19:30-19:33 PKT: "College website ke liye demo bhej do"
// do dafa, na poster na honest text. Dashboard: College Website
// Poster mojood. Pick sahi hai (neeche sim), khamoshi queue/hang
// se thi: bina-timeout presence/DB call latke to contact queue ruk
// jati aur agli message kabhi process nahi hoti thi.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const orig = Module._load;
Module._load = function (r, ...a) { if (r.includes('models/')) return {}; return orig.call(this, r, ...a); };

let pass = 0;
const ok = (name, cond) => { assert(cond, name); pass++; console.log('PASS', name); };

// 1) Exact dashboard media list par exact phrase college poster chunta hai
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
for (const t of ['College website ke liye demo bhej do', 'College website ka demo bhej do', 'College website ki demo picture bhej do']) {
  ok(`wantsMedia: ${t}`, wantsMedia(t) && requestedKind(t) === 'image');
  ok(`pick college poster: ${t}`, pickMedia(ITEMS, t, '', 'College website ki details')?.name === 'College Website Poster');
}

// 2) Queue watchdog: latki job agli message ko nahi rokti
const { createContactQueue } = require('../utils/inboundGuard');
(async () => {
  const q = createContactQueue({ maxJobMs: 60 });
  const order = [];
  const hung = q.enqueue('c1', () => new Promise(() => {})); // kabhi khatam nahi
  const next = q.enqueue('c1', async () => { order.push('demo'); });
  await Promise.race([next, new Promise((_, rej) => setTimeout(() => rej(new Error('queue stuck')), 2000))]);
  ok('watchdog: latki job ke baad demo job chali', order.join() === 'demo');
  await hung; // watchdog resolve karega, hang nahi

  // 3) Handler mein latakne wali calls par timeout + media diag
  const wa = fs.readFileSync(path.join(__dirname, '../services/whatsappBaileys.js'), 'utf8');
  ok('finally presence timeout', wa.includes("withTimeout(sock.sendPresenceUpdate('paused', pausedJid), 3000"));
  ok('read receipt timeout', wa.includes("withTimeout(sock.readMessages([up.key]), 3000"));
  ok('db connect timeout', wa.includes("withTimeout(connectDB(), 8000"));
  ok('media diag recorded', wa.includes('lastMediaResult') && wa.includes('mediaHealth'));
  ok('sorry seedha text', wa.includes("'media sorry'"));
  const idx = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
  ok('healthz media diag', idx.includes('mediaHealth()'));

  console.log(`\n${pass} PASS`);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
