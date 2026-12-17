const mongoose = require('mongoose');

// Payment Screenshot Check (Nasir, 2026-12-17): customer payment ka
// screenshot (JazzCash/SadaPay waghera) bhejta hai to bot sirf note karke
// seller ko alert karta hai. Payment bot KABHI khud confirm nahi karta —
// status 'confirmed'/'rejected' sirf seller dashboard se karta hai.
const paymentProofSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    contactId: { type: String, index: true, required: true },
    // Linked order, jab context se pata chale (warna khaali/null).
    orderNumber: { type: String, default: '', index: true },
    orderId: { type: String, default: null },
    caption: { type: String, default: '' },
    // AI vision (Gemini) se parha gaya amount/naam. Parha na jaye to null —
    // kabhi andaza nahi lagaya jata.
    amountDetected: { type: Number, default: null },
    senderNameDetected: { type: String, default: null },
    // 'vision' = screenshot se parha, 'caption' = customer ne caption mein
    // likha (vision fail hua), null = amount mila hi nahi.
    amountSource: { type: String, enum: ['vision', 'caption', null], default: null },
    status: { type: String, enum: ['pending', 'confirmed', 'rejected'], default: 'pending', index: true },
    imageHash: { type: String, default: null, index: true }, // duplicate screenshot pehchanne ke liye
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PaymentProof', paymentProofSchema);
