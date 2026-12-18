const { connectDB } = require('../db');
const Product = require('../models/Product');

function guard(req, res) {
  const userId = String(req.params.userId);
  if (req.user?.id !== userId) { res.status(403).json({ error: 'forbidden' }); return null; }
  return userId;
}

exports.listProducts = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    const products = await Product.find({ userId }).sort({ createdAt: -1 }).limit(500).lean();
    res.json({ products });
  } catch (e) { res.status(500).json({ error: e?.message || 'list products failed' }); }
};

exports.createProduct = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    const { name, price, stock, category, keywords } = req.body || {};
    if (!name) return res.status(400).json({ error: 'name required' });
    const product = await Product.create({
      userId, name: String(name), normalizedName: String(name).trim().toLowerCase().replace(/\s+/g, ' '), price: Number(price) || 0,
      stock: Number(stock) || 0, category: String(category || ''), keywords: String(keywords || ''),
    });
    res.json({ product });
  } catch (e) { if (e?.code === 11000) return res.status(409).json({ error: 'ye product pehle se maujood hai' }); res.status(500).json({ error: e?.message || 'create product failed' }); }
};

exports.updateProduct = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    const { name, price, stock, category, keywords } = req.body || {};
    const set = {};
    if (name !== undefined) { set.name = String(name); set.normalizedName = String(name).trim().toLowerCase().replace(/\s+/g, ' '); }
    if (price !== undefined) set.price = Number(price) || 0;
    if (stock !== undefined) set.stock = Number(stock) || 0;
    if (category !== undefined) set.category = String(category);
    if (keywords !== undefined) set.keywords = String(keywords);
    const product = await Product.findOneAndUpdate({ _id: req.params.id, userId }, { $set: set }, { new: true }).lean();
    if (!product) return res.status(404).json({ error: 'product not found' });
    res.json({ product });
  } catch (e) { if (e?.code === 11000) return res.status(409).json({ error: 'ye product pehle se maujood hai' }); res.status(500).json({ error: e?.message || 'update product failed' }); }
};

exports.deleteProduct = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    await Product.deleteOne({ _id: req.params.id, userId });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e?.message || 'delete product failed' }); }
};

// ---- Bulk import (CSV/XLSX) — preview + confirm, duplicates skipped, never overwritten ----
const multer = require('multer');
const { MAX_FILE_BYTES, normalizeName, parseProductFile, validateProductRows } = require('../services/productImport');

const importUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } });
exports.productImportUpload = (req, res, next) => {
  importUpload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'file bohat bari hai, zyada se zyada 2 MB allowed hai' : 'file upload failed' });
    next();
  });
};

async function validatedImport(req, res) {
  const userId = guard(req, res); if (!userId) return null;
  if (!req.file) { res.status(400).json({ error: 'file required (.csv ya .xlsx)' }); return null; }
  let rows;
  try {
    rows = parseProductFile(req.file.buffer, req.file.originalname);
  } catch (e) {
    res.status(400).json({ error: e?.message || 'file parhi nahi ja saki' });
    return null;
  }
  const existing = await Product.find({ userId }).select('name').lean();
  const existingNames = new Set(existing.map((p) => normalizeName(p.name)));
  return { userId, result: validateProductRows(rows, existingNames) };
}

exports.previewProductImport = async (req, res) => {
  try {
    await connectDB();
    const v = await validatedImport(req, res); if (!v) return;
    const { result } = v;
    res.json({
      ok: true, total: result.total,
      preview: result.valid.slice(0, 100),
      validCount: result.valid.length,
      errors: result.errors, duplicates: result.duplicates,
    });
  } catch (e) { res.status(500).json({ error: e?.message || 'import preview failed' }); }
};

exports.importProducts = async (req, res) => {
  try {
    await connectDB();
    const v = await validatedImport(req, res); if (!v) return;
    const { userId, result } = v;
    // Same Products collection the bot/order system reads — imported items are live immediately.
    const docs = result.valid.map((p) => ({
      userId, name: p.name, normalizedName: normalizeName(p.name), price: p.price, stock: p.stock,
      category: p.category, keywords: p.keywords, description: p.description, imageUrl: p.imageUrl,
    }));
    // Atomic insert: upsert with $setOnInsert on the unique (userId, normalizedName)
    // index. Two concurrent imports of the same product cannot both insert —
    // the loser matches the winner's doc and inserts nothing (counted skipped).
    let inserted = 0;
    if (docs.length) {
      const ops = docs.map((d) => ({
        updateOne: {
          filter: { userId: d.userId, normalizedName: d.normalizedName },
          update: { $setOnInsert: d },
          upsert: true,
        },
      }));
      try {
        const r = await Product.bulkWrite(ops, { ordered: false });
        inserted = r.upsertedCount || 0;
      } catch (e) {
        // Duplicate-key races surface here with ordered:false; count what landed.
        inserted = e?.result?.upsertedCount || e?.result?.nUpserted || 0;
        if (!e?.result && e?.code !== 11000) throw e;
      }
    }
    const raceSkipped = docs.length - inserted;
    res.json({
      ok: true, total: result.total, inserted,
      skipped: result.duplicates.length + raceSkipped, failed: result.errors.length,
      errors: result.errors, duplicates: result.duplicates,
    });
  } catch (e) { res.status(500).json({ error: e?.message || 'product import failed' }); }
};
