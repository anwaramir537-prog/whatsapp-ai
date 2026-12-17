const mongoose = require('mongoose');

// Agent escalation record (2026-12-17): discount/refund/payment ya number
// na milne par seller ko alert jata hai — ab woh ginna bhi mumkin hai taake
// dashboard Agent tab sachay number dikhaye. Ginna is feature ke live
// honay se shuru hota hai, purani escalations record nahi hain.
const agentEscalationSchema = new mongoose.Schema(
  {
    userId: { type: String, index: true, required: true },
    contactId: { type: String, default: '' },
    reason: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AgentEscalation', agentEscalationSchema);
