const mongoose = require('mongoose');

const EventSchema = new mongoose.Schema({
  t: { type: Number, required: true },
  type: { type: String, enum: ['TYPE', 'BACKSPACE', 'PASTE', 'TAB_SWITCH'], required: true },
  delta: { type: Number, default: 0 },
  code: { type: String, default: '' }
}, { _id: false });

const SpikeAlertSchema = new mongoose.Schema({
  t: Number,
  eventIndex: Number,
  reason: String,
  charCount: Number
}, { _id: false });

const SubmissionSchema = new mongoose.Schema({
  examPin: { type: String, required: true },
  subject: { type: String, required: true },
  problemTitle: { type: String, required: true },
  studentName: { type: String, required: true },
  rollNo: { type: String, required: true },
  finalCode: { type: String, required: true },
  durationMs: { type: Number, required: true },
  tabSwitchCount: { type: Number, default: 0 },
  pasteCount: { type: Number, default: 0 },
  integrityScore: { type: Number, default: 100 },
  riskLevel: { type: String, enum: ['CLEAN', 'SUSPICIOUS', 'HIGH_RISK'], default: 'CLEAN' },
  deviceFingerprint: { type: String, default: 'UNKNOWN' },
  isProxyDevice: { type: Boolean, default: false },
  proxyNote: { type: String, default: '' },
  spikes: [SpikeAlertSchema],
  events: [EventSchema],
  submittedAt: { type: Date, default: Date.now }
});

SubmissionSchema.index({ rollNo: 1, examPin: 1 }, { unique: true });

module.exports = mongoose.model('Submission', SubmissionSchema);
