const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    name: { type: String, required: true },
    price: { type: Number, default: 0 },
    stock: { type: Number, default: 0 },
    category: { type: String, default: '' },
    keywords: { type: String, default: '' },
    description: { type: String, default: '' },
    imageUrl: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Product', productSchema);
