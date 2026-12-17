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
    status: { type: String, enum: ['new', 'confirmed', 'shipped', 'delivered', 'cancelled', 'pending_contact'], default: 'new', index: true },
    // Payment Screenshot Check (2026-12-17) — optional, purane orders
    // unaffected (field na ho to 'unpaid' samjha jata hai). 'paid' sirf
    // seller dashboard se proof confirm karne par hota hai, bot khud
    // kabhi paid nahi karta.
    paymentStatus: { type: String, enum: ['unpaid', 'pending_verification', 'paid'], default: 'unpaid', index: true },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);
