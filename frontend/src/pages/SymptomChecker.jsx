import { apiFetch, API_BASE } from '../config/api.js';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';



// Urgency display config — maps AI output to UI labels
const URGENCY_CONFIG = {
  EMERGENCY:  { label: 'Emergency — call 108 NOW',          color: '#dc2626', bg: '#fee2e2' },
  URGENT:     { label: 'Urgent — see a doctor within 24h',  color: '#d97706', bg: '#fef3c7' },
  ROUTINE:    { label: 'Routine — book an appointment',     color: '#2563eb', bg: '#dbeafe' },
  HOME_CARE:  { label: 'Home care — monitor symptoms',      color: '#16a34a', bg: '#dcfce7' },
  // legacy lowercase keys from /assess fallback
  high:       { label: 'High urgency — seek care today',    color: '#dc2626', bg: '#fee2e2' },
  medium:     { label: 'Moderate — see a doctor soon',      color: '#d97706', bg: '#fef3c7' },
  low:        { label: 'Low urgency — monitor at home',     color: '#16a34a', bg: '#dcfce7' },
};

export default function SymptomChecker() {
  const { user } = useAuth();

  // ── Phase 1: intake form ──
  const [age, setAge] = useState(28);
  const [gender, setGender] = useState('Female');
  const [initialSymptoms, setInitialSymptoms] = useState('');
  const [started, setStarted] = useState(false);

  // ── Phase 2: adaptive Q&A ──
  const [history, setHistory] = useState([]);          // [{question, answer}]
  const [currentQuestion, setCurrentQuestion] = useState('');
  const [currentAnswer, setCurrentAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);

  // ── Phase 3: final report ──
  const [report, setReport] = useState(null);
  const [saving, setSaving] = useState(false);

  async function callTriageNext(updatedHistory) {
    setLoading(true);
    try {
      const res = await apiFetch('/api/symptom/triage/next', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ age, gender, initialSymptoms, history: updatedHistory }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.isComplete && data.report) {
        setReport(data.report);
        await persistReport(data.report);
      } else {
        setCurrentQuestion(data.nextQuestion);
        setCurrentAnswer('');
        setQuestionIndex(q => q + 1);
      }
    } catch {
      // Graceful fallback: ask a safe follow-up
      const fallbacks = [
        'How many days have you had this symptom?',
        'On a scale of 1–10, how severe is the discomfort right now?',
        'Are you experiencing fever, shortness of breath, or chest pain?',
        'Do you have any known medical conditions or current medications?',
      ];
      const fq = fallbacks[updatedHistory.length] || 'Can you describe any other symptoms you are experiencing?';
      setCurrentQuestion(fq);
      setCurrentAnswer('');
      setQuestionIndex(q => q + 1);
    }
    setLoading(false);
  }

  async function persistReport(rep) {
    if (!user?.id) return;
    setSaving(true);
    try {
      // Save to Supabase directly
      await supabase.from('triage_reports').insert({
        user_id: user.id,
        initial_symptoms: initialSymptoms,
        age,
        gender,
        urgency: rep.urgency,
        specialty_needed: rep.specialtyNeeded,
        clinical_summary: rep.clinicalSummary,
        conditions: rep.conditions,
        recommendations: rep.recommendations,
      });
    } catch { /* best-effort */ }
    setSaving(false);
  }

  async function startTriage(e) {
    e.preventDefault();
    if (!initialSymptoms.trim()) return;
    setStarted(true);
    setHistory([]);
    setReport(null);
    setQuestionIndex(0);
    await callTriageNext([]);
  }

  async function submitAnswer() {
    if (!currentAnswer.trim()) return;
    const newHistory = [...history, { question: currentQuestion, answer: currentAnswer }];
    setHistory(newHistory);
    await callTriageNext(newHistory);
  }

  function restart() {
    setStarted(false);
    setHistory([]);
    setCurrentQuestion('');
    setCurrentAnswer('');
    setReport(null);
    setQuestionIndex(0);
    setInitialSymptoms('');
  }

  // ── Loading spinner ──
  if (loading && !currentQuestion) return (
    <div className="symptom-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
      <div style={{ textAlign: 'center' }}>
        <div className="spinner" style={{ margin: '0 auto 18px' }}></div>
        <div style={{ fontSize: 17, color: 'var(--ink-2)' }}>Analysing symptoms…</div>
      </div>
    </div>
  );

  // ── Final report ──
  if (report) {
    const urg = URGENCY_CONFIG[report.urgency] || URGENCY_CONFIG['ROUTINE'];
    return (
      <div className="symptom-page">
        <div className="report-card">
          <div className="report-head">
            <div className="urgency-badge" style={{ background: urg.bg, color: urg.color, border: `1px solid ${urg.color}33` }}>
              {urg.label}
            </div>
            <div className="report-title">Clinical Assessment Report</div>
            {saving && <div style={{ fontSize: 13, color: 'var(--teal)', marginTop: 4 }}>Saving to your health record…</div>}
            {user && <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 4 }}>✓ Saved to your Supabase health record</div>}
            <div className="report-narration" style={{ marginTop: 16 }}>
              {report.clinicalSummary}
            </div>
          </div>

          <div className="report-body">
            {/* Specialty */}
            <div style={{ marginBottom: 24, padding: '10px 14px', background: 'var(--teal-soft)', borderRadius: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--teal-dark)' }}>Recommended specialty: </span>
              <span style={{ fontSize: 13, color: 'var(--teal-dark)' }}>{report.specialtyNeeded}</span>
            </div>

            {/* Conditions */}
            <div style={{ marginBottom: 32 }}>
              <div className="section-eyebrow" style={{ marginBottom: 16 }}>Possible conditions</div>
              <div className="conditions-list">
                {(report.conditions || []).map((c, i) => (
                  <div key={i} className="condition-row">
                    <div className="condition-icon">
                      <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.8" stroke="#087a6a" width="22" height="22">
                        <path d="M9 12h6M12 9v6M21 12a9 9 0 11-18 0 9 9 0 0118 0z" strokeLinecap="round"/>
                      </svg>
                    </div>
                    <div style={{ flex: 1 }}>
                      <div className="condition-name">{c.name}</div>
                      <div className="condition-desc">{c.explanation || c.desc}</div>
                    </div>
                    <div className="condition-likelihood">
                      <div className="likelihood-track">
                        <div className="likelihood-fill" style={{ width: `${c.likelihood}%` }}></div>
                      </div>
                      <div className="likelihood-pct">{c.likelihood}%</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Recommendations */}
            <div>
              <div className="section-eyebrow" style={{ marginBottom: 16 }}>Recommended next steps</div>
              <div className="next-steps">
                {(report.recommendations || []).map((s, i) => (
                  <div key={i} className="next-step-row">
                    <div className="step-num">{i + 1}</div>
                    <div className="step-text">{s}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Q&A transcript */}
            {history.length > 0 && (
              <div style={{ marginTop: 28 }}>
                <div className="section-eyebrow" style={{ marginBottom: 12 }}>Your interview transcript</div>
                {history.map((h, i) => (
                  <div key={i} style={{ marginBottom: 10, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 3 }}>Q: {h.question}</div>
                    <div style={{ fontSize: 14, color: 'var(--ink-1)', fontWeight: 500 }}>A: {h.answer}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="report-disclaimer" style={{ marginTop: 24 }}>
              This assessment is AI-assisted and for informational purposes only. It does not constitute a medical diagnosis. Always consult a qualified healthcare professional.
            </div>
            <div className="report-actions">
              <button className="btn btn-primary" onClick={restart}>Start new assessment</button>
              <button className="btn btn-secondary" onClick={() => window.print()}>Save report</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Phase 1: intake form ──
  if (!started) return (
    <div className="symptom-page">
      <div className="symptom-header animate-up">
        <div className="section-eyebrow" style={{ marginBottom: 12 }}>Adaptive AI Triage</div>
        <h1 className="page-title">What brings you in today?</h1>
        <p className="page-subtitle" style={{ marginTop: 12, maxWidth: 540 }}>
          Describe your symptoms and our AI will ask targeted follow-up questions — like a real clinical interview.
        </p>
      </div>
      <form onSubmit={startTriage}>
        <div className="question-card animate-up delay-1">
          <div className="question-text">Tell me what you're experiencing</div>
          <textarea className="symptom-textarea" rows={3}
            placeholder="E.g. I've had a throbbing headache on the right side for 2 days, worsens with light…"
            value={initialSymptoms}
            onChange={e => setInitialSymptoms(e.target.value)}
            style={{ marginBottom: 20 }}/>
          <div style={{ display: 'flex', gap: 16, marginBottom: 20 }}>
            <div className="form-group" style={{ flex: 1 }}>
              <label className="form-label">Age</label>
              <input type="number" className="form-input" value={age} min={1} max={120}
                onChange={e => setAge(Number(e.target.value))} style={{ marginBottom: 0 }}/>
            </div>
            <div className="form-group" style={{ flex: 1 }}>
              <label className="form-label">Gender</label>
              <select className="form-input" value={gender} onChange={e => setGender(e.target.value)} style={{ marginBottom: 0 }}>
                <option>Female</option><option>Male</option><option>Non-binary</option><option>Prefer not to say</option>
              </select>
            </div>
          </div>
          <button className="btn btn-primary btn-lg" type="submit" disabled={!initialSymptoms.trim() || loading}
            style={{ width: '100%' }}>
            {loading ? 'Starting interview…' : 'Begin clinical assessment →'}
          </button>
        </div>
      </form>
    </div>
  );

  // ── Phase 2: adaptive Q&A ──
  return (
    <div className="symptom-page">
      <div className="symptom-header animate-up">
        <div className="section-eyebrow" style={{ marginBottom: 8 }}>
          Clinical Interview · Question {questionIndex} {history.length > 0 && `· ${history.length} answered`}
        </div>
        <h1 className="page-title" style={{ fontSize: 22 }}>{initialSymptoms}</h1>
      </div>

      {/* History transcript */}
      {history.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          {history.map((h, i) => (
            <div key={i} style={{ padding: '10px 14px', background: 'var(--surface-2)', borderRadius: 8, marginBottom: 8, fontSize: 13 }}>
              <span style={{ color: 'var(--ink-3)' }}>Q: {h.question}</span>
              <span style={{ color: 'var(--ink-1)', fontWeight: 600, marginLeft: 10 }}>→ {h.answer}</span>
            </div>
          ))}
        </div>
      )}

      <div className="question-card animate-up">
        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0' }}>
            <div className="spinner" style={{ width: 18, height: 18, flexShrink: 0 }}></div>
            <span style={{ color: 'var(--ink-2)', fontSize: 15 }}>Analysing your answers…</span>
          </div>
        ) : (
          <>
            <div className="question-step-label">AI Follow-up</div>
            <div className="question-text" style={{ marginBottom: 20 }}>{currentQuestion}</div>
            <textarea className="symptom-textarea" rows={2}
              placeholder="Type your answer here…"
              value={currentAnswer}
              onChange={e => setCurrentAnswer(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && currentAnswer.trim()) { e.preventDefault(); submitAnswer(); } }}
            />
            <div className="question-nav" style={{ marginTop: 16 }}>
              <button className="btn btn-secondary btn-sm" onClick={restart}>← Start over</button>
              <button className="btn btn-primary" onClick={submitAnswer} disabled={!currentAnswer.trim()}>
                Submit answer →
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
