import { useState, useEffect } from 'react';
import axios from 'axios';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5001/api';

const SUBJECT_PRESETS = {
  'Data Structures & Algorithms': { title: 'Binary Search & Array Rotation', desc: 'Find the pivot element and search a target in a rotated sorted array in O(log n) time.' },
  'Operating Systems': { title: 'Round Robin CPU Scheduling', desc: 'Calculate average waiting time and turnaround time for N processes given a time quantum.' },
  'Database Management (DBMS)': { title: 'Transaction Deadlock Detector', desc: 'Detect cycles in a Wait-For Graph representing concurrent database transactions.' },
  'Computer Networks': { title: 'CRC Error Detection & Bit Stuffing', desc: 'Implement sender-side bit stuffing and CRC checksum verification for a binary frame.' },
  'Web Technologies': { title: 'API Rate Limiter Middleware', desc: 'Write a middleware function that blocks more than 5 requests per minute from one IP.' }
};

export default function ReplayPlayer() {
  const [faculty, setFaculty] = useState(null);
  const [authTab, setAuthTab] = useState('login');
  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [regId, setRegId] = useState('');
  const [regName, setRegName] = useState('');
  const [regDept, setRegDept] = useState('Computer Science & Engineering');
  const [regDesig, setRegDesig] = useState('Assistant Professor');
  const [regPass, setRegPass] = useState('');
  const [loginErr, setLoginErr] = useState('');

  const [subjectMode, setSubjectMode] = useState('Data Structures & Algorithms');
  const [customSubject, setCustomSubject] = useState('');
  const [problemTitle, setProblemTitle] = useState(SUBJECT_PRESETS['Data Structures & Algorithms'].title);
  const [problemDesc, setProblemDesc] = useState(SUBJECT_PRESETS['Data Structures & Algorithms'].desc);
  const [customSubnet, setCustomSubnet] = useState('');
  const [latestPin, setLatestPin] = useState(null);

  const [selectedPinFilter, setSelectedPinFilter] = useState('ALL');
  const [dashboard, setDashboard] = useState({ stats: {}, submissions: [], exams: [], activeSessions: [], blockedAttempts: [] });
  const [selected, setSelected] = useState(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);

  const fetchDashboard = (pinFilter = selectedPinFilter) => {
    axios.get(`${API}/submissions?pin=${pinFilter}`)
      .then((res) => setDashboard({
        stats: res.data?.stats || {},
        submissions: res.data?.submissions || [],
        exams: res.data?.exams || [],
        activeSessions: res.data?.activeSessions || [],
        blockedAttempts: res.data?.blockedAttempts || []
      })).catch(() => {});
  };

  const handleSelectFilter = (pinFilter) => {
    setSelectedPinFilter(pinFilter);
    if (pinFilter !== 'ALL' && selected && selected.examPin !== pinFilter) {
      setIsPlaying(false);
      setSelected(null);
    }
    fetchDashboard(pinFilter);
  };

  const handleTeacherLogin = async (e) => {
    e.preventDefault(); setLoginErr('');
    try {
      const res = await axios.post(`${API}/auth/teacher-login`, { facultyId: loginId, password: loginPass });
      setFaculty(res.data.faculty);
    } catch (err) { setLoginErr(err.response?.data?.error || 'Authentication failed'); }
  };

  const handleFacultyRegister = async (e) => {
    e.preventDefault(); setLoginErr('');
    try {
      const res = await axios.post(`${API}/auth/faculty-register`, { facultyId: regId, name: regName, department: regDept, designation: regDesig, password: regPass });
      setFaculty(res.data.faculty);
    } catch (err) { setLoginErr(err.response?.data?.error || 'Registration failed'); }
  };

  useEffect(() => {
    if (!faculty) return;
    fetchDashboard();
    const interval = setInterval(() => fetchDashboard(), 3000);
    return () => clearInterval(interval);
  }, [faculty, selectedPinFilter]);

  const handleSubjectChange = (val) => {
    setSubjectMode(val);
    if (val === 'CUSTOM') { setCustomSubject(''); setProblemTitle(''); setProblemDesc(''); }
    else if (SUBJECT_PRESETS[val]) { setProblemTitle(SUBJECT_PRESETS[val].title); setProblemDesc(SUBJECT_PRESETS[val].desc); }
  };

  const handleCreateExam = async (e) => {
    e.preventDefault();
    const finalSubject = subjectMode === 'CUSTOM' ? customSubject : subjectMode;
    if (!finalSubject.trim()) return alert('Please enter your custom subject name.');
    const res = await axios.post(`${API}/exams`, {
      subject: finalSubject, problemTitle, problemDescription: problemDesc,
      facultyName: faculty.name, facultyId: faculty.facultyId, facultyDept: faculty.department,
      customSubnet
    });
    setLatestPin(res.data);
    handleSelectFilter(res.data.pin);
  };

  const handleTogglePin = async (pin) => {
    await axios.patch(`${API}/exams/${pin}/toggle`);
    fetchDashboard();
  };

  const handleEndExam = async (pin, subj) => {
    if (!window.confirm(`END EXAM for ${subj} (PIN: ${pin})?\n\nAll active students' code will be auto-submitted & frozen immediately!`)) return;
    const res = await axios.post(`${API}/exams/${pin}/end`);
    alert(`Exam Ended! ${res.data.autoSubmittedCount} active student(s) were automatically submitted.`);
    fetchDashboard();
  };

  const handleKickSession = async (id, studentName, rollNo) => {
    const confirmed = window.confirm(
      `Kick & Reset session for ${studentName} (${rollNo})?\n\nPress OK to terminate their current session so they can log in again, or Cancel if clicked by mistake.`
    );
    if (!confirmed) return;
    await axios.delete(`${API}/active-sessions/${id}`);
    fetchDashboard();
  };

  const loadSession = async (id) => {
    setIsPlaying(false);
    const res = await axios.get(`${API}/submissions/${id}`);
    setSelected(res.data); setCurrentIndex(0); setIsPlaying(true);
  };
  useEffect(() => {
    if (!isPlaying || !selected || !(selected.events || []).length) return;
    if (currentIndex >= selected.events.length - 1) { setIsPlaying(false); return; }
    const currEv = selected.events[currentIndex], nextEv = selected.events[currentIndex + 1];
    const timer = setTimeout(() => setCurrentIndex((p) => p + 1), Math.max(20, Math.min(nextEv.t - currEv.t, 1200) / speed));
    return () => clearTimeout(timer);
  }, [isPlaying, currentIndex, selected, speed]);

  if (!faculty) {
    return (
      <div style={{ maxWidth: '450px', margin: '50px auto', background: '#0f172a', padding: '28px', borderRadius: '12px', border: '1px solid #1e293b' }}>
        <div style={{ display: 'flex', gap: '8px', marginBottom: '20px', background: '#020617', padding: '4px', borderRadius: '8px' }}>
          <button type="button" onClick={() => { setAuthTab('login'); setLoginErr(''); }} style={{ flex: 1, padding: '8px', background: authTab === 'login' ? '#2563eb' : 'transparent', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Faculty Login</button>
          <button type="button" onClick={() => { setAuthTab('register'); setLoginErr(''); }} style={{ flex: 1, padding: '8px', background: authTab === 'register' ? '#2563eb' : 'transparent', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>+ Register Faculty</button>
        </div>
        {loginErr && <div style={{ color: '#fca5a5', background: '#7f1d1d', padding: '10px', borderRadius: '6px', fontSize: '13px', marginBottom: '14px' }}>{loginErr}</div>}
        {authTab === 'login' ? (
          <form onSubmit={handleTeacherLogin} autoComplete="off">
            <div style={{ fontSize: '11px', color: '#f59e0b', fontWeight: 'bold', marginBottom: '4px' }}>RESTRICTED FACULTY ACCESS</div>
            <h2 style={{ marginBottom: '6px' }}>Teacher Portal Sign In</h2>
            <p style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '18px' }}>Enter your registered Faculty ID and Secret Password.</p>
            <input required autoComplete="off" placeholder="Faculty ID" value={loginId} onChange={(e) => setLoginId(e.target.value)} style={{ width: '100%', padding: '11px', marginBottom: '14px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
            <input required type="password" autoComplete="new-password" placeholder="Secret Password" value={loginPass} onChange={(e) => setLoginPass(e.target.value)} style={{ width: '100%', padding: '11px', marginBottom: '18px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
            <button type="submit" style={{ width: '100%', padding: '12px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Secure Login</button>
          </form>
        ) : (
          <form onSubmit={handleFacultyRegister} autoComplete="off">
            <h2 style={{ marginBottom: '6px' }}>Create Faculty Profile</h2>
            <input required placeholder="Full Name" value={regName} onChange={(e) => setRegName(e.target.value)} style={{ width: '100%', padding: '10px', marginBottom: '10px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
            <input required placeholder="Faculty ID (e.g., FAC105)" value={regId} onChange={(e) => setRegId(e.target.value)} style={{ width: '100%', padding: '10px', marginBottom: '10px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
            <input required placeholder="Department" value={regDept} onChange={(e) => setRegDept(e.target.value)} style={{ width: '100%', padding: '10px', marginBottom: '10px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
            <input required placeholder="Designation" value={regDesig} onChange={(e) => setRegDesig(e.target.value)} style={{ width: '100%', padding: '10px', marginBottom: '10px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
            <input required type="password" autoComplete="new-password" placeholder="Create Secret Password" value={regPass} onChange={(e) => setRegPass(e.target.value)} style={{ width: '100%', padding: '10px', marginBottom: '16px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
            <button type="submit" style={{ width: '100%', padding: '12px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Register & Open Dashboard</button>
          </form>
        )}
      </div>
    );
  }

  const exams = dashboard.exams || [], activeSessions = dashboard.activeSessions || [], submissions = dashboard.submissions || [], blockedAttempts = dashboard.blockedAttempts || [];
  const bannerExam = selectedPinFilter !== 'ALL'
    ? exams.find((e) => e.pin === selectedPinFilter)
    : (latestPin ? (exams.find((e) => e.pin === latestPin.pin) || latestPin) : exams[0]);
  const currentEvent = selected?.events?.[currentIndex];
  const isSpikeNow = currentEvent && ((currentEvent.type === 'PASTE' && currentEvent.delta > 25) || currentEvent.type === 'TAB_SWITCH');

  return (
    <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#0f172a', padding: '16px 22px', borderRadius: '10px', border: '1px solid #334155', marginBottom: '18px' }}>
        <div>
          <div style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 'bold', letterSpacing: '1px' }}>ACTIVE FACULTY PROFILE</div>
          <div style={{ fontSize: '19px', fontWeight: 'bold', marginTop: '2px' }}>{faculty.name} <span style={{ fontSize: '13px', color: '#94a3b8', fontWeight: 'normal' }}>({faculty.designation})</span></div>
          <div style={{ fontSize: '13px', color: '#cbd5e1', marginTop: '4px' }}>Faculty ID: <strong style={{ color: '#4ade80' }}>{faculty.facultyId}</strong> &nbsp;|&nbsp; Department: <strong>{faculty.department}</strong></div>
        </div>
        <button onClick={() => setFaculty(null)} style={{ padding: '8px 16px', background: '#7f1d1d', color: '#fecaca', border: '1px solid #ef4444', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Logout</button>
      </div>

      <div style={{ background: '#0f172a', padding: '20px', borderRadius: '10px', border: '1px solid #1e293b', marginBottom: '20px' }}>
        <h3 style={{ marginBottom: '12px', color: '#38bdf8' }}>1. Select or Add Subject & Manage Exam Sessions</h3>
        <form onSubmit={handleCreateExam} style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 1.6fr 1fr auto', gap: '10px', alignItems: 'end' }}>
          <div>
            <label style={{ display: 'block', fontSize: '11px', color: '#94a3b8', marginBottom: '4px' }}>Subject</label>
            <select value={subjectMode} onChange={(e) => handleSubjectChange(e.target.value)} style={{ width: '100%', padding: '10px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }}>
              {Object.keys(SUBJECT_PRESETS).map((sub) => <option key={sub} value={sub}>{sub}</option>)}
              <option value="CUSTOM">+ Add Custom Subject (Manual)</option>
            </select>
            {subjectMode === 'CUSTOM' && <input required placeholder="Type custom subject name..." value={customSubject} onChange={(e) => setCustomSubject(e.target.value)} style={{ width: '100%', padding: '9px', marginTop: '8px', background: '#020617', border: '1px solid #38bdf8', color: '#38bdf8', borderRadius: '6px', fontWeight: 'bold' }} />}
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '11px', color: '#94a3b8', marginBottom: '4px' }}>Lab Question Title</label>
            <input required value={problemTitle} onChange={(e) => setProblemTitle(e.target.value)} style={{ width: '100%', padding: '10px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '11px', color: '#94a3b8', marginBottom: '4px' }}>Problem Instructions</label>
            <input required value={problemDesc} onChange={(e) => setProblemDesc(e.target.value)} style={{ width: '100%', padding: '10px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '11px', color: '#4ade80', marginBottom: '4px' }}>Lab IP Lock (Auto)</label>
            <input placeholder="Auto Lab LAN" value={customSubnet} onChange={(e) => setCustomSubnet(e.target.value)} style={{ width: '100%', padding: '10px', background: '#020617', border: '1px solid #334155', color: '#4ade80', borderRadius: '6px', fontSize: '12px' }} />
          </div>
          <button type="submit" style={{ padding: '10px 18px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', height: '40px' }}>+ Generate PIN</button>
        </form>

        {bannerExam && (
          <div style={{
            marginTop: '14px', padding: '12px 16px', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            background: bannerExam.status === 'ENDED' ? '#450a0a' : bannerExam.status === 'LOCKED' ? '#451a03' : '#14532d',
            border: `1px solid ${bannerExam.status === 'ENDED' ? '#ef4444' : bannerExam.status === 'LOCKED' ? '#f59e0b' : '#22c55e'}`
          }}>
            <span style={{ fontSize: '13px', color: bannerExam.status === 'ENDED' ? '#fecaca' : bannerExam.status === 'LOCKED' ? '#fde68a' : '#bbf7d0' }}>
              {bannerExam.status === 'ENDED'
                ? <>Exam Ended: <strong>{bannerExam.subject}</strong> — This PIN is now CLOSED:</>
                : bannerExam.status === 'LOCKED'
                  ? <>Exam Paused: <strong>{bannerExam.subject}</strong> — New student entries paused:</>
                  : <>Live Exam: <strong>{bannerExam.subject}</strong> — Lab IP Geofence Locked (<strong>{bannerExam.allowedSubnet}*</strong>):</>}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{
                fontSize: '20px', fontWeight: 'bold', letterSpacing: '4px', color: '#fff', padding: '4px 14px', borderRadius: '6px',
                background: bannerExam.status === 'ENDED' ? '#7f1d1d' : bannerExam.status === 'LOCKED' ? '#78350f' : '#052e16',
                textDecoration: bannerExam.status === 'ENDED' ? 'line-through' : 'none'
              }}>
                {bannerExam.pin}
              </span>
              {bannerExam.status === 'ENDED' && (
                <span style={{ fontSize: '11px', fontWeight: 'bold', background: '#991b1b', color: '#fecaca', padding: '4px 8px', borderRadius: '4px' }}>ENDED</span>
              )}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '14px', paddingTop: '12px', borderTop: '1px solid #1e293b' }}>
          <button onClick={() => handleSelectFilter('ALL')} style={{ padding: '6px 12px', background: selectedPinFilter === 'ALL' ? '#2563eb' : '#1e293b', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>All Sessions</button>
          {exams.map((ex) => (
            <div key={ex.pin} onClick={() => handleSelectFilter(ex.pin)} style={{ display: 'flex', alignItems: 'center', gap: '8px', background: selectedPinFilter === ex.pin ? '#1e3a8a' : '#020617', border: '1px solid #334155', padding: '6px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}>
              <span style={{ fontWeight: 'bold', color: ex.status === 'ENDED' ? '#94a3b8' : '#38bdf8' }}>PIN {ex.pin} • {ex.subject}</span>
              {ex.status === 'ENDED' ? (
                <span style={{ padding: '2px 8px', background: '#334155', color: '#cbd5e1', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold' }}>ENDED</span>
              ) : (
                <>
                  <button onClick={(e) => { e.stopPropagation(); handleTogglePin(ex.pin); }} style={{ padding: '2px 7px', background: ex.status === 'OPEN' ? '#15803d' : '#b45309', color: '#fff', border: 'none', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold', cursor: 'pointer' }}>
                    {ex.status === 'OPEN' ? 'OPEN' : 'PAUSED'}
                  </button>
                  <button onClick={(e) => { e.stopPropagation(); handleEndExam(ex.pin, ex.subject); }} style={{ padding: '2px 8px', background: '#dc2626', color: '#fff', border: 'none', borderRadius: '4px', fontSize: '10px', fontWeight: 'bold', cursor: 'pointer' }}>
                    End Exam
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      <div style={{ background: '#0f172a', padding: '16px 20px', borderRadius: '10px', border: '1px solid #1e293b', marginBottom: '20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <h3 style={{ fontSize: '15px', color: '#f59e0b' }}>2. Live Exam Room Monitor (IP Geofence & Single-Login Lock)</h3>
          <span style={{ fontSize: '12px', color: '#94a3b8' }}>Live sync every 3s • {activeSessions.length} candidate(s)</span>
        </div>

        {blockedAttempts.length > 0 && (
          <div style={{ background: '#450a0a', border: '1px solid #ef4444', borderRadius: '8px', padding: '10px 14px', marginBottom: '12px' }}>
            <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#fca5a5', marginBottom: '4px' }}>🚨 BLOCKED OUTSIDE-NETWORK INTRUSION ATTEMPTS ({blockedAttempts.length})</div>
            {blockedAttempts.map((b, i) => (
              <div key={i} style={{ fontSize: '12px', color: '#fecaca' }}>
                • Roll <strong>{b.rollNo}</strong> ({b.studentName}) tried joining PIN <strong>{b.examPin}</strong> from unauthorized IP <strong>{b.attackerIp}</strong> (Allowed: {b.allowedSubnet}*)
              </div>
            ))}
          </div>
        )}

        {activeSessions.length === 0 ? (
          <div style={{ fontSize: '13px', color: '#64748b' }}>No student has logged into an exam room yet.</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '10px' }}>
            {activeSessions.map((sess) => (
              <div key={sess._id} style={{ background: '#020617', padding: '12px', borderRadius: '8px', border: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 'bold', fontSize: '14px' }}>{sess.studentName} <span style={{ color: '#38bdf8' }}>({sess.rollNo})</span></div>
                  <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>IP: <strong style={{ color: '#4ade80' }}>{sess.clientIp}</strong> • {sess.deviceFingerprint}</div>
                  <div style={{ fontSize: '11px', marginTop: '4px', fontWeight: 'bold', color: sess.status === 'IN_PROGRESS' ? '#38bdf8' : '#4ade80' }}>
                    {sess.status === 'IN_PROGRESS' ? `● WRITING CODE (${(sess.draftCode || '').length} chars)` : `✓ ${sess.status}`}
                  </div>
                </div>
                {sess.status === 'IN_PROGRESS' && (
                  <button onClick={() => handleKickSession(sess._id, sess.studentName, sess.rollNo)} style={{ padding: '6px 10px', background: '#991b1b', color: '#fecaca', border: '1px solid #ef4444', borderRadius: '6px', fontSize: '11px', fontWeight: 'bold', cursor: 'pointer' }}>Kick & Reset</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: '20px' }}>
        <div style={{ width: '330px', background: '#0f172a', padding: '16px', borderRadius: '10px', border: '1px solid #1e293b' }}>
          <h3 style={{ marginBottom: '12px', fontSize: '15px' }}>Submitted Blackboxes ({submissions.length})</h3>
          {submissions.map((sub) => (
            <div key={sub._id} onClick={() => loadSession(sub._id)} style={{ padding: '12px', marginBottom: '10px', background: selected?._id === sub._id ? '#1e293b' : '#020617', borderRadius: '8px', cursor: 'pointer', borderLeft: `4px solid ${sub.riskLevel === 'CLEAN' ? '#22c55e' : sub.riskLevel === 'SUSPICIOUS' ? '#f59e0b' : '#ef4444'}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}><span>{sub.studentName}</span><span>{sub.integrityScore}%</span></div>
              <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>Roll: {sub.rollNo} • PIN: {sub.examPin} ({sub.subject})</div>
              {sub.isProxyDevice && <div style={{ fontSize: '11px', color: '#fbbf24', marginTop: '4px', fontWeight: 'bold' }}>⚠️ PROXY DEVICE</div>}
            </div>
          ))}
        </div>

        <div style={{ flex: 1, background: '#0f172a', padding: '20px', borderRadius: '10px', border: '1px solid #1e293b' }}>
          {!selected ? (
            <div style={{ height: '320px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}>Select a submitted blackbox from the left to launch Keystroke Replay.</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div>
                  <h3>{selected.studentName} ({selected.rollNo})</h3>
                  <span style={{ fontSize: '12px', color: '#94a3b8' }}>{selected.subject} • PIN: {selected.examPin} • Frame {currentIndex + 1}/{(selected.events || []).length}</span>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {[1, 2, 5].map((s) => <button key={s} onClick={() => setSpeed(s)} style={{ padding: '6px 12px', background: speed === s ? '#3b82f6' : '#1e293b', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer' }}>{s}x</button>)}
                  <button onClick={() => setIsPlaying(!isPlaying)} style={{ padding: '6px 16px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer' }}>{isPlaying ? 'Pause' : 'Play'}</button>
                </div>
              </div>
              {selected.isProxyDevice && <div style={{ background: '#78350f', border: '1px solid #f59e0b', color: '#fde68a', padding: '10px', borderRadius: '6px', marginBottom: '10px', fontSize: '13px', fontWeight: 'bold' }}>🚨 PROXY ALERT: {selected.proxyNote}</div>}
              {isSpikeNow && <div style={{ background: '#7f1d1d', border: '1px solid #ef4444', color: '#fecaca', padding: '10px', borderRadius: '6px', marginBottom: '10px', fontSize: '13px', fontWeight: 'bold' }}>⚠️ SPIKE at {(currentEvent.t / 1000).toFixed(1)}s: {currentEvent.type === 'PASTE' ? `Bulk Paste (+${currentEvent.delta} chars)` : 'Tab Switched Away'}</div>}
              <pre style={{ height: '280px', overflowY: 'auto', background: '#020617', padding: '16px', borderRadius: '8px', color: isSpikeNow ? '#fca5a5' : '#4ade80', fontSize: '14px', border: isSpikeNow ? '2px solid #ef4444' : '1px solid #1e293b' }}>{currentEvent?.code || selected.finalCode || ''}</pre>
              <div style={{ marginTop: '12px' }}>
                <input type="range" min={0} max={Math.max(0, (selected.events || []).length - 1)} value={currentIndex} onChange={(e) => { setIsPlaying(false); setCurrentIndex(Number(e.target.value)); }} style={{ width: '100%' }} />
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                  {(selected.spikes || []).map((sp, idx) => <button key={idx} type="button" onClick={() => { setIsPlaying(false); setCurrentIndex(sp.eventIndex ?? 0); }} style={{ fontSize: '11px', background: '#991b1b', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '4px', cursor: 'pointer' }}>Jump to {(sp.t / 1000).toFixed(1)}s: {sp.reason}</button>)}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
