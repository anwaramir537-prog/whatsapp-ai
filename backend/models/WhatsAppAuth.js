const mongoose = require('mongoose');

// Baileys (WhatsApp) auth state — one document per credential / signal-key
// entry. Stored in MongoDB so a linked WhatsApp session survives server
// restarts and redeploys (the host filesystem is ephemeral and wiped them,
// which kept logging sellers out).
const WhatsAppAuthSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    keyId: { type: String, required: true },
    value: { type: String, required: true },
  },
  { timestamps: true }
);
WhatsAppAuthSchema.index({ userId: 1, keyId: 1 }, { unique: true });

module.exports = mongoose.models.WhatsAppAuth || mongoose.model('WhatsAppAuth', WhatsAppAuthSchema);
