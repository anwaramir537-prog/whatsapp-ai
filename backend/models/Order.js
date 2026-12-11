const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    contactId: { type: String, index: true, required: true },
    customerName: { type: String, default: '' },
    product: { type: String, default: '' },
    address: { type: String, default: '' },
    status: { type: String, enum: ['new', 'confirmed', 'shipped', 'delivered', 'cancelled'], default: 'new', index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Order', orderSchema);
