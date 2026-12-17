const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, unique: true, required: true },
    aiEnabled: { type: Boolean, default: true },
    faqThreshold: { type: Number, default: 0.42 },
    alertNumber: { type: String, default: '' }, // seller's own WhatsApp for alerts
    followUpEnabled: { type: Boolean, default: true },
    agentEnabled: { type: Boolean, default: true }, // Order Agent ON/OFF (dashboard Agent tab)
    businessName: { type: String, default: '' }, // dukaan/business ka naam, bot salam mein istemal karta hai
  },
  { timestamps: true }
);

module.exports = mongoose.model('Settings', settingsSchema);
