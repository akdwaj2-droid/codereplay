const mongoose = require('mongoose');

const StudentSchema = new mongoose.Schema({
  rollNo: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  pin: { type: String, required: true },
  batch: { type: String, default: 'CSE-6th Sem' }
});

module.exports = mongoose.model('Student', StudentSchema);
