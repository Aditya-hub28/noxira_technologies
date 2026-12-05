const mongoose = require('mongoose');

/**
 * Batch - manually created cohort. No automatic creation: the admin creates a
 * batch here (any start date; end is the same day next month), and students
 * enter a batch only when the admin imports them into it (Form 1 / Form 2 /
 * CSV). Existing applications/participants with batchId values that predate
 * this model are untouched and still aggregate normally.
 */
const BatchSchema = new mongoose.Schema(
  {
    batchId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      uppercase: true
    },
    startDate: {
      type: Date,
      required: true
    },
    endDate: {
      type: Date,
      required: true
    },
    isActive: {
      type: Boolean,
      default: true
    },
    note: {
      type: String,
      trim: true,
      default: ''
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin'
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Batch', BatchSchema);
