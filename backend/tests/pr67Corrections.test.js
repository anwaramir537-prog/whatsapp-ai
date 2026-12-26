// Run: node backend/tests/pr67Corrections.test.js
// PR #67 final corrections (2026-12-26): PDF ingestion asal PDF
// files se, atomic replacement intentional DB failure ke saath,
// multi-intent prompt/jawab/fallback, cross-seller isolation.
// DB/AI stub hain — PDF parsing (pdf-parse, asal dependency),
// extraction, replacement aur retrieval asal code se chalte hain.
// Ye mocked tests hain: production-ready ka dawa in se nahi banta,
// live WhatsApp test merge/deploy ke baad hoga.
const assert = require('assert');
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req.includes('models/')) {
    return { find: () => ({ limit: () => ({ lean: async () => [] }), lean: async () => [] }), findOne: () => ({ lean: async () => null }) };
  }
  if (req === 'mongoose') {
    return { Schema: class { index() {} }, model: () => ({ find: () => ({ limit: () => ({ lean: async () => [] }) }) }) };
  }
  return origLoad.call(this, req, ...rest);
};

const { extractQAWithReport } = require('../utils/pdfFaq');
const { replaceFAQs } = require('../services/faq');
const { smartReply } = require('../services/smartReply');
const { parseFAQCSVWithReport } = require('../utils/csv');

let passed = 0;
const ok = (cond, name) => { assert.ok(cond, name); passed++; console.log('PASS', name); };

// --- Asal text-based PDF banao (koi nayi dependency nahi) ---
function makePDF(lines) {
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const content = ['BT /F1 12 Tf 50 800 Td 16 TL',
    ...lines.map((l) => `(${esc(l)}) Tj T*`), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((o) => { pdf += `${String(o).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

async function pdfText(buffer) {
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: buffer });
  const data = await parser.getText();
  try { await parser.destroy(); } catch {}
  return data.text || '';
}

// --- Fake FAQ model (atomic replacement test ke liye) ---
function fakeModel(seed, { failBulkWrite = false, failDelete = false } = {}) {
  const docs = seed.map((d) => ({ ...d }));
  const match = (d, q) => d.userId === q.userId
    && (!q.question || (q.question.$in ? q.question.$in.includes(d.question) : d.question === q.question));
  return {
    docs,
    find: (q) => ({ lean: async () => docs.filter((d) => match(d, q)).map((d) => ({ ...d })) }),
    bulkWrite: async (ops) => {
      if (failBulkWrite) throw new Error('intentional db write failure');
      let upsertedCount = 0; let modifiedCount = 0;
      for (const op of ops) {
        const { filter, update } = op.updateOne;
        const found = docs.find((d) => d.userId === filter.userId && d.question === filter.question);
        if (found) { if (found.answer !== update.$set.answer) { found.answer = update.$set.answer; modifiedCount++; } }
        else { docs.push({ userId: filter.userId, question: filter.question, answer: update.$set.answer }); upsertedCount++; }
      }
      return { upsertedCount, modifiedCount };
    },
    deleteMany: async (q) => {
      if (failDelete) throw new Error('intentional delete failure');
      const before = docs.length;
      for (let i = docs.length - 1; i >= 0; i--) if (match(docs[i], q)) docs.splice(i, 1);
      return { deletedCount: before - docs.length };
    },
  };
}

(async () => {
  // ===== 1) PDF ingestion: asal PDF, mukhtalif layouts =====
  const qaPdf = makePDF([
    'Q: Delivery kitne din mein hogi?',
    'A: Delivery 2 se 3 din mein ho jati hai.',
    'Q: Cash on delivery hai?',
    'A: Ji, cash on delivery available hai.',
    'Q: Return policy kya hai?',
  ]);
  const qaReport = extractQAWithReport(await pdfText(qaPdf));
  ok(qaReport.extracted === 2 && qaReport.items[0].answer.includes('2 se 3 din'), 'pdf Q/A layout: 2 extracted');
  ok(qaReport.rejected === 1, 'pdf Q/A layout: bina jawab sawal rejected gina');
  ok(qaReport.reliable === true, 'pdf Q/A layout: reliable');

  const sawalPdf = makePDF([
    'Sawal: Timing kya hai?',
    'Jawab: Subah 9 se raat 9 baje tak khula hai.',
    'Sawal: Address kya hai?',
    'Jawab: Main Bazaar, dukaan number 12 hai.',
  ]);
  const sawalReport = extractQAWithReport(await pdfText(sawalPdf));
  ok(sawalReport.extracted === 2 && sawalReport.items[1].answer.includes('Main Bazaar'), 'pdf Sawal/Jawab layout');

  const paraPdf = makePDF([
    'Hamari dukaan ki maloomat',
    '',
    'Delivery charges kitne hain?',
    '',
    'Delivery charges Rs. 250 hain.',
    '',
    'Warranty kitni milti hai?',
    '',
    'Har product par 6 mahine ki warranty hai.',
  ]);
  const paraReport = extractQAWithReport(await pdfText(paraPdf));
  ok(paraReport.extracted === 2 && paraReport.items[0].answer.includes('250'), 'pdf paragraph ? layout');

  const dupPdf = makePDF([
    'Q: Price kya hai?', 'A: Rs. 500 hai.',
    'Q: Price kya hai?', 'A: Rs. 900 hai.',
    'Q: Delivery hai?', 'A: Ji delivery hai.',
  ]);
  const dupReport = extractQAWithReport(await pdfText(dupPdf));
  ok(dupReport.extracted === 2 && dupReport.ambiguous === 1, 'pdf duplicate mukhtalif jawab ambiguous gina');

  // Khali/scanned aur garbled PDF: reliable nahi, replace mana.
  const emptyReport = extractQAWithReport(await pdfText(makePDF([''])));
  ok(emptyReport.extracted === 0 && emptyReport.reliable === false, 'pdf khali: unreliable, replace nahi hoga');
  const garbled = extractQAWithReport('� � � 12345 !!! ### $$$ %%% ^^^ &&& ***');
  ok(garbled.reliable === false && garbled.reasons.length > 0, 'pdf garbled text: unreliable');
  const orphan = extractQAWithReport('A: Ye jawab bina sawal ke hai.\nA: Ye bhi bina sawal ke hai.\nQ: Ek sawal hai?\nA: Ek jawab hai.');
  ok(orphan.ambiguous === 2 && orphan.reliable === false, 'pdf orphan jawab zyada: unreliable');

  // ===== 2) Atomic replacement =====
  const seed = [
    { userId: 'sellerA', question: 'Purana sawal?', answer: 'Purana jawab.' },
    { userId: 'sellerA', question: 'Price kya hai?', answer: 'Rs. 500 hai.' },
    { userId: 'sellerB', question: 'Price kya hai?', answer: 'Seller B ka jawab.' },
  ];
  const model = fakeModel(seed);
  const replaced = await replaceFAQs('sellerA', [
    { question: 'Price kya hai?', answer: 'Rs. 700 hai.' },
    { question: 'Delivery hai?', answer: 'Ji delivery hai.' },
  ], { model });
  const aDocs = model.docs.filter((d) => d.userId === 'sellerA');
  ok(aDocs.length === 2 && aDocs.some((d) => d.answer === 'Rs. 700 hai.') && !aDocs.some((d) => d.question === 'Purana sawal?'), 'atomic: naya set laga, purana extra hata');
  ok(model.docs.some((d) => d.userId === 'sellerB' && d.answer === 'Seller B ka jawab.'), 'atomic: dusre seller ka data mehfooz');
  ok(replaced.removedOld === 1, 'atomic: removedOld report sahi');

  // Intentional DB write failure: asal data mehfooz rehna chahiye.
  const failModel = fakeModel(seed, { failBulkWrite: true });
  let threw = false;
  try {
    await replaceFAQs('sellerA', [{ question: 'Naya sawal?', answer: 'Naya jawab.' }], { model: failModel });
  } catch { threw = true; }
  const failDocs = failModel.docs.filter((d) => d.userId === 'sellerA');
  ok(threw && failDocs.length === 2 && failDocs.some((d) => d.answer === 'Purana jawab.'), 'atomic failure: write fail par purana data mehfooz');

  // Khali dataset replace mana.
  let emptyThrew = false;
  try { await replaceFAQs('sellerA', [], { model: fakeModel(seed) }); } catch { emptyThrew = true; }
  ok(emptyThrew, 'atomic: khali dataset se replace mana');

  // ===== 3) Multi-intent prompt / jawab / fallback / isolation =====
  const store = {
    sellerA: [
      { question: 'Advance kitna dena hoga?', answer: 'Aadha advance dena hoga, baqi tayyar hone par.' },
      { question: 'Payment kaise karun?', answer: 'Payment JazzCash ya SadaPay se hogi.' },
      { question: 'Delivery kitne din mein hogi?', answer: 'Delivery 3 din mein ho jati hai.' },
    ],
    sellerB: [{ question: 'Karahi ki price kya hai?', answer: 'Karahi Rs. 1,800 ki hai.' }],
  };
  let seenPrompt = '';
  const goodAI = async ({ prompt }) => {
    seenPrompt = prompt;
    return 'Ji bhai, aadha advance dena hoga aur baqi tayyar hone par. Payment JazzCash ya SadaPay se kar sakte hain, delivery 3 din mein ho jayegi.';
  };
  const multi = await smartReply({
    userId: 'sellerA', text: 'advance kitna hai aur payment kaisay karun aur delivery kitne din?',
    deps: { loadFAQs: async (id) => store[id] || [], askAI: goodAI, identity: {}, products: [] },
  });
  ok(seenPrompt.includes('Aadha advance') && seenPrompt.includes('JazzCash') && seenPrompt.includes('3 din'), 'multi-intent: prompt mein tamam facts');
  ok(!seenPrompt.includes('karahi') && !seenPrompt.includes('1,800'), 'isolation: dusre seller ka fact prompt mein nahi');
  ok(multi.text.includes('advance') && multi.text.includes('JazzCash') && multi.text.includes('3 din'), 'multi-intent: AI jawab har intent cover kare');

  const downAI = async () => { throw new Error('provider down'); };
  const fallback = await smartReply({
    userId: 'sellerA', text: 'advance kitna hai aur payment kaisay karun?',
    deps: { loadFAQs: async (id) => store[id] || [], askAI: downAI, identity: {}, products: [] },
  });
  ok(fallback.text.includes('Aadha advance') && fallback.text.includes('JazzCash'), 'AI fail: multi-fact fallback dono jawab de');
  ok(fallback.text.length > 60, 'AI fail: ek-line rata jawab nahi');

  // Review v9: CSV header mapping echo (Query,Response bhi chale).
  const mapped = parseFAQCSVWithReport(Buffer.from('Query,Response\nPrice kya hai?,Rs. 100'));
  ok(mapped.items.length === 1 && mapped.headerMapping.question === 'query' && mapped.headerMapping.answer === 'response', 'csv: header mapping echo query/response');
  const noHeader = parseFAQCSVWithReport(Buffer.from('Timing kya hai?,Subah 9 se raat 9'));
  ok(noHeader.headerMapping.headerRow === false, 'csv: bina-header mapping headerRow false');

  console.log(`\npr67Corrections tests: ALL PASS (${passed})`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
