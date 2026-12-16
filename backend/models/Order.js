const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    contactId: { type: String, index: true, required: true },
    customerName: { type: String, default: '' },
    product: { type: String, default: '' },
    address: { type: String, default: '' },
    // Order Agent v1 (2026-12-16) — all optional, old orders unaffected.
    orderNumber: { type: String, default: '', index: true },
    quantity: { type: Number, default: 1 },
    phone: { type: String, default: '' },
    unitPrice: { type: Number, default: null },
    total: { type: Number, default: null },
    status: { type: String, enum: ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'], default: 'new', index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);
