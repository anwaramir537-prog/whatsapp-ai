const mongoose = require('mongoose');

const faqSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    question: { type: String, required: true },
    answer: { type: String, required: true },
    // Dataset source: 'manual' seller ke haath ki entries (PDF replace
    // mein mehfooz), 'pdf' active PDF batch ki entries.
    source: { type: String, default: 'manual', index: true },
    datasetId: { type: String, default: null },
    fileHash: { type: String, default: null },
  },
  { timestamps: true }
);

faqSchema.index({ userId: 1, question: 1 });

module.exports = mongoose.model('FAQ', faqSchema);
