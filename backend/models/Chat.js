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
    customerName: { type: String, default: null }, // welcome mein poochha gaya naam
    addressPref: { type: String, default: null }, // 'bhai'|'sister'|'neutral' customer correction
    nameAskedAt: { type: Date, default: null }, // naam sirf ek dafa poochho
    pendingCustomerIntent: { type: String, default: null }, // first question preserved until name capture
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
