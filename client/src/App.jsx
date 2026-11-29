import { useState } from 'react';
import ExamEditor from './components/ExamEditor';
import ReplayPlayer from './components/ReplayPlayer';

export default function App() {
  const [view, setView] = useState('exam');

  return (
    <div style={{ minHeight: '100vh', background: '#020617' }}>
      <nav style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 28px', background: '#0f172a', borderBottom: '1px solid #1e293b', color: '#fff' }}>
        <strong style={{ fontSize: '18px', color: '#38bdf8' }}>CodeReplay // Anti-Cheating Blackbox</strong>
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
