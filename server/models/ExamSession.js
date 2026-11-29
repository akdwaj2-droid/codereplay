const mongoose = require('mongoose');

const ExamSessionSchema = new mongoose.Schema({
  subject: { type: String, required: true },
  problemTitle: { type: String, required: true },
  problemDescription: { type: String, default: '' },
  pin: { type: String, required: true, unique: true },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('ExamSession', ExamSessionSchema);
