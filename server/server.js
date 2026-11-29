const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  let ip = fwd ? fwd.split(',')[0].trim() : (req.socket?.remoteAddress || req.ip || '127.0.0.1');
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  return ip;
}

function getSubnetPrefix(ip) {
  if (!ip || ip === '127.0.0.1') return '127.0.0.1';
  const parts = ip.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.`;
  return ip;
}

function isIpAllowed(clientIp, allowedSubnet) {
  if (!allowedSubnet || allowedSubnet === 'ANY') return true;
  if (allowedSubnet === '127.0.0.1') return clientIp === '127.0.0.1';
  return clientIp.startsWith(allowedSubnet);
}

function runProcess(cmd, args, stdinData = '', timeoutMs = 5000) {
  return new Promise((resolve) => {
    const start = Date.now();
    let stdout = '', stderr = '', killed = false, child;
    try {
      child = spawn(cmd, args);
    } catch (e) {
      return resolve({ ok: false, output: e.message, timeMs: 0 });
    }
    const timer = setTimeout(() => {
      killed = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (d) => { if (stdout.length < 50000) stdout += d.toString(); });
    child.stderr.on('data', (d) => { if (stderr.length < 50000) stderr += d.toString(); });
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, output: `Compiler/Runtime not found (${cmd}): ${err.message}`, timeMs: Date.now() - start });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const timeMs = Date.now() - start;
      if (killed) return resolve({ ok: false, output: 'Time Limit Exceeded (5.0s) — Check for infinite loops!', timeMs });
      if (code !== 0) return resolve({ ok: false, output: (stderr || stdout || `Exited with code ${code}`).trim(), timeMs });
      resolve({ ok: true, output: stdout || '(Program executed successfully with no output)', timeMs });
    });
    if (stdinData) child.stdin.write(stdinData);
    child.stdin.end();
  });
}

const Faculty = mongoose.model('Faculty', new mongoose.Schema({
  facultyId: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  department: { type: String, required: true },
  designation: { type: String, default: 'Assistant Professor' },
  password: { type: String, required: true }
}));

const ExamSession = mongoose.model('ExamSession', new mongoose.Schema({
  subject: { type: String, required: true },
  problemTitle: { type: String, required: true },
  problemDescription: { type: String, default: '' },
  pin: { type: String, required: true, unique: true },
  facultyName: String,
  facultyId: String,
  facultyDept: String,
  allowedSubnet: { type: String, default: '127.0.0.1' },
  status: { type: String, enum: ['OPEN', 'LOCKED', 'ENDED'], default: 'OPEN' },
  createdAt: { type: Date, default: Date.now }
}));

const ActiveSession = mongoose.model('ActiveSession', new mongoose.Schema({
  examPin: { type: String, required: true },
  subject: String,
  rollNo: { type: String, required: true },
  studentName: { type: String, required: true },
  deviceFingerprint: { type: String, required: true },
  tabToken: { type: String, required: true },
  clientIp: { type: String, default: '127.0.0.1' },
  status: { type: String, default: 'IN_PROGRESS' },
  draftCode: { type: String, default: '' },
  draftEvents: { type: Array, default: [] },
  draftDurationMs: { type: Number, default: 0 },
  joinedAt: { type: Date, default: Date.now }
}));

const BlockedAttempt = mongoose.model('BlockedAttempt', new mongoose.Schema({
  examPin: String, rollNo: String, studentName: String, attackerIp: String, allowedSubnet: String,
  attemptedAt: { type: Date, default: Date.now }
}));

const Submission = mongoose.model('Submission', new mongoose.Schema({
  examPin: String, subject: String, problemTitle: String, studentName: String, rollNo: String,
  finalCode: String, durationMs: Number, tabSwitchCount: { type: Number, default: 0 },
  pasteCount: { type: Number, default: 0 }, integrityScore: { type: Number, default: 100 },
  riskLevel: { type: String, default: 'CLEAN' }, deviceFingerprint: String,
  isProxyDevice: { type: Boolean, default: false }, proxyNote: { type: String, default: '' },
  spikes: Array, events: Array, submittedAt: { type: Date, default: Date.now }
}));

function evaluateTelemetry(events = [], durationMs = 0, rollNo, sameDeviceSub) {
  let score = 100, tabSwitchCount = 0, pasteCount = 0;
  const spikes = [];
  events.forEach((ev, idx) => {
    if (ev.type === 'TAB_SWITCH') { tabSwitchCount++; score -= 10; spikes.push({ t: ev.t, eventIndex: idx, reason: 'Tab Switched Away' }); }
    if (ev.type === 'PASTE' && ev.delta > 25) { pasteCount++; score -= 25; spikes.push({ t: ev.t, eventIndex: idx, reason: `Bulk Paste (+${ev.delta} chars)` }); }
  });
  let isProxyDevice = false, proxyNote = '';
  if (sameDeviceSub && sameDeviceSub.rollNo !== rollNo) {
    isProxyDevice = true; score -= 30;
    proxyNote = `Same Laptop also used by ${sameDeviceSub.studentName} (${sameDeviceSub.rollNo})`;
    spikes.push({ t: durationMs, eventIndex: Math.max(0, events.length - 1), reason: 'Proxy / Shared Device' });
  }
  score = Math.max(0, score);
  const riskLevel = score >= 80 ? 'CLEAN' : score >= 50 ? 'SUSPICIOUS' : 'HIGH_RISK';
  return { score, tabSwitchCount, pasteCount, spikes, isProxyDevice, proxyNote, riskLevel };
}
app.post('/api/run', async (req, res) => {
  const { language = 'javascript', code = '', stdin = '' } = req.body;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codereplay-'));
  try {
    if (language === 'javascript') {
      const file = path.join(tmpDir, 'main.js');
      fs.writeFileSync(file, code);
      return res.json(await runProcess('node', [file], stdin));
    }
    if (language === 'python') {
      const file = path.join(tmpDir, 'main.py');
      fs.writeFileSync(file, code);
      return res.json(await runProcess('python3', [file], stdin));
    }
    if (language === 'cpp') {
      const src = path.join(tmpDir, 'main.cpp'), bin = path.join(tmpDir, 'main');
      fs.writeFileSync(src, code);
      const comp = await runProcess('g++', [src, '-o', bin], '', 8000);
      if (!comp.ok) return res.json({ ok: false, output: `Compilation Error:\n${comp.output}`, timeMs: comp.timeMs });
      return res.json(await runProcess(bin, [], stdin));
    }
    if (language === 'c') {
      const src = path.join(tmpDir, 'main.c'), bin = path.join(tmpDir, 'main');
      fs.writeFileSync(src, code);
      const comp = await runProcess('gcc', [src, '-o', bin], '', 8000);
      if (!comp.ok) return res.json({ ok: false, output: `Compilation Error:\n${comp.output}`, timeMs: comp.timeMs });
      return res.json(await runProcess(bin, [], stdin));
    }
    return res.status(400).json({ ok: false, output: 'Unsupported language selected.' });
  } catch (err) {
    return res.status(500).json({ ok: false, output: err.message, timeMs: 0 });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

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
    const { subject, problemTitle, problemDescription, facultyName, facultyId, facultyDept, customSubnet } = req.body;
    const detectedSubnet = getSubnetPrefix(getClientIp(req));
    const allowedSubnet = (customSubnet || '').trim() || detectedSubnet;
    let pin, exists = true;
    while (exists) {
      pin = Math.floor(1000 + Math.random() * 9000).toString();
      exists = await ExamSession.findOne({ pin });
    }
    const exam = await ExamSession.create({
      subject: subject.trim(), problemTitle: problemTitle.trim(), problemDescription: (problemDescription || '').trim(),
      pin, facultyName, facultyId, facultyDept, allowedSubnet, status: 'OPEN'
    });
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
    const { studentName, rollNo, pin, deviceFingerprint, tabToken, simulatedIp } = req.body;
    const cleanRoll = (rollNo || '').trim(), cleanPin = (pin || '').trim();
    const clientIp = (simulatedIp || '').trim() || getClientIp(req);

    const exam = await ExamSession.findOne({ pin: cleanPin });
    if (!exam) return res.status(404).json({ error: 'Invalid Exam PIN! Ask your teacher.' });
    if (exam.status === 'ENDED') return res.status(403).json({ error: `Exam PIN ${exam.pin} has ENDED permanently.` });
    if (exam.status === 'LOCKED') return res.status(403).json({ error: `Exam PIN ${exam.pin} is LOCKED for new entries.` });

    if (!isIpAllowed(clientIp, exam.allowedSubnet)) {
      await BlockedAttempt.create({
        examPin: cleanPin, rollNo: cleanRoll, studentName: (studentName || 'Unknown').trim(),
        attackerIp: clientIp, allowedSubnet: exam.allowedSubnet
      });
      return res.status(403).json({
        error: `LAB GEOFENCE BLOCKED: Your IP (${clientIp}) is outside the authorized College Lab Network (${exam.allowedSubnet}*)!`
      });
    }

    if (await Submission.findOne({ rollNo: cleanRoll, examPin: cleanPin })) {
      return res.status(403).json({ error: `Roll No ${cleanRoll} has already submitted!` });
    }

    const existing = await ActiveSession.findOne({ rollNo: cleanRoll, examPin: cleanPin });
    if (existing) {
      if (existing.deviceFingerprint !== deviceFingerprint || existing.tabToken !== tabToken) {
        return res.status(403).json({
          error: `DUPLICATE TAB / LOGIN BLOCKED: Roll No ${cleanRoll} is already open in another browser tab or device (${existing.deviceFingerprint})!`
        });
      }
    } else {
      await ActiveSession.create({
        examPin: cleanPin, subject: exam.subject, rollNo: cleanRoll,
        studentName: studentName.trim(), deviceFingerprint: deviceFingerprint || 'UNKNOWN',
        tabToken: tabToken || 'TAB-DEFAULT', clientIp, status: 'IN_PROGRESS'
      });
    }
    res.json({ exam, student: { name: studentName.trim(), rollNo: cleanRoll }, clientIp });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/exams/heartbeat', async (req, res) => {
  try {
    const { examPin, rollNo, deviceFingerprint, tabToken, draftCode, draftEvents, draftDurationMs } = req.body;
    const exam = await ExamSession.findOne({ pin: examPin });
    if (!exam || exam.status === 'ENDED') return res.json({ examStatus: 'ENDED' });
    const sess = await ActiveSession.findOne({ examPin, rollNo, deviceFingerprint, tabToken, status: 'IN_PROGRESS' });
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
    const { examPin, subject, problemTitle, studentName, rollNo, finalCode, durationMs, events, deviceFingerprint, tabToken } = req.body;
    const exam = await ExamSession.findOne({ pin: examPin });
    if (exam && exam.status === 'ENDED') return res.status(403).json({ error: 'Exam has already ENDED and your draft was auto-submitted!' });
    if (await Submission.findOne({ rollNo, examPin })) return res.status(403).json({ error: 'Already submitted!' });

    const activeSess = await ActiveSession.findOne({ rollNo, examPin });
    if (!activeSess || activeSess.deviceFingerprint !== deviceFingerprint || activeSess.tabToken !== tabToken) {
      return res.status(403).json({ error: 'Duplicate or terminated tab session! Submission rejected.' });
    }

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
  const blockedAttempts = await BlockedAttempt.find(filter).sort({ attemptedAt: -1 }).limit(10);
  const total = submissions.length;
  const avgIntegrity = total ? Math.round(submissions.reduce((a, s) => a + s.integrityScore, 0) / total) : 100;
  const highRiskCount = submissions.filter((s) => s.riskLevel !== 'CLEAN').length;
  const proxyCount = submissions.filter((s) => s.isProxyDevice).length;
  res.json({ stats: { total, avgIntegrity, highRiskCount, proxyCount }, submissions, exams, activeSessions, blockedAttempts });
});

app.get('/api/submissions/:id', async (req, res) => {
  const sub = await Submission.findById(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Not found' });
  res.json(sub);
});

(async () => {
  let mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    const { MongoMemoryServer } = require("mongodb-memory-server");
    const mongod = await MongoMemoryServer.create();
    mongoUri = mongod.getUri();
  }
  await mongoose.connect(mongoUri);
  const exists = await Faculty.findOne({ facultyId: "FAC101" });
  if (!exists) {
    await Faculty.create({ facultyId: "FAC101", name: "Dr. R.K. Sharma", department: "Computer Science & Engineering", designation: "Professor", password: "teach@2026" });
  }
  const PORT = process.env.PORT || 5001;
  app.listen(PORT, () => console.log("CodeReplay Server running on port " + PORT));
})();
