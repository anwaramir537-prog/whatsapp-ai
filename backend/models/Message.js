const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    contactId: { type: String, index: true, required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    text: { type: String, required: true },
    // 'fallback'/'order'/'care' split out of the old catch-all 'manual'
    // (analytics, 2026-12-17); 'welcome-voice' was already being saved
    // but missing from this enum, so those creates failed validation.
    source: { type: String, enum: ['faq', 'ai', 'fallback', 'manual', 'order', 'care', 'media', 'link', 'hook', 'welcome-voice', null], default: null },
    // FAQ match detail, recorded on new smart replies only (older rows
    // have null/'' — analytics labels that history honestly).
    score: { type: Number, default: null },
    faqId: { type: String, default: null },
    faqQuestion: { type: String, default: '' },
    // WhatsApp message id (inbound claim): ek message ka jawab sirf ek
    // handler de sakta hai, chahe do socket/instance chal rahe hon.
    waMessageId: { type: String, default: null },
    // Global inbound claim: connectedNumber + waMessageId. Ek hi
    // WhatsApp number do account/instance par connected ho tab bhi
    // sirf ek handler jawab dega (2026-12-27 retest: PR #70 ke baad
    // bhi do jawab — claim userId par tha, doosra account nahi ruka).
    claimKey: { type: String, default: null },
  },
  { timestamps: true }
);

messageSchema.index({ userId: 1, contactId: 1, createdAt: -1 });
messageSchema.index({ userId: 1, createdAt: -1 });
messageSchema.index(
  { userId: 1, contactId: 1, waMessageId: 1 },
  { unique: true, partialFilterExpression: { waMessageId: { $type: 'string' } } }
);
messageSchema.index(
  { claimKey: 1 },
  { unique: true, partialFilterExpression: { claimKey: { $type: 'string' } } }
);

module.exports = mongoose.model('Message', messageSchema);
