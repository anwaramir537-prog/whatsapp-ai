const mongoose = require('mongoose');

// Udhaar Wasooli: seller ka udhaar register. Bot due date par polite
// WhatsApp reminder bhejta hai, phir har 3 din baad (max 5 reminders).
const udhaarSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    customerName: { type: String, required: true },
    phone: { type: String, required: true }, // digits, e.g. 923001234567
    amount: { type: Number, required: true },
    note: { type: String, default: '' },
    dueDate: { type: Date, required: true },
    status: { type: String, enum: ['pending', 'paid'], default: 'pending', index: true },
    remindersSent: { type: Number, default: 0 },
    lastReminderAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Udhaar', udhaarSchema);
