// Seller/business identity for replies: bot ko pehle se pata ho woh kis
// dukaan ki taraf se bol raha hai (Settings.businessName + User.name).
// Cached 60s per user like the FAQ cache; fail-safe to empty identity so a
// DB hiccup never blocks a reply.

const User = require('../models/User');
const Settings = require('../models/Settings');

const _cache = new Map(); // userId -> { identity, loadedAt }
const TTL_MS = 60_000;

function clean(value) {
  return String(value || '').trim().slice(0, 80);
}

async function getSellerIdentity(userId) {
  const id = String(userId || '');
  if (!id) return { sellerName: '', businessName: '' };
  const cached = _cache.get(id);
  if (cached && Date.now() - cached.loadedAt < TTL_MS) return cached.identity;
  let identity = { sellerName: '', businessName: '' };
  try {
    const [user, settings] = await Promise.all([
      User.findById(id).select('name').lean().catch(() => null),
      Settings.findOne({ userId: id }).select('businessName').lean().catch(() => null),
    ]);
    identity = {
      sellerName: clean(user?.name),
      businessName: clean(settings?.businessName),
    };
  } catch {
    identity = { sellerName: '', businessName: '' };
  }
  _cache.set(id, { identity, loadedAt: Date.now() });
  return identity;
}

function clearSellerIdentityCache(userId) {
  if (userId) _cache.delete(String(userId));
  else _cache.clear();
}

module.exports = { getSellerIdentity, clearSellerIdentityCache };
