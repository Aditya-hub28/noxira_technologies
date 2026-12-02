const mongoose = require('mongoose');

// One row per daily summary attempt. windowEnd of the last SENT row is where the next summary starts.
const MailSummaryRunSchema = new mongoose.Schema({
  windowStart: { type: Date, required: true },
  windowEnd: { type: Date, required: true, index: true },
  entryCount: { type: Number, default: 0 },
  status: { type: String, enum: ['SENT', 'FAILED', 'EMPTY'], required: true },
  providerMessageId: { type: String },
  error: { type: String }
}, { timestamps: true });

module.exports = mongoose.model('MailSummaryRun', MailSummaryRunSchema);
