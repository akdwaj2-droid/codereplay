import { useState } from 'react';
import ExamEditor from './components/ExamEditor';
import ReplayPlayer from './components/ReplayPlayer';

export default function App() {
  const [view, setView] = useState('exam');

  return (
    <div style={{ minHeight: '100vh', background: '#020617' }}>
      <nav style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 28px', background: '#0f172a', borderBottom: '1px solid #1e293b', color: '#fff' }}>
        <strong style={{ fontSize: '18px', color: '#38bdf8' }}><div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
  {/* Custom CodeReplay SVG Logo */}
  <svg
    width="34"
    height="34"
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect width="36" height="36" rx="8" fill="#0EA5E9" fillOpacity="0.15" stroke="#38BDF8" strokeWidth="1.5" />
    <path d="M13 13L8.5 18L13 23" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M23 13L27.5 18L23 23" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <polygon points="16.5,14 22.5,18 16.5,22" fill="#38BDF8" />
  </svg>

  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
    <span style={{ fontSize: '1.35rem', fontWeight: '700', color: '#38BDF8', letterSpacing: '-0.02em' }}>
      CodeReplay
    </span>
    <span
      style={{
        fontSize: '0.75rem',
        fontWeight: '600',
        color: '#E2E8F0',
        backgroundColor: 'rgba(56, 189, 248, 0.14)',
        border: '1px solid rgba(56, 189, 248, 0.35)',
        padding: '3px 9px',
        borderRadius: '999px',
      }}
    >
      Lab Exam Integrity Portal
    </span>
  </div>
</div></strong>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={() => setView('exam')}
            style={{ padding: '8px 16px', background: view === 'exam' ? '#2563eb' : '#1e293b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
          >
            Student Exam View
          </button>
          <button
            onClick={() => setView('teacher')}
            style={{ padding: '8px 16px', background: view === 'teacher' ? '#2563eb' : '#1e293b', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
          >
            Teacher Replay Dashboard
          </button>
        </div>
      </nav>

      {view === 'exam' ? (
        <ExamEditor onSubmitted={() => setView('teacher')} />
      ) : (
        <ReplayPlayer />
      )}
    </div>
  );
}
