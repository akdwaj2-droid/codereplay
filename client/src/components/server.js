const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Faculty = require('./models/Faculty');
const ExamSession = require('./models/ExamSession');
const Submission = require('./models/Submission');

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

async function seedDatabase() {
  if ((await Faculty.countDocuments()) === 0) {
    await Faculty.create({
      facultyId: 'FAC101',
      name: 'Dr. R.K. Sharma',
      department: 'Computer Science & Engineering',
      designation: 'Professor & Lab Head',
      password: 'teach@2026'
    });
  }

  if ((await ExamSession.countDocuments()) === 0) {
    await ExamSession.create({
      subject: 'Data Structures & Algorithms',
      problemTitle: 'Lab 1: Palindrome & Prime Validator',
      problemDescription: 'Write a function solve(n) that checks if a number is both a Prime and a Palindrome.',
      pin: '4829',
      facultyName: 'Dr. R.K. Sharma',
      facultyId: 'FAC101',
      facultyDept: 'Computer Science & Engineering',
      isActive: true
    });
  }
}

app.post('/api/auth/faculty-register', async (req, res) => {
  try {
    const { facultyId, name, department, designation, password } = req.body;
    if (!facultyId || !name || !department || !password) {
      return res.status(400).json({ error: 'All fields are required.' });
    }
    const cleanId = facultyId.trim().toUpperCase();
    if (await Faculty.findOne({ facultyId: cleanId })) {
      return res.status(409).json({ error: `Faculty ID ${cleanId} is already registered.` });
    }
    const faculty = await Faculty.create({
      facultyId: cleanId,
      name: name.trim(),
      department: department.trim(),
      designation: (designation || 'Assistant Professor').trim(),
      password: password.trim()
    });
    res.status(201).json({
      authorized: true,
      faculty: { facultyId: faculty.facultyId, name: faculty.name, department: faculty.department, designation: faculty.designation }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/teacher-login', async (req, res) => {
  try {
    const { facultyId, password } = req.body;
    if (!facultyId || !password) return res.status(400).json({ error: 'Faculty ID and Password are required.' });
    const faculty = await Faculty.findOne({ facultyId: facultyId.trim().toUpperCase() });
    if (!faculty || faculty.password !== password.trim()) {
      return res.status(401).json({ error: 'Invalid Faculty ID or Secret Password!' });
    }
    res.json({
      authorized: true,
      faculty: { facultyId: faculty.facultyId, name: faculty.name, department: faculty.department, designation: faculty.designation }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/exams', async (req, res) => {
  try {
    const { subject, problemTitle, problemDescription, facultyName, facultyId, facultyDept } = req.body;
    if (!subject || !problemTitle) return res.status(400).json({ error: 'Subject and Question Title are required.' });

    let pin, exists = true;
    while (exists) {
      pin = Math.floor(1000 + Math.random() * 9000).toString();
      exists = await ExamSession.findOne({ pin });
    }

    const exam = await ExamSession.create({
      subject: subject.trim(), problemTitle: problemTitle.trim(), problemDescription: (problemDescription || '').trim(),
      pin, facultyName, facultyId, facultyDept, isActive: true
    });
    res.status(201).json(exam);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/exams/:pin/toggle', async (req, res) => {
  const exam = await ExamSession.findOne({ pin: req.params.pin });
  if (!exam) return res.status(404).json({ error: 'Exam PIN not found' });
  exam.isActive = !exam.isActive;
  await exam.save();
  res.json(exam);
});

app.post('/api/exams/join', async (req, res) => {
  try {
    const { studentName, rollNo, pin } = req.body;
    if (!studentName || !rollNo || !pin) return res.status(400).json({ error: 'Name, Roll Number, and Exam PIN are required.' });
    const exam = await ExamSession.findOne({ pin: pin.trim() });
    if (!exam) return res.status(404).json({ error: 'Invalid Exam PIN! Ask your teacher for the active PIN.' });
    if (!exam.isActive) return res.status(403).json({ error: `Exam PIN ${exam.pin} is LOCKED by ${exam.facultyName}.` });
    if (await Submission.findOne({ rollNo: rollNo.trim(), examPin: exam.pin })) {
      return res.status(403).json({ error: `Roll No ${rollNo.trim()} has already submitted for ${exam.subject}.` });
    }
    res.json({ exam, student: { name: studentName.trim(), rollNo: rollNo.trim() } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/submissions', async (req, res) => {
  try {
    const { examPin, subject, problemTitle, studentName, rollNo, finalCode, durationMs, events, deviceFingerprint } = req.body;
    if (await Submission.findOne({ rollNo, examPin })) return res.status(403).json({ error: 'Already submitted!' });

    const sameDeviceSub = await Submission.findOne({ examPin, deviceFingerprint });
    let score = 100, tabSwitchCount = 0, pasteCount = 0;
    const spikes = [];

    events.forEach((ev, idx) => {
      if (ev.type === 'TAB_SWITCH') {
        tabSwitchCount += 1; score -= 10;
        spikes.push({ t: ev.t, eventIndex: idx, reason: 'Browser Tab Switched Away', charCount: 0 });
      }
      if (ev.type === 'PASTE' && ev.delta > 25) {
        pasteCount += 1; score -= 25;
        spikes.push({ t: ev.t, eventIndex: idx, reason: `Bulk Paste Detected (+${ev.delta} chars)`, charCount: ev.delta });
      }
    });

    let isProxyDevice = false, proxyNote = '';
    if (sameDeviceSub && sameDeviceSub.rollNo !== rollNo) {
      isProxyDevice = true; score -= 30;
      proxyNote = `Same Laptop also used by ${sameDeviceSub.studentName} (${sameDeviceSub.rollNo})`;
      spikes.push({ t: durationMs, eventIndex: Math.max(0, events.length - 1), reason: 'Duplicate Device / Proxy Flag', charCount: 0 });
    }

    score = Math.max(0, score);
    const riskLevel = score >= 80 ? 'CLEAN' : score >= 50 ? 'SUSPICIOUS' : 'HIGH_RISK';
    const submission = await Submission.create({
      examPin, subject, problemTitle, studentName, rollNo, finalCode, durationMs,
      tabSwitchCount, pasteCount, integrityScore: score, riskLevel,
      deviceFingerprint, isProxyDevice, proxyNote, spikes, events
    });
    res.status(201).json(submission);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/submissions', async (req, res) => {
  const filter = req.query.pin && req.query.pin !== 'ALL' ? { examPin: req.query.pin } : {};
  const submissions = await Submission.find(filter).select('-events').sort({ submittedAt: -1 });
  const exams = await ExamSession.find().sort({ createdAt: -1 });
  const total = submissions.length;
  const avgIntegrity = total ? Math.round(submissions.reduce((a, s) => a + s.integrityScore, 0) / total) : 100;
  const highRiskCount = submissions.filter((s) => s.riskLevel !== 'CLEAN').length;
  const proxyCount = submissions.filter((s) => s.isProxyDevice).length;
  res.json({ stats: { total, avgIntegrity, highRiskCount, proxyCount }, submissions, exams });
});

app.get('/api/submissions/:id', async (req, res) => {
  const sub = await Submission.findById(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Not found' });
  res.json(sub);
});

async function startServer() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await seedDatabase();
  app.listen(5001, () => console.log('CodeReplay Secure Server running on port 5001'));
}
startServer();
app.post('/api/auth/faculty-register', async (req, res) => {
  try {
    const { facultyId, name, department, designation, password } = req.body;
    const cleanId = (facultyId || '').trim().toUpperCase();
    if (!cleanId || !name || !department || !password) return res.status(400).json({ error: 'All fields are required.' });
    if (await Faculty.findOne({ facultyId: cleanId })) return res.status(409).json({ error: `Faculty ID ${cleanId} already exists.` });
    const f = await Faculty.create({ facultyId: cleanId, name: name.trim(), department: department.trim(), designation: (designation || 'Assistant Professor').trim(), password: password.trim() });
    res.status(201).json({ authorized: true, faculty: { facultyId: f.facultyId, name: f.name, department: f.department, designation: f.designation } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/auth/teacher-login', async (req, res) => {
  try {
    const { facultyId, password } = req.body;
    const f = await Faculty.findOne({ facultyId: (facultyId || '').trim().toUpperCase() });
    if (!f || f.password !== (password || '').trim()) return res.status(401).json({ error: 'Invalid Faculty ID or Password!' });
    res.json({ authorized: true, faculty: { facultyId: f.facultyId, name: f.name, department: f.department, designation: f.designation } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/exams', async (req, res) => {
  try {
    const { subject, problemTitle, problemDescription, facultyName, facultyId, facultyDept } = req.body;
    let pin, exists = true;
    while (exists) {
      pin = Math.floor(1000 + Math.random() * 9000).toString();
      exists = await ExamSession.findOne({ pin });
    }
    const exam = await ExamSession.create({ subject: subject.trim(), problemTitle: problemTitle.trim(), problemDescription: (problemDescription || '').trim(), pin, facultyName, facultyId, facultyDept, status: 'OPEN' });
    res.status(201).json(exam);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.patch('/api/exams/:pin/toggle', async (req, res) => {
  const exam = await ExamSession.findOne({ pin: req.params.pin });
  if (!exam) return res.status(404).json({ error: 'PIN not found' });
  if (exam.status === 'ENDED') return res.status(400).json({ error: 'Exam already ended permanently.' });
  exam.status = exam.status === 'OPEN' ? 'LOCKED' : 'OPEN';
  await exam.save();
  res.json(exam);
});

app.post('/api/exams/:pin/end', async (req, res) => {
  try {
    const exam = await ExamSession.findOne({ pin: req.params.pin });
    if (!exam) return res.status(404).json({ error: 'PIN not found' });
    exam.status = 'ENDED';
    await exam.save();

    const activeList = await ActiveSession.find({ examPin: exam.pin, status: 'IN_PROGRESS' });
    let autoCount = 0;
    for (const sess of activeList) {
      if (!(await Submission.findOne({ rollNo: sess.rollNo, examPin: exam.pin }))) {
        const sameDev = await Submission.findOne({ examPin: exam.pin, deviceFingerprint: sess.deviceFingerprint });
        const events = sess.draftEvents || [];
        const durationMs = sess.draftDurationMs || (Date.now() - new Date(sess.joinedAt).getTime());
        const ev = evaluateTelemetry(events, durationMs, sess.rollNo, sameDev);
        await Submission.create({
          examPin: exam.pin, subject: exam.subject, problemTitle: exam.problemTitle,
          studentName: `${sess.studentName} [Auto-Submitted]`, rollNo: sess.rollNo,
          finalCode: sess.draftCode || '// Exam ended by faculty before code entry',
          durationMs, tabSwitchCount: ev.tabSwitchCount, pasteCount: ev.pasteCount,
          integrityScore: ev.score, riskLevel: ev.riskLevel,
          deviceFingerprint: sess.deviceFingerprint, isProxyDevice: ev.isProxyDevice,
          proxyNote: ev.proxyNote, spikes: ev.spikes, events
        });
        autoCount++;
      }
      sess.status = 'AUTO_SUBMITTED';
      await sess.save();
    }
    res.json({ ended: true, autoSubmittedCount: autoCount });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/exams/join', async (req, res) => {
  try {
    const { studentName, rollNo, pin, deviceFingerprint } = req.body;
    const cleanRoll = (rollNo || '').trim(), cleanPin = (pin || '').trim();
    const exam = await ExamSession.findOne({ pin: cleanPin });
    if (!exam) return res.status(404).json({ error: 'Invalid Exam PIN! Ask your teacher.' });
    if (exam.status === 'ENDED') return res.status(403).json({ error: `Exam PIN ${exam.pin} has ENDED permanently.` });
    if (exam.status === 'LOCKED') return res.status(403).json({ error: `Exam PIN ${exam.pin} is LOCKED for new entries.` });
    if (await Submission.findOne({ rollNo: cleanRoll, examPin: cleanPin })) return res.status(403).json({ error: `Roll No ${cleanRoll} has already submitted!` });

    const existing = await ActiveSession.findOne({ rollNo: cleanRoll, examPin: cleanPin });
    if (existing) {
      if (existing.deviceFingerprint !== deviceFingerprint) {
        return res.status(403).json({ error: `DUPLICATE LOGIN BLOCKED: Roll No ${cleanRoll} is already active on Device ${existing.deviceFingerprint}!` });
      }
    } else {
      await ActiveSession.create({ examPin: cleanPin, subject: exam.subject, rollNo: cleanRoll, studentName: studentName.trim(), deviceFingerprint: deviceFingerprint || 'UNKNOWN', status: 'IN_PROGRESS' });
    }
    res.json({ exam, student: { name: studentName.trim(), rollNo: cleanRoll } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/exams/heartbeat', async (req, res) => {
  try {
    const { examPin, rollNo, deviceFingerprint, draftCode, draftEvents, draftDurationMs } = req.body;
    const exam = await ExamSession.findOne({ pin: examPin });
    if (!exam || exam.status === 'ENDED') return res.json({ examStatus: 'ENDED' });
    const sess = await ActiveSession.findOne({ examPin, rollNo, deviceFingerprint, status: 'IN_PROGRESS' });
    if (!sess) return res.json({ examStatus: 'KICKED' });
    sess.draftCode = draftCode;
    sess.draftEvents = draftEvents;
    sess.draftDurationMs = draftDurationMs;
    await sess.save();
    res.json({ examStatus: exam.status });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/active-sessions/:id', async (req, res) => {
  await ActiveSession.findByIdAndDelete(req.params.id);
  res.json({ kicked: true });
});

app.post('/api/submissions', async (req, res) => {
  try {
    const { examPin, subject, problemTitle, studentName, rollNo, finalCode, durationMs, events, deviceFingerprint } = req.body;
    const exam = await ExamSession.findOne({ pin: examPin });
    if (exam && exam.status === 'ENDED') return res.status(403).json({ error: 'Exam has already ENDED and your draft was auto-submitted!' });
    if (await Submission.findOne({ rollNo, examPin })) return res.status(403).json({ error: 'Already submitted!' });

    const activeSess = await ActiveSession.findOne({ rollNo, examPin });
    if (!activeSess || activeSess.deviceFingerprint !== deviceFingerprint) return res.status(403).json({ error: 'Session terminated by teacher!' });

    const sameDev = await Submission.findOne({ examPin, deviceFingerprint });
    const ev = evaluateTelemetry(events, durationMs, rollNo, sameDev);
    const sub = await Submission.create({
      examPin, subject, problemTitle, studentName, rollNo, finalCode, durationMs,
      tabSwitchCount: ev.tabSwitchCount, pasteCount: ev.pasteCount, integrityScore: ev.score,
      riskLevel: ev.riskLevel, deviceFingerprint, isProxyDevice: ev.isProxyDevice, proxyNote: ev.proxyNote, spikes: ev.spikes, events
    });
    activeSess.status = 'SUBMITTED';
    await activeSess.save();
    res.status(201).json(sub);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/submissions', async (req, res) => {
  const filter = req.query.pin && req.query.pin !== 'ALL' ? { examPin: req.query.pin } : {};
  const submissions = await Submission.find(filter).select('-events').sort({ submittedAt: -1 });
  const exams = await ExamSession.find().sort({ createdAt: -1 });
  const activeSessions = await ActiveSession.find(filter).sort({ joinedAt: -1 });
  const total = submissions.length;
  const avgIntegrity = total ? Math.round(submissions.reduce((a, s) => a + s.integrityScore, 0) / total) : 100;
  const highRiskCount = submissions.filter((s) => s.riskLevel !== 'CLEAN').length;
  const proxyCount = submissions.filter((s) => s.isProxyDevice).length;
  res.json({ stats: { total, avgIntegrity, highRiskCount, proxyCount }, submissions, exams, activeSessions });
});

app.get('/api/submissions/:id', async (req, res) => {
  const sub = await Submission.findById(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Not found' });
  res.json(sub);
});

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Faculty.create({ facultyId: 'FAC101', name: 'Dr. R.K. Sharma', department: 'Computer Science & Engineering', designation: 'Professor', password: 'teach@2026' });
  app.listen(5001, () => console.log('CodeReplay Secure Server running on port 5001'));
})();
