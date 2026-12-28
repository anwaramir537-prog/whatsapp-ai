const multer = require('multer');
const { PDFParse } = require('pdf-parse');
const { upsertFAQs, replaceFAQs, invalidateFAQCache } = require('../services/faq');
const { connectDB } = require('../db');
const { parseFAQCSVWithReport } = require('../utils/csv');
const { extractQAWithReport } = require('../utils/pdfFaq');
const { uploadPdfBatch } = require('../services/pdfDataset');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// Replace hamesha atomic staging se hota hai (services/faq.js
// replaceFAQs): purana FAQ pehle delete kabhi nahi, import fail
// ho to asal data mehfooz. Merge sirf upsert hai.
async function saveFAQs(userId, items, merge) {
  if (merge) {
    const count = await upsertFAQs(userId, items);
    return { inserted: count, removedOld: 0 };
  }
  const r = await replaceFAQs(userId, items);
  return { inserted: r.written, removedOld: r.removedOld };
}

exports.uploadMiddleware = upload.single('file');
exports.uploadBatchMiddleware = upload.array('files', 100);

// Ek PDF parse karke sawal-jawab nikalo (batch service ke liye).
async function parsePdfFile(file) {
  const parser = new PDFParse({ data: file.buffer });
  const data = await parser.getText();
  try { await parser.destroy(); } catch {}
  return extractQAWithReport(data.text || '');
}

// Batch upload: 1-100 PDF = EK active dataset. Agli batch purane PDF
// dataset ko replace + cache saaf; manual FAQ mehfooz. Ek bhi PDF
// corrupt ho to purana working data chalta rehta hai.
exports.uploadFAQBatch = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const files = (req.files || []).filter((f) => (f.originalname || '').toLowerCase().endsWith('.pdf'));
    if (!files.length) return res.status(400).json({ error: 'PDF files required (field: files)' });
    const r = await uploadPdfBatch(userId, files.map((f) => ({ name: f.originalname, buffer: f.buffer })), { parseFile: parsePdfFile });
    res.json({ ok: true, mode: 'pdf-dataset-replace', datasetId: r.datasetId, files: r.files, duplicateFiles: r.duplicateFiles, imported: r.imported, removedOld: r.removedOld, skippedManual: r.skippedManual, cacheVersion: r.cacheVersion });
  } catch (e) {
    res.status(e.status || 500).json({ error: e?.message || 'batch upload failed', reason: e.reason || null, file: e.file || null, imported: 0 });
  }
};

exports.uploadFAQ = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    if (!req.file) return res.status(400).json({ error: 'file required' });

    const name = (req.file.originalname || '').toLowerCase();
    let items = [];
    let extraction = null;

    if (name.endsWith('.pdf')) {
      let text = '';
      try {
        const parser = new PDFParse({ data: req.file.buffer });
        const data = await parser.getText();
        text = data.text || '';
        try { await parser.destroy(); } catch {}
      } catch (e) {
        return res.status(400).json({ error: 'PDF parhi nahi ja saki, purana FAQ mehfooz hai', reliable: false, reason: 'pdf-parse-failed', reasons: ['pdf-parse-failed'], imported: 0, rejected: 0, ambiguous: 0 });
      }
      extraction = extractQAWithReport(text);
      items = extraction.items;
    } else if (name.endsWith('.txt')) {
      extraction = extractQAWithReport(req.file.buffer.toString('utf8'));
      items = extraction.items;
    } else if (name.endsWith('.json')) {
      let rejected = 0;
      try {
        const parsed = JSON.parse(req.file.buffer.toString('utf8'));
        const rows = Array.isArray(parsed) ? parsed
          : (parsed && typeof parsed === 'object')
            ? Object.entries(parsed).map(([question, answer]) => ({ question, answer }))
            : [];
        for (const x of rows) {
          if (x && typeof x.question === 'string' && typeof x.answer === 'string' && x.question.trim() && x.answer.trim()) {
            items.push({ question: x.question.trim(), answer: x.answer.trim() });
          } else rejected++;
        }
        items = items.slice(0, 1000);
      } catch { rejected = 1; }
      extraction = { extracted: items.length, rejected, ambiguous: 0, duplicates: 0, reliable: items.length > 0 };
    } else {
      return res.status(400).json({ error: 'Unsupported file type. Please upload .pdf, .txt, or .json' });
    }

    // Unreliable extraction (khali/scanned/garbled PDF, ya ambiguous
    // zyada) par purana FAQ replace kabhi nahi — seller ko gintee
    // ke saath seedha batao (PR #67 corrections).
    if (!items.length || !extraction.reliable) {
      return res.status(400).json({
        error: 'file se pakke sawal-jawab nahi mile, purana FAQ mehfooz hai',
        reliable: false,
        reason: (extraction.reasons || [])[0] || 'unreliable-extraction',
        imported: 0,
        extracted: extraction.extracted,
        rejected: extraction.rejected,
        ambiguous: extraction.ambiguous,
        duplicates: extraction.duplicates,
        reasons: extraction.reasons || [],
      });
    }
    const merge = (req.query?.merge === '1') || (req.query?.merge === 'true');
    // PDF (merge na ho to) = naya active dataset: purani PDF entries
    // saaf + cache clean, manual FAQ mehfooz.
    if (!merge && name.endsWith('.pdf')) {
      const r = await uploadPdfBatch(userId, [{ name: req.file.originalname, buffer: req.file.buffer }], { parseFile: async () => extraction });
      return res.json({ ok: true, mode: 'pdf-dataset-replace', datasetId: r.datasetId, inserted: r.imported, removedOld: r.removedOld, skippedManual: r.skippedManual, cacheVersion: r.cacheVersion, imported: items.length, extracted: extraction.extracted, rejected: extraction.rejected, ambiguous: extraction.ambiguous, duplicates: extraction.duplicates });
    }
    const saved = await saveFAQs(userId, items, merge);
    res.json({
      ok: true, mode: merge ? 'merge' : 'replace',
      inserted: saved.inserted, removedOld: saved.removedOld,
      imported: items.length, extracted: extraction.extracted,
      rejected: extraction.rejected, ambiguous: extraction.ambiguous,
      duplicates: extraction.duplicates,
    });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'upload failed' });
  }
};

exports.listFAQ = async (req, res) => {
  try {
    await connectDB();
    const FAQ = require('../models/FAQ');
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const items = await FAQ.find({ userId }).limit(500).lean();
    res.json({ items });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'list failed' });
  }
};

exports.importFAQCSV = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    if (!req.file) return res.status(400).json({ error: 'file required' });
    const name = (req.file.originalname || '').toLowerCase();
    if (!name.endsWith('.csv')) return res.status(400).json({ error: 'please upload a .csv file with Question,Answer columns' });
    const parsed = parseFAQCSVWithReport(req.file.buffer);
    const items = parsed.items.slice(0, 2000);

    if (!items.length) {
      return res.status(400).json({ error: 'CSV mein koi durust sawal-jawab nahi mila, purana FAQ mehfooz hai', imported: 0, rejected: parsed.rejected, duplicates: parsed.duplicates, headerMapping: parsed.headerMapping || null });
    }
    const merge = (req.query?.merge === '1') || (req.query?.merge === 'true');
    const saved = await saveFAQs(userId, items, merge);
    res.json({ ok: true, mode: merge ? 'merge' : 'replace', inserted: saved.inserted, removedOld: saved.removedOld, imported: items.length, rejected: parsed.rejected, duplicates: parsed.duplicates, headerMapping: parsed.headerMapping || null });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'csv import failed' });
  }
};

exports.createFAQ = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const { question, answer } = req.body || {};
    if (!question || !answer) return res.status(400).json({ error: 'question and answer required' });
    const FAQ = require('../models/FAQ');
    const doc = await FAQ.create({ userId, question, answer, source: 'manual' });
    invalidateFAQCache(userId);
    res.json({ ok: true, item: { id: doc._id.toString(), question: doc.question, answer: doc.answer } });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'create failed' });
  }
};

exports.updateFAQ = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const id = String(req.params.id);
    const { question, answer } = req.body || {};
    const FAQ = require('../models/FAQ');
    const doc = await FAQ.findOneAndUpdate({ _id: id, userId }, { $set: { question, answer } }, { new: true });
    if (!doc) return res.status(404).json({ error: 'not found' });
    invalidateFAQCache(userId);
    res.json({ ok: true, item: { id: doc._id.toString(), question: doc.question, answer: doc.answer } });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'update failed' });
  }
};

exports.deleteFAQ = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    const id = String(req.params.id);
    const FAQ = require('../models/FAQ');
    await FAQ.deleteOne({ _id: id, userId });
    invalidateFAQCache(userId);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'delete failed' });
  }
};
