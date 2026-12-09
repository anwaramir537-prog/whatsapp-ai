// MongoDB-backed auth state for Baileys (WhatsApp).
//
// Replaces useMultiFileAuthState: instead of files on the host's ephemeral
// filesystem (wiped on every restart/redeploy, which kept logging sellers
// out), the credentials and signal keys live in MongoDB, so a linked
// session survives restarts. Serialization mirrors the file-based adapter
// exactly (JSON with BufferJSON) — only the storage medium changes.
const { BufferJSON, initAuthCreds } = require('@whiskeysockets/baileys');
const WhatsAppAuth = require('../models/WhatsAppAuth');

// Fallback codec with the same wire format, in case a Baileys build does
// not export BufferJSON.
const FallbackBufferJSON = {
  replacer: (k, value) => {
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
      return { type: 'Buffer', data: Buffer.from(value).toString('base64') };
    }
    return value;
  },
  reviver: (_, value) => {
    if (typeof value === 'object' && !!value && (value.buffer === true || value.type === 'Buffer')) {
      const val = value.data || value.value;
      return typeof val === 'string' ? Buffer.from(val, 'base64') : Buffer.from(val || []);
    }
    return value;
  },
};
const BJ = BufferJSON || FallbackBufferJSON;

function serialize(value) { return JSON.stringify(value, BJ.replacer); }
function deserialize(text) { return JSON.parse(text, BJ.reviver); }

async function readKey(userId, keyId) {
  const doc = await WhatsAppAuth.findOne({ userId, keyId }).lean();
  return doc ? deserialize(doc.value) : null;
}

async function writeKey(userId, keyId, value) {
  await WhatsAppAuth.findOneAndUpdate(
    { userId, keyId },
    { $set: { value: serialize(value) } },
    { upsert: true }
  );
}

async function deleteKey(userId, keyId) {
  await WhatsAppAuth.deleteOne({ userId, keyId });
}

async function clearMongoAuth(userId) {
  await WhatsAppAuth.deleteMany({ userId: String(userId) });
}

// User ids that have stored credentials — used on server boot to bring
// every previously linked WhatsApp session back by itself.
async function listStoredUserIds() {
  return WhatsAppAuth.distinct('userId', { keyId: 'creds' });
}

async function useMongoAuthState(userId) {
  const id = String(userId);
  let creds = await readKey(id, 'creds');
  if (!creds) {
    creds = initAuthCreds();
    await writeKey(id, 'creds', creds);
  }
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const out = {};
          await Promise.all((ids || []).map(async (kid) => {
            const v = await readKey(id, `${type}:${kid}`);
            if (v) out[kid] = v;
          }));
          return out;
        },
        set: async (data) => {
          const ops = [];
          for (const type of Object.keys(data || {})) {
            for (const kid of Object.keys(data[type] || {})) {
              const v = data[type][kid];
              ops.push(v ? writeKey(id, `${type}:${kid}`, v) : deleteKey(id, `${type}:${kid}`));
            }
          }
          await Promise.all(ops);
        },
      },
    },
    saveCreds: async () => { await writeKey(id, 'creds', creds); },
  };
}

module.exports = { useMongoAuthState, clearMongoAuth, listStoredUserIds };
