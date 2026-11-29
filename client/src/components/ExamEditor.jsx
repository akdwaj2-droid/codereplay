import { useState, useEffect, useRef } from 'react';
import axios from 'axios';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5001/api';

const STARTER_TEMPLATES = {
  javascript: '// Write your JavaScript solution here...\nfunction solve(n) {\n  return n * 2;\n}\n\nconsole.log("Output:", solve(5));',
  python: '# Write your Python solution here...\ndef solve(n):\n    return n * 2\n\nprint("Output:", solve(5))',
  cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n    int n = 5;\n    cout << "Output: " << n * 2 << endl;\n    return 0;\n}',
  c: '#include <stdio.h>\n\nint main() {\n    int n = 5;\n    printf("Output: %d\\n", n * 2);\n    return 0;\n}'
};

function getDeviceFingerprint() {
  const raw = `${navigator.userAgent}|${screen.width}x${screen.height}|${navigator.language}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) { hash = (hash << 5) - hash + raw.charCodeAt(i); hash |= 0; }
  return `FP-MAC-${Math.abs(hash).toString(16).toUpperCase().slice(0, 6)}`;
}

function getTabToken() {
  let token = sessionStorage.getItem('codereplay_tab_token');
  if (!token) {
    token = 'TAB-' + Math.random().toString(36).substring(2, 8).toUpperCase();
    sessionStorage.setItem('codereplay_tab_token', token);
  }
  return token;
}

export default function ExamEditor({ onSubmitted }) {
  const [studentName, setStudentName] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [pin, setPin] = useState('');
  const [joinError, setJoinError] = useState('');

  const [sessionData, setSessionData] = useState(null);
  const [examEndedMsg, setExamEndedMsg] = useState('');
  const [language, setLanguage] = useState('python');
  const [code, setCode] = useState(STARTER_TEMPLATES.python);
  const [stdin, setStdin] = useState('');
  const [runResult, setRunResult] = useState(null);
  const [isRunning, setIsRunning] = useState(false);

  const [events, setEvents] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const startTimeRef = useRef(Date.now());
  const nextEventTypeRef = useRef('TYPE');
  const deviceFp = useRef(getDeviceFingerprint());
  const tabToken = useRef(getTabToken());
  const latestStateRef = useRef({ code, events });
  latestStateRef.current = { code, events };

  const handleJoinExam = async (e) => {
    e.preventDefault();
    setJoinError('');
    try {
      const res = await axios.post(`${API}/exams/join`, {
        studentName,
        rollNo,
        pin,
        deviceFingerprint: deviceFp.current,
        tabToken: tabToken.current
      });
      setSessionData(res.data);
      setExamEndedMsg('');
      setRunResult(null);
      startTimeRef.current = Date.now();
    } catch (err) { setJoinError(err.response?.data?.error || 'Unable to join exam'); }
  };

  useEffect(() => {
    if (!sessionData || examEndedMsg) return;
    const syncHeartbeat = () => {
      axios.post(`${API}/exams/heartbeat`, {
        examPin: sessionData.exam.pin,
        rollNo: sessionData.student.rollNo,
        deviceFingerprint: deviceFp.current,
        tabToken: tabToken.current,
        draftCode: latestStateRef.current.code,
        draftEvents: latestStateRef.current.events,
        draftDurationMs: Date.now() - startTimeRef.current
      }).then((res) => {
        if (res.data.examStatus === 'ENDED') {
          setExamEndedMsg('TIME UP! Teacher has ended this exam. Your code has been automatically submitted & locked.');
        } else if (res.data.examStatus === 'KICKED') {
          setExamEndedMsg('SESSION TERMINATED! Duplicate or unauthorized tab session blocked.');
        }
      }).catch(() => {});
    };
    syncHeartbeat();
    const timer = setInterval(syncHeartbeat, 2000);
    return () => clearInterval(timer);
  }, [sessionData, examEndedMsg]);

  useEffect(() => {
    if (!sessionData || examEndedMsg) return;
    const handleVisibility = () => {
      if (document.hidden) setEvents((prev) => [...prev, { t: Date.now() - startTimeRef.current, type: 'TAB_SWITCH', delta: 0, code }]);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [code, sessionData, examEndedMsg]);

  const handleLanguageSwitch = (newLang) => {
    if (examEndedMsg) return;
    const isDefault = Object.values(STARTER_TEMPLATES).includes(code);
    if (!isDefault && !window.confirm('Switch language and load starter template? Your current editor code will be replaced.')) {
      setLanguage(newLang);
      return;
    }
    setLanguage(newLang);
    const tpl = STARTER_TEMPLATES[newLang] || '';
    setCode(tpl);
    setEvents((prev) => [...prev, { t: Date.now() - startTimeRef.current, type: 'LANG_SWITCH', delta: 0, code: tpl }]);
    setRunResult(null);
  };

  const handleRunCode = async () => {
    if (examEndedMsg || isRunning) return;
    setIsRunning(true);
    setEvents((prev) => [...prev, { t: Date.now() - startTimeRef.current, type: 'RUN_CODE', delta: 0, code }]);
    try {
      const res = await axios.post(`${API}/run`, { language, code, stdin });
      setRunResult(res.data);
    } catch (err) {
      setRunResult({ ok: false, output: err.response?.data?.output || err.message, timeMs: 0 });
    } finally {
      setIsRunning(false);
    }
  };

  const handleKeyDown = (e) => {
    if (examEndedMsg) return;
    if (e.key === 'Backspace' || e.key === 'Delete') nextEventTypeRef.current = 'BACKSPACE';
    else if (e.key === 'Tab') {
      e.preventDefault();
      const s = e.target.selectionStart, end = e.target.selectionEnd;
      recordChange(code.substring(0, s) + '  ' + code.substring(end), 'TYPE', 2);
    } else nextEventTypeRef.current = 'TYPE';
  };

  const recordChange = (newCode, forcedType = null, forcedDelta = null) => {
    if (examEndedMsg) return;
    const t = Date.now() - startTimeRef.current;
    const delta = forcedDelta !== null ? forcedDelta : Math.abs(newCode.length - code.length);
    const type = forcedType || nextEventTypeRef.current;
    setCode(newCode);
    setEvents((prev) => [...prev, { t, type, delta, code: newCode }]);
    nextEventTypeRef.current = 'TYPE';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (examEndedMsg) return;
    setSubmitting(true);
    try {
      await axios.post(`${API}/submissions`, {
        examPin: sessionData.exam.pin, subject: sessionData.exam.subject, problemTitle: sessionData.exam.problemTitle,
        studentName: sessionData.student.name, rollNo: sessionData.student.rollNo, finalCode: code,
        durationMs: Date.now() - startTimeRef.current, events,
        deviceFingerprint: deviceFp.current,
        tabToken: tabToken.current
      });
      alert(`Submitted successfully for ${sessionData.exam.subject}!`);
      onSubmitted();
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    } finally { setSubmitting(false); }
  };

  if (!sessionData) {
    return (
      <div style={{ maxWidth: '460px', margin: '55px auto', background: '#0f172a', padding: '28px', borderRadius: '12px', border: '1px solid #1e293b' }}>
        <div style={{ fontSize: '12px', color: '#38bdf8', fontWeight: 'bold', letterSpacing: '1px', marginBottom: '6px' }}>LIVE LAB EXAM PORTAL</div>
        <h2 style={{ marginBottom: '6px' }}>Enter Exam Room</h2>
        <p style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '20px' }}>Automatic Lab IP Geofencing & Single-Tab Lock Active.</p>
        {joinError && <div style={{ background: '#7f1d1d', border: '1px solid #ef4444', color: '#fecaca', padding: '10px', borderRadius: '6px', fontSize: '13px', marginBottom: '14px' }}>{joinError}</div>}
        <form onSubmit={handleJoinExam} autoComplete="off">
          <input required placeholder="Student Full Name" value={studentName} onChange={(e) => setStudentName(e.target.value)} style={{ width: '100%', padding: '11px', marginBottom: '14px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
          <input required placeholder="University Roll Number" value={rollNo} onChange={(e) => setRollNo(e.target.value)} style={{ width: '100%', padding: '11px', marginBottom: '14px', background: '#1e293b', border: '1px solid #334155', color: '#fff', borderRadius: '6px' }} />
          <input required maxLength={4} placeholder="Teacher's 4-digit PIN" value={pin} onChange={(e) => setPin(e.target.value)} style={{ width: '100%', padding: '11px', marginBottom: '18px', background: '#1e293b', border: '1px solid #334155', color: '#38bdf8', fontWeight: 'bold', fontSize: '16px', borderRadius: '6px', letterSpacing: '4px' }} />
          <button type="submit" style={{ width: '100%', padding: '12px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Join Exam & Lock Session</button>
        </form>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1020px', margin: '0 auto', padding: '24px' }}>
      {examEndedMsg && (
        <div style={{ background: '#7f1d1d', border: '2px solid #ef4444', color: '#fecaca', padding: '16px 20px', borderRadius: '10px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontWeight: 'bold', fontSize: '15px' }}>{examEndedMsg}</div>
          <button onClick={() => { setSessionData(null); setExamEndedMsg(''); }} style={{ padding: '8px 14px', background: '#ef4444', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Exit Room</button>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#0f172a', padding: '14px 20px', borderRadius: '10px', border: '1px solid #1e293b', marginBottom: '14px' }}>
        <div>
          <span style={{ fontSize: '11px', background: '#1d4ed8', padding: '3px 8px', borderRadius: '4px', fontWeight: 'bold' }}>{sessionData.exam.subject} • PIN: {sessionData.exam.pin}</span>
          <div style={{ fontSize: '16px', fontWeight: 'bold', marginTop: '6px' }}>{sessionData.student.name} <span style={{ color: '#94a3b8', fontWeight: 'normal' }}>({sessionData.student.rollNo})</span></div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '3px' }}>Faculty Invigilator: <strong style={{ color: '#e2e8f0' }}>{sessionData.exam.facultyName}</strong> ({sessionData.exam.facultyId} • {sessionData.exam.facultyDept})</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <span style={{ background: examEndedMsg ? '#475569' : '#dc2626', padding: '4px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 'bold' }}>{examEndedMsg ? '■ FROZEN' : `● LIVE SYNC (${events.length})`}</span>
          <div style={{ fontSize: '11px', color: '#4ade80', marginTop: '6px', fontWeight: 'bold' }}>🌐 Lab IP: {sessionData.clientIp} • {tabToken.current}</div>
        </div>
      </div>

      <div style={{ background: '#0f172a', padding: '14px 20px', borderRadius: '8px', borderLeft: '4px solid #38bdf8', marginBottom: '14px' }}>
        <div style={{ fontWeight: 'bold', color: '#38bdf8', marginBottom: '4px' }}>{sessionData.exam.problemTitle}</div>
        <div style={{ fontSize: '13px', color: '#cbd5e1' }}>{sessionData.exam.problemDescription || 'Write clean, well-structured code below.'}</div>
      </div>

      {/* Compiler Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#1e293b', padding: '10px 14px', borderRadius: '8px 8px 0 0', border: '1px solid #334155', borderBottom: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 'bold' }}>LANGUAGE:</span>
          <select disabled={Boolean(examEndedMsg)} value={language} onChange={(e) => handleLanguageSwitch(e.target.value)} style={{ padding: '6px 12px', background: '#0f172a', color: '#38bdf8', border: '1px solid #334155', borderRadius: '6px', fontWeight: 'bold', fontSize: '13px' }}>
            <option value="python">Python 3 (python3)</option>
            <option value="javascript">JavaScript (Node.js)</option>
            <option value="cpp">C++ (g++)</option>
            <option value="c">C (gcc)</option>
          </select>
        </div>
        {!examEndedMsg && (
          <button type="button" onClick={handleRunCode} disabled={isRunning} style={{ padding: '7px 16px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer' }}>
            {isRunning ? '⏳ Compiling & Running...' : '▶ Run & Test Code'}
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit}>
        <textarea rows={13} disabled={Boolean(examEndedMsg)} value={code} onKeyDown={handleKeyDown} onPaste={() => { nextEventTypeRef.current = 'PASTE'; }} onChange={(e) => recordChange(e.target.value)} spellCheck={false} style={{ width: '100%', fontFamily: 'monospace', fontSize: '15px', padding: '16px', background: examEndedMsg ? '#1e293b' : '#0f172a', color: examEndedMsg ? '#94a3b8' : '#38bdf8', border: '1px solid #334155', borderRadius: '0 0 8px 8px', lineHeight: '1.5' }} />

        {/* Input & Output Console */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '12px', marginTop: '12px' }}>
          <div style={{ background: '#0f172a', padding: '12px', borderRadius: '8px', border: '1px solid #334155' }}>
            <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 'bold', marginBottom: '6px' }}>CUSTOM INPUT (STDIN)</div>
            <textarea rows={4} disabled={Boolean(examEndedMsg)} placeholder="Optional program input..." value={stdin} onChange={(e) => setStdin(e.target.value)} style={{ width: '100%', fontFamily: 'monospace', fontSize: '13px', padding: '8px', background: '#020617', color: '#e2e8f0', border: '1px solid #1e293b', borderRadius: '6px' }} />
          </div>

          <div style={{ background: '#020617', padding: '12px', borderRadius: '8px', border: `1px solid ${runResult ? (runResult.ok ? '#16a34a' : '#ef4444') : '#334155'}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 'bold', marginBottom: '6px' }}>
              <span style={{ color: runResult ? (runResult.ok ? '#4ade80' : '#f87171') : '#94a3b8' }}>
                {runResult ? (runResult.ok ? '✓ EXECUTION OUTPUT' : '✕ COMPILER / RUNTIME ERROR') : 'CONSOLE OUTPUT'}
              </span>
              {runResult && <span style={{ color: '#94a3b8' }}>Time: {runResult.timeMs} ms</span>}
            </div>
            <pre style={{ margin: 0, fontFamily: 'monospace', fontSize: '13px', color: runResult ? (runResult.ok ? '#4ade80' : '#fca5a5') : '#64748b', whiteSpace: 'pre-wrap', maxHeight: '110px', overflowY: 'auto' }}>
              {runResult ? runResult.output : 'Click "▶ Run & Test Code" above to compile and view output here.'}
            </pre>
          </div>
        </div>

        {!examEndedMsg && (
          <button type="submit" disabled={submitting} style={{ marginTop: '16px', padding: '12px 24px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>
            {submitting ? 'Submitting...' : 'Final Submit & Lock Session'}
          </button>
        )}
      </form>
    </div>
  );
}
