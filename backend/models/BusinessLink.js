const mongoose = require('mongoose');

// A seller's saved business link (website, Facebook page, Daraz store,
// shop location...). When a customer asks for a link on WhatsApp, the bot
// matches the request against label + keywords and sends the URL.
const businessLinkSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    label: { type: String, required: true },
    url: { type: String, required: true },
    keywords: { type: [String], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model('BusinessLink', businessLinkSchema);
