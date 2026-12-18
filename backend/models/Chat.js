const mongoose = require('mongoose');

const chatSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    contactId: { type: String, index: true, required: true },
    lastMessageAt: { type: Date, index: true },
    lastHookDate: { type: String, default: null }, // YYYY-MM-DD (PKT) of last welcome hook
    welcomeVoiceSentAt: { type: Date, default: null }, // one-time welcome voice note claim
    orderState: { type: Object, default: null }, // order booking step-by-step state
    productContext: { type: Object, default: null }, // last recognized product (per customer, DB-backed, 24h expiry)
    lastAlertAt: { type: Date, default: null },
    followUpSentAt: { type: Date, default: null },
    humanHandoverUntil: { type: Date, default: null },
    counters: {
      total: { type: Number, default: 0 },
      faq: { type: Number, default: 0 },
      ai: { type: Number, default: 0 },
      manual: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

chatSchema.index({ userId: 1, contactId: 1 }, { unique: true });

module.exports = mongoose.model('Chat', chatSchema);
