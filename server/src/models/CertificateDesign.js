const mongoose = require('mongoose');

/**
 * A certificate template entry shown in Certificate Studio's list.
 * kind 'approved' = the approved NOXIRA design shipped in the repo (no background upload needed).
 * kind 'custom'   = an uploaded background image with its own field layout.
 * The live issuance settings stay on the Template document; activating an entry copies it there.
 */
const CertificateDesignSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    version: { type: Number, required: true, default: 1 },
    kind: { type: String, enum: ['approved', 'custom'], required: true, index: true },
    backgroundAssetPath: { type: String, default: null },
    layout: { type: mongoose.Schema.Types.Mixed, default: null },
    isActive: { type: Boolean, default: false, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },
    activatedAt: { type: Date },
    activatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('CertificateDesign', CertificateDesignSchema);
