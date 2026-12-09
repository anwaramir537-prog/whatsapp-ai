const BusinessLink = require('../models/BusinessLink');

function ownUserId(req, res) {
  const userId = String(req.params.userId);
  if (req.user?.id !== userId) {
    res.status(403).json({ error: 'forbidden' });
    return null;
  }
  return userId;
}

// Accept "example.com" as well as full URLs; reject anything that does
// not parse as an http(s) address.
function normalizeUrl(raw) {
  let u = String(raw || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const parsed = new URL(u);
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

exports.createLink = async (req, res) => {
  const userId = ownUserId(req, res);
  if (!userId) return;
  try {
    const label = String(req.body?.label || '').trim();
    if (!label) return res.status(400).json({ error: 'link name required' });
    const url = normalizeUrl(req.body?.url);
    if (!url) return res.status(400).json({ error: 'a valid link (URL) is required' });
    const keywords = String(req.body?.keywords || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const doc = await BusinessLink.create({ userId, label, url, keywords });
    res.json({ ok: true, id: doc._id, label: doc.label, url: doc.url });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'save failed' });
  }
};

exports.listLinks = async (req, res) => {
  const userId = ownUserId(req, res);
  if (!userId) return;
  try {
    const items = await BusinessLink.find({ userId }).sort({ createdAt: -1 }).lean();
    res.json({ ok: true, items });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'list failed' });
  }
};

exports.deleteLink = async (req, res) => {
  const userId = ownUserId(req, res);
  if (!userId) return;
  try {
    await BusinessLink.deleteOne({ _id: req.params.id, userId });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e?.message || 'delete failed' });
  }
};
