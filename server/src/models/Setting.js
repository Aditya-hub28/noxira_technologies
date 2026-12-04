const mongoose = require('mongoose');

const SettingSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    unique: true,
    default: 'site',
    trim: true
  },
  googleForm1Url: {
    type: String,
    default: '',
    trim: true
  },
  whatsappNumber: {
    type: String,
    default: '',
    trim: true
  },
  whatsappGroupUrl: {
    type: String,
    default: '',
    trim: true
  },
  contactNumbers: {
    type: [String],
    default: []
  },
  // Start date printed on every new offer letter (Offer Studio picker). Unset = nearest upcoming 1st/10th/20th.
  offerStartDate: {
    type: Date
  },
  form1ColumnMapping: [
    {
      header: { type: String, required: true },
      target: { type: String, required: true },
      _id: false
    }
  ],
  form1DomainMapping: [
    {
      value: { type: String, required: true },
      programCode: { type: String, required: true, uppercase: true },
      _id: false
    }
  ]
}, {
  timestamps: true
});

module.exports = mongoose.model('Setting', SettingSchema);
