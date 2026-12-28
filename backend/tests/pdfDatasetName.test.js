// 2026-12-28: PDF batch dataset + welcome naam/address.
// 100 PDF = ek dataset, agli batch replace + cache saaf, corrupt par
// purana chalta rahe, manual FAQ + customer naam/history mehfooz.
const assert = require('assert');
const Module = require('module');

// faq.js models/FAQ (mongoose) mangta hai — test mein fake model.
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req.endsWith('models/FAQ')) return { find: () => ({ lean: async () => [] }) };
  return origLoad.call(this, req, ...rest);
};
const { replacePdfDataset, getFAQsCached, faqCacheVersion, rankFAQItems } = require('../services/faq');
const { uploadPdfBatch } = require('../services/pdfDataset');
const { extractCustomerName, extractAddressCorrection, addressFor, humanFirst } = require('../utils/customerName');

let pass = 0;
const ok = (c, n) => { assert(c, n); pass++; console.log('PASS', n); };

// In-memory fake FAQ model (mongoose jaisi satah jo code use karta hai)
function fakeModel(seed = []) {
  const docs = seed.map((d) => ({ ...d }));
  const match = (d, f) => Object.entries(f).every(([k, v]) =>
    v && typeof v === 'object' && v.$in ? v.$in.includes(d[k]) : d[k] === v);
  return {
    docs,
    find(filter = {}) {
      const rows = docs.filter((d) => match(d, filter));
      return { limit: () => ({ lean: async () => rows }), lean: async () => rows };
    },
    async bulkWrite(ops) {
      for (const op of ops) {
        const { filter, update } = op.updateOne;
        const found = docs.find((d) => match(d, filter));
        if (found) Object.assign(found, update.$set);
        else docs.push({ ...filter, ...update.$set });
      }
      return { upsertedCount: ops.length, modifiedCount: 0 };
    },
    async deleteMany(filter) {
      const before = docs.length;
      for (let i = docs.length - 1; i >= 0; i--) if (match(docs[i], filter)) docs.splice(i, 1);
      return { deletedCount: before - docs.length };
    },
  };
}

(async () => {
  // --- Seller A: salon (non-web), manual entry + PDF batch A ---
  const model = fakeModel([
    { userId: 'A', question: 'Salon timing kya hai?', answer: 'Subah 10 se raat 9.', source: 'manual' },
    { userId: 'B', question: 'Bridal makeup price?', answer: 'Rs. 50,000 doosra seller.', source: 'pdf' },
  ]);
  const parse = (map) => async (f) => {
    if (f.name === 'corrupt.pdf') throw new Error('bad pdf');
    const items = map[f.name];
    return { items, reliable: !!items?.length, reasons: items ? [] : ['empty'] };
  };

  let r = await uploadPdfBatch('A', [
    { name: 'a1.pdf', buffer: Buffer.from('a1') },
    { name: 'a2.pdf', buffer: Buffer.from('a2') },
    { name: 'a1-copy.pdf', buffer: Buffer.from('a1') },
  ], { model, parseFile: parse({
    'a1.pdf': [{ question: 'Bridal makeup price?', answer: 'Rs. 15,000 hai.' }],
    'a2.pdf': [{ question: 'Haircut price?', answer: 'Rs. 800 hai.' }, { question: 'Salon timing kya hai?', answer: 'PDF wali timing.' }],
    'a1-copy.pdf': [{ question: 'Bridal makeup price?', answer: 'Rs. 15,000 hai.' }],
  })});
  ok(r.files === 2 && r.duplicateFiles === 1, 'batch: same file dedupe, 2 file ek dataset');
  ok(r.skippedManual === 1, 'manual sawal se takraav skip, manual jeeta');
  let aDocs = model.docs.filter((d) => d.userId === 'A');
  ok(aDocs.find((d) => d.question.startsWith('Salon timing')).answer === 'Subah 10 se raat 9.', 'manual FAQ mehfooz');
  ok(rankFAQItems(aDocs, 'bridal makeup price')[0].item.answer.includes('15,000'), 'dataset A jawab: 15,000');
  const v1 = faqCacheVersion('A');

  // --- Batch B replaces A, cache version bump ---
  r = await uploadPdfBatch('A', [{ name: 'b.pdf', buffer: Buffer.from('b') }], { model, parseFile: parse({
    'b.pdf': [{ question: 'Bridal makeup price?', answer: 'Rs. 18,000 hai.' }],
  })});
  aDocs = model.docs.filter((d) => d.userId === 'A');
  ok(rankFAQItems(aDocs, 'bridal makeup price')[0].item.answer.includes('18,000'), 'dataset B jawab badal gaya: 18,000');
  ok(!aDocs.some((d) => d.question.startsWith('Haircut')), 'purani PDF entry (haircut) saaf');
  ok(aDocs.some((d) => d.source === 'manual'), 'manual ab bhi mehfooz');
  ok(faqCacheVersion('A') > v1 && r.cacheVersion === faqCacheVersion('A'), 'cache version bump, purani cache serve nahi hogi');
  ok(model.docs.find((d) => d.userId === 'B').answer.includes('50,000'), 'seller B isolation: doosra dataset untouched');

  // --- Corrupt batch: purana working data + cache waisa hi ---
  const v2 = faqCacheVersion('A');
  await assert.rejects(uploadPdfBatch('A', [
    { name: 'ok.pdf', buffer: Buffer.from('ok') },
    { name: 'corrupt.pdf', buffer: Buffer.from('x') },
  ], { model, parseFile: parse({ 'ok.pdf': [{ question: 'Naya sawal?', answer: 'Naya jawab.' }] }) }), /purana data mehfooz/);
  pass++; console.log('PASS corrupt PDF batch fail');
  aDocs = model.docs.filter((d) => d.userId === 'A');
  ok(rankFAQItems(aDocs, 'bridal makeup price')[0].item.answer.includes('18,000'), 'corrupt ke baad purana dataset chal raha');
  ok(!aDocs.some((d) => d.question.startsWith('Naya')), 'aadhi batch activate nahi hui (atomic)');
  ok(faqCacheVersion('A') === v2, 'corrupt par cache bhi waisa hi');

  // --- 100 file batch = ek dataset; 101 reject ---
  const many = Array.from({ length: 100 }, (_, i) => ({ name: `f${i}.pdf`, buffer: Buffer.from('f' + i) }));
  r = await uploadPdfBatch('C', many, { model, parseFile: async (f) => ({ items: [{ question: `Sawal ${f.name}?`, answer: 'Jawab.' }], reliable: true }) });
  ok(r.files === 100 && r.imported === 100, '100 PDF ek combined dataset');
  await assert.rejects(uploadPdfBatch('C', [...many, { name: 'x.pdf', buffer: Buffer.from('x') }], { model, parseFile: async () => ({ items: [], reliable: false }) }), /100/);
  pass++; console.log('PASS 101 file batch reject (daily/batch hadd)');

  // --- Naam / address ---
  ok(extractCustomerName('Mera naam Wahab hai') === 'Wahab', 'naam extract: Wahab');
  ok(addressFor('Wahab') === 'Wahab bhai', 'Wahab bhai');
  ok(extractCustomerName('main Nadia hoon') === 'Nadia' && addressFor('Nadia') === 'Nadia sister', 'Nadia sister');
  ok(addressFor('Noor') === 'Noor', 'ambiguous Noor neutral');
  ok(addressFor('Zqxwv') === 'Zqxwv', 'unknown naam neutral, guess nahi');
  ok(extractCustomerName('Wahab', { asked: true }) === 'Wahab', 'naam poochne par akela naam');
  ok(extractCustomerName('main theek hoon') === '', '"main theek hoon" naam nahi');
  ok(extractAddressCorrection('bhai mat kaho, main larki hoon') === 'sister', 'correction: sister');
  ok(addressFor('Wahab', 'sister') === 'Wahab sister', 'correction naam andazay par bhaari');
  ok(extractAddressCorrection('sirf naam se bulao') === 'neutral' && addressFor('Nadia', 'neutral') === 'Nadia', 'neutral pasand');
  ok(humanFirst('Ji, bridal makeup Rs. 18,000 hai.', 'Nadia sister') === 'Ji Nadia sister, bridal makeup Rs. 18,000 hai.', 'human-first: pukaro phir FAQ detail');
  ok(humanFirst('Ji Wahab bhai, price ye hai.', 'Wahab bhai') === 'Ji Wahab bhai, price ye hai.', 'naam dobara nahi judta');

  console.log(`\n${pass} PASS`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
