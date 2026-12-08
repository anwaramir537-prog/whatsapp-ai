const multer = require('multer');
const ProductMedia = require('../models/ProductMedia');

// Media is stored in MongoDB (Render's disk is wiped on restart). A MongoDB
// document is capped at 16 MB, so keep uploads below that with headroom.
const MAX_BYTES = 12 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
  fileFilter: (_req, file, cb) => {
    if (/^image\//.test(file.mimetype) || /^video\//.test(file.mimetype)) return cb(null, true);
    cb(new Error('Only image or video files are allowed'));
  },
}).single('file');

function mediaUploadMiddleware(req, res, next) {
  upload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'upload failed' });
    next();
  });
}

function ownUserId(req, res) {
  const userId = String(req.params.userId);
  if (req.user?.id !== userId) {
    res.status(403).json({ error: 'forbidden' });
    return null;
  }
  return userId;
}

exports.mediaUploadMiddleware = mediaUploadMiddleware;

exports.uploadMedia = async (req, res) => {
  const userId = ownUserId(req, res);
  if (!userId) return;
  try {
    if (!req.file) return res.status(400).json({ error: 'file required' });
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'product name required' });
    const keywords = String(req.body?.keywords || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const caption = String(req.body?.caption || '').trim();
    const kind = req.file.mimetype.startsWith('video/') ? 'video' : 'image';
    const doc = await ProductMedia.create({
      userId,
      name,
      keywords,
      kind,
      mimetype: req.file.mimetype,
      size: req.file.size,
      caption,
      data: req.file.buffer,
    });
    res.json({ ok: true, id: doc._id, name: doc.name, kind: doc.kind, size: doc.size });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'upload failed' });
  }
};

exports.listMedia = async (req, res) => {
  const userId = ownUserId(req, res);
  if (!userId) return;
  try {
    const items = await ProductMedia.find({ userId }).select('-data').sort({ createdAt: -1 }).lean();
    res.json({ ok: true, items });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'list failed' });
  }
};

exports.deleteMedia = async (req, res) => {
  const userId = ownUserId(req, res);
  if (!userId) return;
  try {
    await ProductMedia.deleteOne({ _id: req.params.id, userId });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'delete failed' });
  }
};
