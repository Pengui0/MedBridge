/**
 * VoiceSymptomIntake — Primary Showcase Workflow.
 * Allows patients to explain symptoms naturally in English, Hindi, Kannada, Tamil, or Telugu.
 * Extracts structured clinical intake, asks targeted follow-up questions for missing info,
 * enforces emergency red-flag warnings (108), and requires explicit patient confirmation
 * before saving to Supabase or connecting to a doctor.
 */
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle, Calendar, Building2, RotateCcw, Stethoscope, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVoice } from '../context/VoiceContext';
import { supabase } from '../lib/supabase';
import VoiceCaptureBar from '../components/VoiceCaptureBar';
import { submitVoiceSymptomIntake } from '../services/voiceService';
import { getLanguageMeta, getUiStrings } from '../utils/languages';
import { ClinicalTriage } from './AllPages';

export default function VoiceSymptomIntake() {
  const { user } = useAuth();
  const { language, pendingSymptomText, setPendingSymptomText, speak, setDockOpen } = useVoice();
  const navigate = useNavigate();
  const ui = getUiStrings(language);
  const langMeta = getLanguageMeta(language);

  const [showClassic, setShowClassic] = useState(false);
  const [utterance, setUtterance] = useState('');
  const [history, setHistory] = useState([]);
  const [structured, setStructured] = useState({
    primary_complaint: '',
    duration: '',
    severity: '',
    body_area: '',
    associated_symptoms: [],
    medical_history_context: '',
    additional_context: '',
  });
  const [followUp, setFollowUp] = useState('');
  const [recommendedSpecialty, setRecommendedSpecialty] = useState('');
  const [redFlag, setRedFlag] = useState({ triggered: false, reason: '', message: '' });
  const [loading, setLoading] = useState(false);
  const [patientProfile, setPatientProfile] = useState({});
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [step, setStep] = useState('speak'); // 'speak' | 'confirm' | 'saved'

  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('user_medical_profile')
      .select('conditions,allergies,medication_names,gender,dob')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setPatientProfile(data);
      })
      .catch(() => {});
  }, [user?.id]);

  // Auto-process if launched from VoiceHubDock with an initial symptom sentence
  useEffect(() => {
    if (pendingSymptomText) {
      const text = pendingSymptomText;
      setPendingSymptomText('');
      setUtterance(text);
      processSpeech(text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSymptomText]);

  if (showClassic) {
    return (
      <div>
        <div className="container" style={{ maxWidth: 720, paddingTop: 20 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowClassic(false)}>
            ← Switch back to Voice Symptom Intake
          </button>
        </div>
        <ClinicalTriage />
      </div>
    );
  }

  async function processSpeech(spokenText) {
    if (!spokenText.trim()) return;
    setLoading(true);
    setSaveError('');

    const nextHistory = followUp
      ? [...history, { question: followUp, answer: spokenText.trim() }]
      : history;

    try {
      const res = await submitVoiceSymptomIntake({
        transcript: spokenText.trim(),
        language,
        conversationHistory: nextHistory,
        currentStructuredIntake: structured,
        patientProfile,
      });

      setHistory(nextHistory);
      setStructured(res.structured_intake || structured);
      setRecommendedSpecialty(res.recommended_specialty || 'General Physician');
      setRedFlag(res.red_flag_alert || { triggered: false, reason: '', message: '' });
      setUtterance('');

      if (res.red_flag_alert?.triggered) {
        setFollowUp('');
        setStep('confirm');
        speak(res.red_flag_alert.message);
      } else if (res.follow_up_question && !res.ready_for_confirmation) {
        setFollowUp(res.follow_up_question);
        speak(res.follow_up_question);
      } else {
        setFollowUp('');
        setStep('confirm');
        speak('Please review the symptoms I captured and confirm before saving.');
      }
    } catch (err) {
      setSaveError(err.message || 'Could not process symptoms right now. You can edit the fields manually below.');
      setStep('confirm');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmAndSave() {
    if (!user?.id) return;
    setLoading(true);
    setSaveError('');
    try {
      const summary = [
        `Primary Complaint: ${structured.primary_complaint || 'Not specified'}`,
        structured.duration ? `Duration: ${structured.duration}` : '',
        structured.severity ? `Severity: ${structured.severity}` : '',
        structured.associated_symptoms?.length ? `Associated: ${structured.associated_symptoms.join(', ')}` : '',
        structured.medical_history_context ? `Medical History: ${structured.medical_history_context}` : '',
      ].filter(Boolean).join('\n');

      const urgency = redFlag.triggered ? 'EMERGENCY' : 'ROUTINE';

      await supabase.from('triage_reports').insert({
        user_id: user.id,
        initial_symptoms: structured.primary_complaint || utterance,
        urgency,
        specialty_needed: recommendedSpecialty || 'General Physician',
        clinical_summary: summary,
        conditions: [],
        recommendations: redFlag.triggered
          ? ['Call 108 immediately or visit nearest emergency hospital']
          : ['Share this confirmed symptom summary with your doctor during consultation'],
        voice_transcript: history.map(h => `Q: ${h.question} A: ${h.answer}`).join(' | ') || structured.primary_complaint,
        intake_language: language,
        structured_intake: structured,
      });

      await supabase.from('health_timeline').insert({
        patient_id: user.id,
        event: `Voice Symptom Intake: ${(structured.primary_complaint || 'Health Concern').slice(0, 60)}`,
        description: summary + `\nRecommended Specialty: ${recommendedSpecialty || 'General Physician'}`,
        highlight: redFlag.triggered,
        date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
      });

      setConfirmedSaved(true);
      setStep('saved');
      speak('Your symptom summary is confirmed and saved. You can now book a matching doctor.');
    } catch (err) {
      setSaveError(err.message || 'Could not save your symptom intake.');
    } finally {
      setLoading(false);
    }
  }

  function resetAll() {
    setUtterance('');
    setHistory([]);
    setStructured({
      primary_complaint: '',
      duration: '',
      severity: '',
      body_area: '',
      associated_symptoms: [],
      medical_history_context: '',
      additional_context: '',
    });
    setFollowUp('');
    setRedFlag({ triggered: false, reason: '', message: '' });
    setConfirmedSaved(false);
    setStep('speak');
  }

  return (
    <div className="page">
      <div className="container" style={{ maxWidth: 820 }}>
        {/* Header */}
        <div className="page-head animate-up" style={{ marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="section-eyebrow" style={{ marginBottom: 6 }}>Voice Symptom Intake</div>
            <h1 className="page-title" style={{ fontSize: 'clamp(28px, 4vw, 38px)' }}>
              Tell us what is bothering you
            </h1>
            <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginTop: 6 }}>
              {ui.notDiagnosis}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowClassic(true)}>
              Adaptive Quiz View
            </button>
            { (structured.primary_complaint || history.length > 0) && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={resetAll}>
                <RotateCcw size={14} /> Start Over
              </button>
            )}
          </div>
        </div>

        {/* Emergency Red-Flag Alert */}
        {redFlag.triggered && (
          <div role="alert" className="animate-up" style={{
            padding: '18px 20px',
            borderRadius: 16,
            background: '#fef2f2',
            border: '2px solid #dc2626',
            marginBottom: 20,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#b91c1c', fontWeight: 800, fontSize: 16, marginBottom: 6 }}>
              <AlertTriangle size={20} /> {ui.emergencyTitle}
            </div>
            <p style={{ color: '#7f1d1d', fontSize: 14, lineHeight: 1.6, marginBottom: 12 }}>
              {redFlag.message}
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <a href="tel:108" className="btn btn-primary btn-sm" style={{ background: '#dc2626' }}>
                Call 108 Now
              </a>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/care-chain')}>
                <Building2 size={14} /> Nearest Emergency Hospital
              </button>
            </div>
          </div>
        )}

        {/* Follow-Up Question Prompt */}
        {step === 'speak' && followUp && (
          <div className="card animate-up" style={{ marginBottom: 18, borderColor: 'var(--teal)', background: 'var(--teal-soft)' }}>
            <div className="card-body">
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--teal-dark)', marginBottom: 4 }}>
                Quick Follow-Up Question
              </div>
              <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--ink-1)' }}>
                {followUp}
              </div>
            </div>
          </div>
        )}

        {/* Voice Capture Input */}
        {step === 'speak' && (
          <div style={{ marginBottom: 20 }}>
            <VoiceCaptureBar
              contextMode="symptom_intake"
              value={utterance}
              onChange={setUtterance}
              disabled={loading}
              submitLabel={loading ? 'Analyzing…' : followUp ? 'Answer Follow-Up' : 'Capture Symptoms'}
              onSubmit={processSpeech}
              placeholder={`Speak naturally, e.g. "${langMeta.symptomSample}"`}
            />
            {!followUp && (
              <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="quick-reply"
                  onClick={() => { setUtterance(langMeta.symptomSample); processSpeech(langMeta.symptomSample); }}
                >
                  Try example: “{langMeta.symptomSample}”
                </button>
                {structured.primary_complaint && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setStep('confirm')}
                  >
                    Review & Confirm Now →
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Live Structured Extraction & Confirmation Card */}
        {(structured.primary_complaint || step !== 'speak') && (
          <div className="card animate-up" style={{ marginBottom: 20 }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>
                  {step === 'saved' ? 'Confirmed Patient Symptom Record' : 'Please Confirm Captured Details'}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>
                  Edit any field before sharing with a doctor — we never assume unconfirmed medical facts.
                </div>
              </div>
              {recommendedSpecialty && (
                <span className="badge badge-teal">Suggested: {recommendedSpecialty}</span>
              )}
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group">
                <label className="form-label">Primary Complaint</label>
                <input
                  className="form-input"
                  value={structured.primary_complaint}
                  disabled={step === 'saved'}
                  onChange={e => setStructured(s => ({ ...s, primary_complaint: e.target.value }))}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Duration</label>
                  <input
                    className="form-input"
                    placeholder="e.g. 2 days"
                    value={structured.duration}
                    disabled={step === 'saved'}
                    onChange={e => setStructured(s => ({ ...s, duration: e.target.value }))}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Severity</label>
                  <input
                    className="form-input"
                    placeholder="e.g. Moderate or 6/10"
                    value={structured.severity}
                    disabled={step === 'saved'}
                    onChange={e => setStructured(s => ({ ...s, severity: e.target.value }))}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Body Area</label>
                  <input
                    className="form-input"
                    placeholder="e.g. Head, Chest, Abdomen"
                    value={structured.body_area}
                    disabled={step === 'saved'}
                    onChange={e => setStructured(s => ({ ...s, body_area: e.target.value }))}
                  />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Associated Symptoms</label>
                <input
                  className="form-input"
                  value={(structured.associated_symptoms || []).join(', ')}
                  disabled={step === 'saved'}
                  onChange={e => setStructured(s => ({
                    ...s,
                    associated_symptoms: e.target.value.split(',').map(x => x.trim()).filter(Boolean),
                  }))}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Medical History / Additional Context</label>
                <textarea
                  className="form-input"
                  rows={2}
                  value={structured.medical_history_context}
                  disabled={step === 'saved'}
                  onChange={e => setStructured(s => ({ ...s, medical_history_context: e.target.value }))}
                />
              </div>

              {saveError && (
                <div style={{ color: 'var(--red)', fontSize: 13 }}>{saveError}</div>
              )}

              {step === 'confirm' && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', paddingTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={loading || !structured.primary_complaint.trim()}
                    onClick={handleConfirmAndSave}
                  >
                    <ShieldCheck size={16} /> {loading ? 'Saving…' : 'Confirm Details & Save for Doctor'}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setStep('speak')}>
                    Add More by Voice
                  </button>
                </div>
              )}

              {step === 'saved' && confirmedSaved && (
                <div style={{ padding: 14, borderRadius: 12, background: 'var(--emerald-soft)', border: '1px solid #a7f3d0', display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ color: 'var(--emerald)', fontWeight: 700, fontSize: 14 }}>
                    <CheckCircle size={16} style={{ display: 'inline', marginRight: 6, verticalAlign: 'text-bottom' }} />
                    Saved to your health timeline. Ready to consult a doctor?
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => navigate(`/telemedicine?specialty=${encodeURIComponent(recommendedSpecialty || 'General Physician')}`)}
                    >
                      <Stethoscope size={14} /> Book {recommendedSpecialty || 'Doctor'}
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDockOpen(true)}>
                      <Calendar size={14} /> Book by Voice
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/care-chain')}>
                      <Building2 size={14} /> Find Nearby Clinic
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
