/**
 * VoiceCareHub (/voice) — Primary Voice-First Patient Home for India.
 * Designed so elderly patients, regional language speakers, and low-literacy users
 * can speak naturally without navigating complicated menus or typing forms.
 */
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mic, Calendar, Pill, Stethoscope, Building2, Volume2, VolumeX, ArrowRight, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVoice } from '../context/VoiceContext';
import { supabase } from '../lib/supabase';
import VoiceCaptureBar from '../components/VoiceCaptureBar';
import { parseVoiceIntent } from '../services/voiceService';
import { VOICE_LANGUAGES, getLanguageMeta } from '../utils/languages';

export default function VoiceCareHub() {
  const { user } = useAuth();
  const {
    language,
    setLanguage,
    ttsEnabled,
    setTtsEnabled,
    voiceStatus,
    setPendingSymptomText,
    setPendingCompanionQuery,
    setDockOpen,
    speak,
  } = useVoice();
  const navigate = useNavigate();

  const [transcript, setTranscript] = useState('');
  const [routing, setRouting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [bookings, setBookings] = useState([]);
  const [meds, setMeds] = useState([]);

  useEffect(() => {
    if (!user?.id) return;
    Promise.all([
      supabase.from('bookings').select('*').eq('patient_id', user.id).in('status', ['confirmed', 'live-call']).order('created_at', { ascending: false }).limit(3),
      supabase.from('medications').select('name,dose,times').eq('patient_id', user.id).order('created_at', { ascending: false }).limit(4),
    ]).then(([bkRes, medRes]) => {
      setBookings(bkRes.data || []);
      setMeds(medRes.data || []);
    }).catch(() => {});
  }, [user?.id]);

  async function handleVoiceAction(spoken) {
    if (!spoken.trim()) return;
    setRouting(true);
    setFeedback('');
    try {
      const { data: docs } = await supabase.from('doctors').select('id,name,specialty,category,fee,languages,available_slots,online');
      const res = await parseVoiceIntent({
        transcript: spoken.trim(),
        language,
        currentRoute: '/voice',
        doctorsSnapshot: (docs || []).filter(d => Array.isArray(d.available_slots) && d.available_slots.length > 0),
        bookingsSnapshot: bookings,
      });

      if (res.spoken_reply) {
        setFeedback(res.spoken_reply);
        speak(res.spoken_reply);
      }

      if (res.intent === 'SYMPTOM_INTAKE') {
        setPendingSymptomText(res.initial_symptoms || spoken.trim());
        navigate('/symptoms');
      } else if (res.intent === 'NAVIGATE' && res.target_route) {
        navigate(res.target_route);
      } else if (res.intent === 'MEDICAL_QUESTION') {
        setPendingCompanionQuery(res.query || spoken.trim());
        navigate('/companion');
      } else if (['BOOK_APPOINTMENT', 'RESCHEDULE_APPOINTMENT', 'CANCEL_APPOINTMENT'].includes(res.intent)) {
        // Open confirmation dock for explicit user confirmation
        setDockOpen(true);
      }
    } catch {
      setFeedback('Could not route that right now — you can tap any care card below.');
    } finally {
      setRouting(false);
    }
  }

  const langMeta = getLanguageMeta(language);

  return (
    <div className="page">
      <div className="container" style={{ maxWidth: 960 }}>
        {/* Voice-First Welcome Hero */}
        <div className="card animate-up" style={{
          marginBottom: 24,
          background: 'linear-gradient(145deg, rgba(24,126,95,0.08), rgba(11,88,68,0.03))',
          border: '1.5px solid var(--teal-mid)',
        }}>
          <div className="card-body">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
              <div>
                <div className="section-eyebrow" style={{ marginBottom: 6 }}>
                  Voice-First Healthcare · {langMeta.nativeLabel}
                </div>
                <h1 className="page-title" style={{ fontSize: 'clamp(28px, 4vw, 40px)', marginBottom: 6 }}>
                  Namaste, {user?.name?.split(' ')[0] || 'Friend'} — Speak Your Need
                </h1>
                <p style={{ color: 'var(--ink-2)', fontSize: 15, maxWidth: 600 }}>
                  Describe symptoms, book or reschedule a doctor, or check prescriptions using your voice — no typing or menu hunting required.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setTtsEnabled(!ttsEnabled)}
                >
                  {ttsEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
                  {ttsEnabled ? 'Voice On' : 'Voice Off'}
                </button>
              </div>
            </div>

            {/* Language Quick Switcher */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
              {VOICE_LANGUAGES.map(l => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => setLanguage(l.code)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: 99,
                    fontSize: 13,
                    fontWeight: 600,
                    border: language === l.code ? '2px solid var(--teal)' : '1px solid var(--border)',
                    background: language === l.code ? 'var(--teal)' : 'var(--surface)',
                    color: language === l.code ? '#fff' : 'var(--ink-2)',
                  }}
                >
                  {l.nativeLabel}
                </button>
              ))}
            </div>

            <VoiceCaptureBar
              contextMode="navigation"
              value={transcript}
              onChange={setTranscript}
              disabled={routing}
              submitLabel={routing ? 'Routing…' : 'Continue with Voice'}
              onSubmit={handleVoiceAction}
              placeholder={`Try saying: "${langMeta.samplePrompt}"`}
            />

            {feedback && (
              <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: 'var(--teal-soft)', color: 'var(--teal-dark)', fontSize: 13.5, fontWeight: 600 }}>
                {feedback}
              </div>
            )}

            {/* Honest Engine Status Strip */}
            <div style={{ marginTop: 12, fontSize: 12, color: 'var(--ink-3)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <span>• Speech Engine: <strong>{voiceStatus?.wispr_flow_api_configured ? 'Wispr Flow API' : voiceStatus?.groq_whisper_configured ? 'Groq Whisper + Live Speech' : 'Browser Speech + Wispr Flow OS Dictation'}</strong></span>
              <span>• Shortcut: <strong>Alt + V</strong> anywhere</span>
            </div>
          </div>
        </div>

        {/* 4 Primary Voice-Driven Actions */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14, marginBottom: 24 }}>
          {[
            {
              title: 'Voice Symptom Intake',
              desc: 'Explain how you feel in your own words',
              icon: Stethoscope,
              color: '#187E5F',
              action: () => navigate('/symptoms'),
            },
            {
              title: 'Book / Reschedule Doctor',
              desc: 'Speak specialty or day to see real slots',
              icon: Calendar,
              color: '#1d4ed8',
              action: () => setDockOpen(true),
            },
            {
              title: 'My Prescriptions & Meds',
              desc: `${meds.length} active medication(s) tracked`,
              icon: Pill,
              color: '#0891b2',
              action: () => navigate('/medications'),
            },
            {
              title: 'Nearby Hospitals & 108',
              desc: 'Find emergency & PHC facilities near you',
              icon: Building2,
              color: '#dc2626',
              action: () => navigate('/care-chain'),
            },
          ].map(card => {
            const Icon = card.icon;
            return (
              <button
                key={card.title}
                type="button"
                className="card card-hover"
                onClick={card.action}
                style={{ textAlign: 'left', padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <div style={{ width: 40, height: 40, borderRadius: 10, background: `${card.color}18`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon size={20} color={card.color} />
                </div>
                <div style={{ fontWeight: 700, fontSize: 15.5, color: 'var(--ink-1)' }}>{card.title}</div>
                <div style={{ fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>{card.desc}</div>
              </button>
            );
          })}
        </div>

        {/* Live Appointments & Safety Notice */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          <div className="card">
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 700 }}>Upcoming Appointments</div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/telemedicine')}>
                Manage <ArrowRight size={13} />
              </button>
            </div>
            <div className="card-body">
              {bookings.length === 0 ? (
                <div style={{ fontSize: 13.5, color: 'var(--ink-3)' }}>
                  No active bookings yet. Tap <strong>Speak</strong> and say “I need to consult a doctor tomorrow”.
                </div>
              ) : bookings.map(b => (
                <div key={b.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{b.doctor_name}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{b.date} · {b.time}</div>
                  </div>
                  <span className={`badge ${b.status === 'live-call' ? 'badge-green' : 'badge-teal'}`}>{b.status}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card" style={{ borderColor: '#fecaca', background: 'var(--red-soft)' }}>
            <div className="card-body">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#b91c1c', fontWeight: 700, marginBottom: 8 }}>
                <ShieldAlert size={18} /> Emergency Safety (India)
              </div>
              <p style={{ fontSize: 13.5, color: '#7f1d1d', lineHeight: 1.6, marginBottom: 12 }}>
                If you or someone nearby has chest pain, difficulty breathing, sudden weakness, or heavy bleeding, do not wait for an online slot — call <strong>108</strong> immediately.
              </p>
              <a href="tel:108" className="btn btn-primary btn-sm" style={{ background: '#dc2626' }}>
                Call 108 Ambulance
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
