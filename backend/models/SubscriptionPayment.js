const mongoose = require('mongoose');

// Subscription payment ledger (Nasir, 2026-12-18): seller Rs.999
// JazzCash/SadaPay se bhej kar screenshot dashboard se upload karta hai.
// Record account/email se linked hota hai; admin (Nasir) Confirm kare to
// 30 din activate + yehi record ledger ban jata hai. Bot/system khud
// kabhi payment confirm nahi karta.
const subscriptionPaymentSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    email: { type: String, index: true, required: true },
    name: { type: String, default: '' },
    amountExpected: { type: Number, default: 999 },
    amountClaimed: { type: Number, default: null },
    method: { type: String, enum: ['jazzcash', 'sadapay', 'other'], default: 'other' },
    transactionId: { type: String, default: '' },
    image: { type: Buffer, required: true },
    imageMimetype: { type: String, default: 'image/jpeg' },
    imageSize: { type: Number, default: 0 },
    imageHash: { type: String, default: null, index: true },
    status: { type: String, enum: ['pending', 'confirmed', 'rejected'], default: 'pending', index: true },
    warning: { type: String, default: '' },
    decidedAt: { type: Date, default: null },
    decidedBy: { type: String, default: '' },
    activatedUntil: { type: Date, default: null },
    note: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SubscriptionPayment', subscriptionPaymentSchema);
