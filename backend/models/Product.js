const mongoose = require('mongoose');

const productSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    name: { type: String, required: true },
    normalizedName: { type: String, default: '' },
    price: { type: Number, default: 0 },
    stock: { type: Number, default: 0 },
    category: { type: String, default: '' },
    keywords: { type: String, default: '' },
    description: { type: String, default: '' },
    imageUrl: { type: String, default: '' },
  },
  { timestamps: true }
);

// Atomic duplicate guard: one product per seller per normalized name.
// Partial index so legacy docs without normalizedName never break index creation;
// every new/manual/imported product sets normalizedName, so concurrent imports
// of the same product collide on this index instead of both inserting.
productSchema.index(
  { userId: 1, normalizedName: 1 },
  { unique: true, partialFilterExpression: { normalizedName: { $type: 'string', $gt: '' } } }
);
productSchema.pre('validate', function (next) {
  if (this.name) this.normalizedName = String(this.name).trim().toLowerCase().replace(/\s+/g, ' ');
  next();
});

module.exports = mongoose.model('Product', productSchema);
