const multer = require('multer');
const { PDFParse } = require('pdf-parse');
const { upsertFAQs, invalidateFAQCache } = require('../services/faq');
const { connectDB } = require('../db');
const { parseFAQCSVWithReport } = require('../utils/csv');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function extractQA(text) {
  const clean = (s) => String(s || '')
    .replace(/[\u00A0\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lines = text.split(/\r?\n/).map((l) => clean(l)).filter((l) => !/^--\s*\d+\s*of\s*\d+\s*--$/.test(l));

  // Build paragraphs separated by blank lines
  const paras = [];
  let buf = [];
  for (const l of lines) {
    if (!l) {
      if (buf.length) { paras.push(clean(buf.join(' '))); buf = []; }
    } else {
      buf.push(l);
    }
  }
  if (buf.length) paras.push(clean(buf.join(' ')));

  const res = [];
  const pushPair = (q, a) => {
    const Q = clean(q).replace(/^q(uestion)?\s*[:\-\.]\s*/i, '');
    const A = clean(a).replace(/^a(nswer)?\s*[:\-\.]\s*/i, '');
    if (Q && A && Q.length > 2 && A.length > 1) res.push({ question: Q, answer: A });
  };

  // Heuristic 0: Line-based Q:/A: blocks (wrapped lines are joined)
  {
    let curQ = null; let curA = [];
    const flush = () => { if (curQ && curA.length) pushPair(curQ, curA.join(' ')); };
    for (const l of lines) {
      if (/^q(uestion)?\s*[:\-\.]/i.test(l)) { flush(); curQ = l; curA = []; }
      else if (/^a(nswer)?\s*[:\-\.]/i.test(l)) { if (curQ) curA.push(l); }
      else if (curQ && curA.length) { curA.push(l); }
      else if (curQ) { curQ += ' ' + l; }
    }
    flush();
  }

  // Heuristic 1: Explicit Q:/A:
  let q = null; let a = [];
  for (const p of paras) {
    if (/^q(uestion)?\s*[:\-\.]/i.test(p)) {
      if (q && a.length) pushPair(q, a.join(' '));
      q = p.replace(/^q(uestion)?\s*[:\-\.]\s*/i, ''); a = [];
    } else if (/^a(nswer)?\s*[:\-\.]/i.test(p)) {
      a.push(p.replace(/^a(nswer)?\s*[:\-\.]\s*/i, ''));
    } else if (q) {
      a.push(p);
    }
  }
  if (q && a.length) pushPair(q, a.join(' '));

  // Heuristic 2: Paragraph ending with ? followed by next paragraph as answer
  for (let i = 0; i < paras.length - 1; i++) {
    const cur = paras[i];
    const nxt = paras[i + 1];
    if (/[\?\u061F]\s*$/.test(cur)) { // supports Arabic question mark too
      pushPair(cur, nxt);
    }
  }

  // Heuristic 3: Line-based bullets ending with ?
  for (let i = 0; i < lines.length - 1; i++) {
    const cur = lines[i];
    const nxt = lines[i + 1];
    if (/^(?:[-•\u2022]\s*)?.+\?$/.test(cur) && nxt) {
      pushPair(cur.replace(/^[-•\u2022]\s*/, ''), nxt);
    }
  }

  // Deduplicate by normalized question
  const seen = new Set();
  const out = [];
  for (const it of res) {
    const key = it.question.toLowerCase();
    if (!seen.has(key)) { seen.add(key); out.push(it); }
  }
  return out.slice(0, 1000);
}

exports.uploadMiddleware = upload.single('file');

exports.uploadFAQ = async (req, res) => {
  try {
    await connectDB();
    const userId = String(req.params.userId);
    if (req.user?.id !== userId) return res.status(403).json({ error: 'forbidden' });
    if (!req.file) return res.status(400).json({ error: 'file required' });

    const name = (req.file.originalname || '').toLowerCase();
    let items = [];

    if (name.endsWith('.pdf')) {
      const parser = new PDFParse({ data: req.file.buffer });
      const data = await parser.getText();
      try { await parser.destroy(); } catch {}
      items = extractQA(data.text).slice(0, 1000);
    } else if (name.endsWith('.txt')) {
      const text = req.file.buffer.toString('utf8');
      items = extractQA(text).slice(0, 1000);
    } else if (name.endsWith('.json')) {
      try {
        const parsed = JSON.parse(req.file.buffer.toString('utf8'));
        if (Array.isArray(parsed)) {
          items = parsed
            .filter(x => x && typeof x.question === 'string' && typeof x.answer === 'string')
            .map(x => ({ question: x.question.trim(), answer: x.answer.trim() }))
            .slice(0, 1000);
        } else if (parsed && typeof parsed === 'object') {
          items = Object.entries(parsed)
            .filter(([q, a]) => typeof q === 'string' && typeof a === 'string')
            .map(([q, a]) => ({ question: q.trim(), answer: a.trim() }))
            .slice(0, 1000);
        }
      } catch {}
    } else {
      return res.status(400).json({ error: 'Unsupported file type. Please upload .pdf, .txt, or .json' });
    }

    // Khali/ghalat file par purana FAQ kabhi delete na ho — pehle
    // validate, phir replace (2026-12-26 universal master prompt).
    if (!items.length) {
      return res.status(400).json({ error: 'file mein koi sawal-jawab nahi mila, purana FAQ mehfooz hai', imported: 0, rejected: 0 });
    }
    const merge = (req.query?.merge === '1') || (req.query?.merge === 'true');
    if (!merge) {
      const FAQ = require('../models/FAQ');
      await FAQ.deleteMany({ userId });
      invalidateFAQCache(userId);
    }
    const count = await upsertFAQs(userId, items);
    res.json({ ok: true, mode: merge ? 'merge' : 'replace', inserted: count, imported: items.length, rejected: 0 });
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
      return res.status(400).json({ error: 'CSV mein koi durust sawal-jawab nahi mila, purana FAQ mehfooz hai', imported: 0, rejected: parsed.rejected, duplicates: parsed.duplicates });
    }
    const merge = (req.query?.merge === '1') || (req.query?.merge === 'true');
    if (!merge) {
      const FAQ = require('../models/FAQ');
      await FAQ.deleteMany({ userId });
      invalidateFAQCache(userId);
    }
    const count = await upsertFAQs(userId, items);
    res.json({ ok: true, mode: merge ? 'merge' : 'replace', inserted: count, imported: items.length, rejected: parsed.rejected, duplicates: parsed.duplicates });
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
    const doc = await FAQ.create({ userId, question, answer });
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
