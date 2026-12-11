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
      userId, name: String(name), price: Number(price) || 0,
      stock: Number(stock) || 0, category: String(category || ''), keywords: String(keywords || ''),
    });
    res.json({ product });
  } catch (e) { res.status(500).json({ error: e?.message || 'create product failed' }); }
};

exports.updateProduct = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    const { name, price, stock, category, keywords } = req.body || {};
    const set = {};
    if (name !== undefined) set.name = String(name);
    if (price !== undefined) set.price = Number(price) || 0;
    if (stock !== undefined) set.stock = Number(stock) || 0;
    if (category !== undefined) set.category = String(category);
    if (keywords !== undefined) set.keywords = String(keywords);
    const product = await Product.findOneAndUpdate({ _id: req.params.id, userId }, { $set: set }, { new: true }).lean();
    if (!product) return res.status(404).json({ error: 'product not found' });
    res.json({ product });
  } catch (e) { res.status(500).json({ error: e?.message || 'update product failed' }); }
};

exports.deleteProduct = async (req, res) => {
  try {
    await connectDB();
    const userId = guard(req, res); if (!userId) return;
    await Product.deleteOne({ _id: req.params.id, userId });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e?.message || 'delete product failed' }); }
};
