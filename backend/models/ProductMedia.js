const mongoose = require('mongoose');

const productMediaSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    name: { type: String, required: true },
    keywords: { type: [String], default: [] },
    kind: { type: String, enum: ['image', 'video'], required: true },
    mimetype: { type: String, required: true },
    size: { type: Number, default: 0 },
    caption: { type: String, default: '' },
    data: { type: Buffer, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ProductMedia', productMediaSchema);
