import { apiFetch, API_BASE } from '../config/api.js';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useVoice } from '../context/VoiceContext';
import { supabase } from '../lib/supabase';
import { classifySpeechError } from '../services/voiceService';
import { speakText } from '../utils/languages';

/* ─────────────────────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────────────────────── */
function now() {
  return new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function isDoctorActuallyOnline(doctor) {
  return doctor?.online === true;
}

const INIT_MSG = {
  role: 'assistant',
  text: "Hello. I'm your MedBridge health companion — here to help you understand your symptoms, review medications, or talk through a health concern. What's on your mind today?",
  time: now(),
};

/* ─────────────────────────────────────────────────────────────
   OFFLINE ENGINE (unchanged from original)
───────────────────────────────────────────────────────────── */
const OFFLINE_RESPONSES = {
  headache: "Headaches are one of the most common complaints. Tension headaches feel like a tight band around the head — triggered by stress, poor posture, or screen time. Start with water, rest, and paracetamol. See a doctor if they're frequent, sudden and explosive, or come with fever and stiff neck.",
  fever: "Fever is your immune system at work. For adults, paracetamol (500mg–1g every 6–8 hours) or ibuprofen (400mg every 8 hours with food) helps. Stay hydrated. See a doctor if fever exceeds 39.5°C, lasts more than 5 days, or comes with a rash or severe headache.",
  cold: "The common cold is viral — antibiotics won't help. Warm fluids, honey and ginger tea, steam inhalation, and rest are your best tools. See a doctor if symptoms worsen after day 5 or you develop a high fever or difficulty breathing.",
  cough: "For dry cough: stay hydrated, try honey (clinically shown to reduce cough), steam inhalation. For productive cough: expectorants like guaifenesin help loosen mucus. See a doctor if cough produces blood, lasts more than 3 weeks, or breathing is difficult.",
  stomach: "Location matters: upper central pain often points to gastritis or GERD; lower right could be appendicitis. For mild upset: small light meals, antacids, ORS for diarrhea. Seek care for severe pain, vomiting blood, rigid abdomen, or pain with fever.",
  default: "Tell me your main symptom — what's bothering you the most right now? The more detail you share, the more targeted my response can be. For emergencies, call 108 immediately.",
};

const TRIAGE = {
  emergency: "⚠️ This sounds urgent. Please call 108 or go to your nearest government hospital immediately.",
  doctor_soon: "You should see a doctor within the next 1–2 days. Visit your nearest PHC or government clinic.",
  self_care: "This can usually be managed at home. Watch for worsening symptoms.",
};

const SYMPTOM_TREE = [
  { keywords: ['chest pain','chest tight','heart','palpitat','breathless','cannot breathe'], followup: "Is the pain spreading to your arm or jaw? Are you sweating?", flag: 'emergency', care: "Call 108 now. Chew an aspirin if available." },
  { keywords: ['bleed','blood','hemorrhage','vomit blood'], followup: "How much bleeding? Is it continuous?", flag: 'emergency', care: "Go to emergency immediately." },
  { keywords: ['unconscious','faint','collapse','seizure','stroke','paralysis'], followup: null, flag: 'emergency', care: "Call 108 immediately." },
  { keywords: ['fever','temperature','hot body','bukhar'], followup: "How many days? Above 102°F? Any rash or severe headache?", flag: 'doctor_soon', care: "Paracetamol 500mg every 6 hours. Drink ORS. Go to PHC if fever lasts more than 3 days." },
  { keywords: ['diarrhea','loose motion','watery stool'], followup: "Any blood in stool? How many times today?", flag: 'doctor_soon', care: "Start ORS immediately. Go to PHC if no improvement in 24 hours." },
  { keywords: ['headache','sir dard','head pain','migraine'], followup: "Sudden and very severe, or dull and ongoing? Any fever or stiff neck?", flag: 'self_care', care: "Rest in a dark quiet room. Drink water. Paracetamol if needed." },
  { keywords: ['cough','khansi','cold','running nose','sore throat'], followup: "How many days? Any blood in cough?", flag: 'self_care', care: "Warm fluids, honey, steam inhalation. Go to PHC if cough lasts more than 2 weeks." },
];

let offlineState = { lastSymptom: null, askedFollowup: false };

function getOfflineResponse(text, history = [], responseLang = 'en', voiceLang = 'en-IN') {
  function formatReply(reply) {
    if (!responseLang || responseLang === 'en') return reply;
    if (responseLang === 'match') return `(Return language: ${voiceLang}) ${reply}`;
    return `(${responseLang}) ${reply}`;
  }

  const low = text.toLowerCase();
  const lastBotMsg = history.filter(m => m.role === 'assistant').slice(-1)[0]?.text || '';
  const isFollowup = lastBotMsg.includes('?') && offlineState.askedFollowup;
  if (isFollowup && offlineState.lastSymptom) {
    const sym = offlineState.lastSymptom;
    offlineState.askedFollowup = false;
    return formatReply(`${TRIAGE[sym.flag]} ${sym.care}`);
  }
  for (const sym of SYMPTOM_TREE) {
    if (sym.keywords.some(k => low.includes(k))) {
      offlineState.lastSymptom = sym;
      if (sym.flag === 'emergency') return formatReply(`${TRIAGE.emergency} ${sym.care}`);
      if (sym.followup) { offlineState.askedFollowup = true; return formatReply(sym.followup); }
      return formatReply(`${TRIAGE[sym.flag]} ${sym.care}`);
    }
  }
  return formatReply(OFFLINE_RESPONSES.default);
}

/* ─────────────────────────────────────────────────────────────
   SUPABASE HELPERS
───────────────────────────────────────────────────────────── */
async function saveSessionToSupabase(userId, sessionId, sessionName, messages) {
  if (!userId) return;
  await supabase.from('companion_sessions').upsert({
    id: String(sessionId),
    user_id: userId,
    name: sessionName,
    messages,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' });
}

function loadSessions() {
  return [{ id: String(Date.now()), name: 'Session 1', pinned: false, messages: [INIT_MSG] }];
}

async function loadSessionsFromSupabase(userId) {
  if (!userId) return null;
  try {
    const { data } = await supabase
      .from('companion_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(20);
    if (data && data.length > 0) {
      return data.map(s => ({
        id: s.id,
        name: s.name,
        pinned: s.pinned || false,
        messages: Array.isArray(s.messages) ? s.messages : [INIT_MSG],
      }));
    }
  } catch {}
  return null;
}

/* ─────────────────────────────────────────────────────────────
   MED INTERACTION CHECKER (client-side heuristic, fast)
   Real clinical value — flags common dangerous pairs
───────────────────────────────────────────────────────────── */
const KNOWN_INTERACTIONS = [
  { drugs: ['warfarin', 'aspirin'],       severity: 'high',   msg: 'Warfarin + Aspirin — increased bleeding risk. Avoid unless doctor-approved.' },
  { drugs: ['warfarin', 'ibuprofen'],     severity: 'high',   msg: 'Warfarin + Ibuprofen — increased bleeding risk. Use paracetamol instead.' },
  { drugs: ['metformin', 'alcohol'],      severity: 'medium', msg: 'Metformin + Alcohol — raises risk of lactic acidosis. Limit alcohol.' },
  { drugs: ['ssri', 'tramadol'],          severity: 'high',   msg: 'SSRIs + Tramadol — risk of serotonin syndrome. Consult your doctor.' },
  { drugs: ['lisinopril', 'potassium'],   severity: 'medium', msg: 'ACE inhibitor + Potassium supplements — risk of hyperkalemia.' },
  { drugs: ['levothyroxine', 'calcium'],  severity: 'low',    msg: 'Levothyroxine + Calcium — calcium reduces absorption. Take 4 hours apart.' },
  { drugs: ['ciprofloxacin', 'antacid'],  severity: 'low',    msg: 'Ciprofloxacin + Antacids — antacids reduce antibiotic absorption. Take 2 hours apart.' },
  { drugs: ['digoxin', 'amiodarone'],     severity: 'high',   msg: 'Digoxin + Amiodarone — increased digoxin toxicity risk. Needs dose adjustment.' },
  { drugs: ['sildenafil', 'nitrate'],     severity: 'high',   msg: 'Sildenafil + Nitrates — severe blood pressure drop. Never combine.' },
  { drugs: ['clopidogrel', 'omeprazole'], severity: 'medium', msg: 'Clopidogrel + Omeprazole — omeprazole may reduce clopidogrel effectiveness.' },
];

function checkDrugInteractions(mentionedDrug, savedMeds = []) {
  if (!mentionedDrug || !savedMeds.length) return null;
  const mentioned = mentionedDrug.toLowerCase();
  const saved = savedMeds.map(m => m.toLowerCase());
  const warnings = [];
  for (const pair of KNOWN_INTERACTIONS) {
    const hasMentioned = pair.drugs.some(d => mentioned.includes(d) || d.includes(mentioned));
    if (!hasMentioned) continue;
    const otherDrug = pair.drugs.find(d => !mentioned.includes(d) && !d.includes(mentioned));
    if (otherDrug && saved.some(s => s.includes(otherDrug) || otherDrug.includes(s))) {
      warnings.push(pair);
    }
  }
  return warnings.length ? warnings : null;
}

function extractDrugName(text) {
  const drugs = [
    'warfarin','aspirin','ibuprofen','paracetamol','metformin','tramadol','lisinopril',
    'levothyroxine','ciprofloxacin','antacid','digoxin','amiodarone','sildenafil',
    'clopidogrel','omeprazole','ssri','fluoxetine','escitalopram','atorvastatin',
    'amlodipine','losartan','telmisartan','metoprolol','insulin','glipizide',
  ];
  const low = text.toLowerCase();
  return drugs.find(d => low.includes(d)) || null;
}

/* ─────────────────────────────────────────────────────────────
   FOLLOW-UP NUDGE ENGINE
───────────────────────────────────────────────────────────── */
function extractSymptomForNudge(text) {
  const patterns = [
    { re: /headache\s+(?:for\s+)?(\d+)\s*days?/i,      symptom: 'headache' },
    { re: /fever\s+(?:for\s+)?(\d+)\s*days?/i,          symptom: 'fever' },
    { re: /cough\s+(?:for\s+)?(\d+)\s*days?/i,          symptom: 'cough' },
    { re: /(?:stomach|back|chest)\s+pain/i,              symptom: 'pain' },
    { re: /(?:vomiting|nausea)\s+(?:for\s+)?(\d+)/i,    symptom: 'nausea' },
    { re: /rash\s+(?:for\s+)?(\d+)/i,                   symptom: 'rash' },
  ];
  for (const { re, symptom } of patterns) {
    if (re.test(text)) return symptom;
  }
  return null;
}

async function saveSymptomEvent(userId, symptom, notes) {
  if (!userId || !symptom) return;
  try {
    await supabase.from('symptom_events').insert({
      user_id: userId, symptom, notes, severity: null,
      session_date: new Date().toISOString().split('T')[0],
    });
  } catch {}
}

async function getPendingNudges(userId) {
  if (!userId) return [];
  try {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const { data } = await supabase
      .from('symptom_events')
      .select('*')
      .eq('user_id', userId)
      .eq('resolved', false)
      .eq('nudge_sent', false)
      .lt('created_at', yesterday.toISOString())
      .limit(3);
    return data || [];
  } catch { return []; }
}

async function markNudgeSent(eventId) {
  try {
    await supabase.from('symptom_events').update({ nudge_sent: true }).eq('id', eventId);
  } catch {}
}

/* ─────────────────────────────────────────────────────────────
   VOICE INPUT BUTTON
───────────────────────────────────────────────────────────── */
function VoiceButton({ onTranscript, onSpeechError, disabled, lang }) {
  const [listening, setListening] = useState(false);
  const recogRef = useRef(null);
  const supported = typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  function toggle() {
    if (!supported) return;
    if (listening) {
      recogRef.current?.stop();
      setListening(false);
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recog = new SpeechRecognition();
    recog.lang = lang || 'en-IN';
    recog.interimResults = false;
    recog.maxAlternatives = 1;
    recog.onresult = e => {
      const transcript = e.results[0][0].transcript;
      onTranscript(transcript);
      setListening(false);
    };
    recog.onerror = e => {
      setListening(false);
      if (e?.error && e.error !== 'aborted') {
        onSpeechError?.(classifySpeechError(e.error));
      }
    };
    recog.onend = () => setListening(false);
    recogRef.current = recog;
    recog.start();
    setListening(true);
  }

  if (!supported) return null;

  return (
    <button
      className={`voice-btn${listening ? ' listening' : ''}`}
      onClick={toggle}
      disabled={disabled}
      title={listening ? 'Tap to stop' : 'Speak your symptom'}
      type="button"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      {listening ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
          <rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor"/>
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18">
          <path d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3z" strokeLinecap="round"/>
          <path d="M19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" strokeLinecap="round"/>
        </svg>
      )}
    </button>
  );
}

/* ─────────────────────────────────────────────────────────────
   INTERACTION WARNING BANNER
───────────────────────────────────────────────────────────── */
function InteractionWarning({ warnings, onDismiss }) {
  if (!warnings || warnings.length === 0) return null;
  const colors = { high: { bg: '#fee2e2', border: '#fca5a5', text: '#991b1b', icon: '🚨' }, medium: { bg: '#fef3c7', border: '#fcd34d', text: '#92400e', icon: '⚠️' }, low: { bg: '#dbeafe', border: '#93c5fd', text: '#1e40af', icon: 'ℹ️' } };
  const topSev = warnings.find(w => w.severity === 'high') || warnings[0];
  const c = colors[topSev.severity];
  return (
    <div className="interaction-warning" style={{ background: c.bg, borderColor: c.border, color: c.text }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>{c.icon} Medication Interaction Alert</div>
      {warnings.map((w, i) => <div key={i} style={{ fontSize: 13, marginBottom: 3 }}>• {w.msg}</div>)}
      <div style={{ marginTop: 8, fontSize: 12, opacity: 0.8 }}>This is a general alert — always confirm with your pharmacist or doctor.</div>
      <button onClick={onDismiss} style={{ marginTop: 8, background: 'none', border: `1px solid ${c.border}`, borderRadius: 6, padding: '4px 12px', cursor: 'pointer', color: c.text, fontSize: 12 }}>Dismiss</button>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   NUDGE BANNER
───────────────────────────────────────────────────────────── */
function NudgeBanner({ nudges, onReply, onDismiss }) {
  if (!nudges || nudges.length === 0) return null;
  const n = nudges[0];
  return (
    <div className="nudge-banner">
      <div className="nudge-icon">💊</div>
      <div className="nudge-body">
        <div className="nudge-title">How are you doing?</div>
        <div className="nudge-text">You mentioned <strong>{n.symptom}</strong> recently. Has it resolved?</div>
      </div>
      <div className="nudge-actions">
        <button className="btn btn-primary btn-sm" onClick={() => onReply(n)}>Update</button>
        <button className="btn btn-secondary btn-sm" onClick={() => onDismiss(n.id)}>Dismiss</button>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   QUICK REPLIES
───────────────────────────────────────────────────────────── */
const QUICK_REPLIES = [
  'I have a headache', 'Feeling feverish', 'Stomach pain',
  'Trouble sleeping', 'Feeling anxious', 'Check my medications',
];

const LANG_OPTIONS = [
  { code: 'en-IN', label: 'English (India)', short: 'English' },
  { code: 'hi-IN', label: 'Hindi', short: 'Hindi' },
  { code: 'kn-IN', label: 'Kannada', short: 'Kannada' },
  { code: 'ta-IN', label: 'Tamil', short: 'Tamil' },
  { code: 'te-IN', label: 'Telugu', short: 'Telugu' },
  { code: 'ml-IN', label: 'Malayalam', short: 'Malayalam' },
  { code: 'mr-IN', label: 'Marathi', short: 'Marathi' },
];

/* ─────────────────────────────────────────────────────────────
   MAIN COMPONENT
───────────────────────────────────────────────────────────── */
export default function HealthCompanion() {
  const { user } = useAuth();
  const { language, setLanguage, ttsEnabled, pendingCompanionQuery, setPendingCompanionQuery } = useVoice() || {};
  const userId = user?.id || null;

  // Sessions state
  const [sessions, setSessions] = useState(loadSessions);
  const [activeId, setActiveId] = useState(() => loadSessions()[0].id);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);

  // UI state
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [backendAvailable, setBackendAvailable] = useState(null);
  const endRef = useRef(null);

  // Enriched user context
  const [userContext, setUserContext] = useState('');

  // Saved meds list for interaction check
  const [savedMeds, setSavedMeds] = useState([]);

  // Interaction warning
  const [interactionWarnings, setInteractionWarnings] = useState(null);

  // Nudges
  const [nudges, setNudges] = useState([]);
  const [dismissedNudges, setDismissedNudges] = useState(new Set());

  const [pendingBooking, setPendingBooking] = useState(null);
  // Voice / response language preferences
  const [voiceLang, setVoiceLang] = useState(language || 'en-IN');
  const [responseLang, setResponseLang] = useState((language && language !== 'en-IN') ? 'match' : 'en'); // 'en' or 'match'

  useEffect(() => {
    if (language) {
      setVoiceLang(language);
      if (language !== 'en-IN') setResponseLang('match');
    }
  }, [language]);

  /* ── Load sessions from Supabase — runs on mount and on userId becoming available ── */
  useEffect(() => {
    if (!userId) return;
    async function loadFromSupabase() {
      try {
        const { data, error } = await supabase
          .from('companion_sessions')
          .select('*')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(20);
        if (error) throw error;
        if (data && data.length > 0) {
          const loaded = data.map(s => ({
            id: s.id,
            name: s.name,
            pinned: s.pinned || false,
            messages: Array.isArray(s.messages) && s.messages.length > 0
              ? s.messages
              : [INIT_MSG],
          }));
          setSessions(loaded);
          setActiveId(loaded[0].id);
        } else {
          // No sessions in DB yet — persist the default local one
          const defaultSession = loadSessions()[0];
          await saveSessionToSupabase(userId, defaultSession.id, defaultSession.name, defaultSession.messages);
        }
      } catch {}
      setSessionsLoaded(true);
    }
    loadFromSupabase();
  }, [userId]);

  /* ── Re-sync sessions when user returns to the tab ── */
  useEffect(() => {
    if (!userId) return;
    async function resync() {
      if (document.visibilityState !== 'visible') return;
      try {
        const { data } = await supabase
          .from('companion_sessions')
          .select('*')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(20);
        if (data && data.length > 0) {
          const loaded = data.map(s => ({
            id: s.id,
            name: s.name,
            pinned: s.pinned || false,
            messages: Array.isArray(s.messages) && s.messages.length > 0
              ? s.messages
              : [INIT_MSG],
          }));
          setSessions(loaded);
          // Keep active session — only update activeId if current one no longer exists
          setActiveId(prev => loaded.find(s => s.id === prev) ? prev : loaded[0].id);
        }
      } catch {}
    }
    document.addEventListener('visibilitychange', resync);
    return () => document.removeEventListener('visibilitychange', resync);
  }, [userId]);

  /* ── Load user context (meds, appointments, timeline, mood) ── */
  useEffect(() => {
    if (!userId) return;
    async function fetchContext() {
      try {
        const [medsRes, bookingsRes, timelineRes, doctorsRes, moodRes, diagRes, triageRes] = await Promise.all([
          supabase.from('medications').select('name,dose,times,type').eq('patient_id', userId).order('created_at', { ascending: false }).limit(10),
          supabase.from('bookings').select('doctor_name,date,time,status,reason').eq('patient_id', userId).order('created_at', { ascending: false }).limit(5),
          supabase.from('health_timeline').select('event,description,date').eq('patient_id', userId).order('created_at', { ascending: false }).limit(5),
          supabase.from('doctors').select('name,specialty,fee,online,last_seen_at,available_slots').eq('online', true).limit(10),
          supabase.from('mood_logs').select('val,label,note,phq2_score,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(7),
          supabase.from('diagnostic_scans').select('scan_type,result,urgency,confidence,scanned_at').eq('user_id', userId).order('scanned_at', { ascending: false }).limit(10),
          supabase.from('triage_reports').select('initial_symptoms,urgency,specialty_needed,clinical_summary,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(5),
        ]);
        const meds     = medsRes.data     || [];
        const bookings = bookingsRes.data || [];
        const timeline = timelineRes.data || [];
        const doctors  = (doctorsRes.data || []).filter(isDoctorActuallyOnline);
        const moodLogs = (moodRes.data    || []).reverse();
        const diagScans = diagRes.data   || [];
        const triages   = triageRes.data || []; // oldest first
        setSavedMeds(meds.map(m => m.name));

        // ── Mood context summary for companion ──────────────────────────────
        let moodCtx = '';
        if (moodLogs.length > 0) {
          const lastMood  = moodLogs[moodLogs.length - 1];
          const moodVals  = moodLogs.map(l => l.val);
          const avgMood   = (moodVals.reduce((a,b) => a+b, 0) / moodVals.length).toFixed(1);
          const recentLow = moodLogs.slice(-3).every(l => l.val <= 2);
          const latestPHQ2 = [...moodLogs].reverse().find(l => l.phq2_score !== null)?.phq2_score ?? null;

          const moodTrend = moodVals.length >= 3
            ? (moodVals.slice(-3).reduce((a,b)=>a+b,0)/3 > parseFloat(avgMood) ? 'improving'
              : moodVals.slice(-3).reduce((a,b)=>a+b,0)/3 < parseFloat(avgMood) ? 'declining' : 'stable')
            : 'stable';

          moodCtx = [
            `Recent mood: last entry was "${lastMood.label}" (${lastMood.val}/5) on ${new Date(lastMood.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}.`,
            `7-day average mood score: ${avgMood}/5. Trend: ${moodTrend}.`,
            recentLow ? `IMPORTANT: User has logged low or bad mood for 3+ consecutive entries — be especially attentive, warm, and check in on how they are feeling before jumping to medical topics.` : '',
            latestPHQ2 !== null ? `Latest PHQ-2 score: ${latestPHQ2}/6${latestPHQ2 >= 3 ? ' (positive screen for depression — handle with care and empathy)' : ' (within normal range)'}.` : '',
            lastMood.note ? `Last mood note from user: "${lastMood.note}"` : '',
          ].filter(Boolean).join(' ');
        }

        const ctx = [
          user?.name ? `Patient: ${user.name}` : '',
          meds.length ? `Current medications: ${meds.map(m => `${m.name} ${m.dose}`).join('; ')}` : 'No medications on record.',
          bookings.length ? `Recent appointments: ${bookings.map(b => `${b.doctor_name} on ${b.date} — ${b.status}`).join('; ')}` : '',
          timeline.length ? `Health history: ${timeline.map(t => `${t.date}: ${t.event}`).join('; ')}` : '',
          doctors.length ? `Available doctors: ${doctors.map(d => `${d.name} (${d.specialty}, ${d.fee})`).join('; ')}` : '',
          moodCtx,
          diagScans.length ? `Recent diagnostics: ${diagScans.map(s => `[${s.urgency || s.result?.urgency || 'info'}] ${s.scan_type} — ${s.result?.observed_pattern || ''}, top match: ${s.result?.differential?.[0]?.condition || 'n/a'} (${s.result?.differential?.[0]?.likelihood_pct || 0}% likelihood), advice: ${s.result?.recommendation || ''}`).join('; ')}` : '',
          triages.length ? `Recent triage sessions: ${triages.map(t => `symptoms: ${t.initial_symptoms}, urgency: ${t.urgency}, needs: ${t.specialty_needed}`).join('; ')}` : '',
        ].filter(Boolean).join('\n');
        setUserContext(ctx);
      } catch {}
    }
    fetchContext();
  }, [userId, user?.name]);

  /* ── Load pending nudges ── */
  useEffect(() => {
    if (!userId) return;
    getPendingNudges(userId).then(n => setNudges(n));
  }, [userId]);

  /* ── Check backend status ── */
  useEffect(() => {
    apiFetch('/api/companion/status').then(r => r.json())
      .then(d => setBackendAvailable(d.api_key_set === true))
      .catch(() => setBackendAvailable(false));
  }, []);

  useEffect(() => {
    if (pendingCompanionQuery && sessionsLoaded) {
      const q = pendingCompanionQuery;
      setPendingCompanionQuery('');
      sendMessage(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCompanionQuery, sessionsLoaded]);

  /* ── Auto scroll ── */
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessions, activeId]);

  const activeSession = sessions.find(s => s.id === activeId) || sessions[0];
  const messages = activeSession?.messages || [INIT_MSG];
  const showQuick = messages.length <= 1;

  function updateMessages(newMsgs) {
    setSessions(prev => {
      const updated = prev.map(s => s.id === activeId ? { ...s, messages: newMsgs } : s);
      const active = updated.find(s => s.id === activeId);
      if (active && userId) {
        // Fire upsert immediately — don't wait, but ensure it's called outside the render cycle
        setTimeout(() => saveSessionToSupabase(userId, active.id, active.name, newMsgs), 0);
      }
      return updated;
    });
  }

  /* ── Handle nudge reply ── */
  async function handleNudgeReply(nudge) {
    setNudges(prev => prev.filter(n => n.id !== nudge.id));
    await markNudgeSent(nudge.id);
    const prompt = `How is your ${nudge.symptom} now? Is it better, the same, or worse?`;
    updateMessages([...messages, { role: 'assistant', text: prompt, time: now() }]);
  }

  async function dismissNudge(nudgeId) {
    await markNudgeSent(nudgeId);
    setNudges(prev => prev.filter(n => n.id !== nudgeId));
  }

  /* ── Send message ── */
async function executeCompanionAction(text) {
    // Fetch live data from Supabase to inject as structured context into the AI prompt
    // No keyword matching — the AI handles all natural language intent
    try {
      const [docsRes, bookingsRes] = await Promise.all([
        supabase.from('doctors').select('id, name, specialty, fee, online, last_seen_at, available_slots, busy'),
        userId
          ? supabase.from('bookings').select('id, doctor_name, doctor_id, date, time, status, patient_id')
              .eq('patient_id', userId)
              .not('status', 'eq', 'completed')
              .order('created_at', { ascending: false })
              .limit(5)
          : Promise.resolve({ data: [] }),
      ]);

      const doctors = (docsRes.data || []).map(d => ({ ...d, online: isDoctorActuallyOnline(d) }));
      const activeBookings = bookingsRes.data || [];

      // Build a rich action context string for the AI
      const doctorList = doctors.length
        ? doctors.map(d =>
            `- ${d.name} (${d.specialty}, ${d.fee}, ${d.online ? 'online now' : 'offline'}, slots: ${(d.available_slots || []).join(', ') || 'none'}, id: ${d.id})`
          ).join('\n')
        : 'No doctors registered yet.';

      const bookingList = activeBookings.length
        ? activeBookings.map(b =>
            `- ${b.doctor_name} on ${b.date} at ${b.time} [${b.status}] (booking_id: ${b.id}, doctor_id: ${b.doctor_id})`
          ).join('\n')
        : 'No active bookings.';

      // Inject this as system-level action context — return it so sendMessage appends it to userContext
      return {
        type: 'action_context',
        doctorList,
        bookingList,
        doctors,
        activeBookings,
      };
    } catch {
      return null;
    }
  }

  async function performBooking(doctorId, slot, date) {
    if (!userId) return 'You need to be logged in to book an appointment.';

    // Fetch doctor
    const { data: doc, error: docErr } = await supabase
      .from('doctors').select('*').eq('id', doctorId).single();
    if (docErr || !doc) return 'Could not find that doctor — please try again.';

    const bookingDate = date || new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    const bookingSlot = slot || (doc.available_slots?.[0] || '10:00 AM');

    // Check: does this patient already have an active booking with this doctor?
    const { data: myExisting } = await supabase.from('bookings').select('id, date, time')
      .eq('patient_id', userId).eq('doctor_id', doctorId)
      .in('status', ['confirmed', 'live-call']).limit(1);
    if (myExisting && myExisting.length > 0) {
      return `You already have an active booking with ${doc.name} on ${myExisting[0].date} at ${myExisting[0].time}. Head to the Consult tab to manage it, or ask me to cancel it first.`;
    }

    // Check: is this specific slot already taken by someone else?
    const { data: slotConflict } = await supabase.from('bookings').select('id, patient_name')
      .eq('doctor_id', doctorId).eq('date', bookingDate).eq('time', bookingSlot)
      .in('status', ['confirmed', 'live-call']).limit(1);
    if (slotConflict && slotConflict.length > 0) {
      // Fetch all available slots for this doctor to suggest alternatives
      const { data: allSlots } = await supabase.from('bookings').select('time')
        .eq('doctor_id', doctorId).eq('date', bookingDate)
        .in('status', ['confirmed', 'live-call']);
      const takenSlots = new Set((allSlots || []).map(b => b.time));
      const freeSlots = (doc.available_slots || []).filter(s => !takenSlots.has(s));
      if (freeSlots.length > 0) {
        return `__SLOT_TAKEN__:${bookingDate}:${bookingSlot}:${freeSlots.join(',')}`;
      }
      return `__SLOT_TAKEN_FULL__:${bookingDate}:${doc.name}`;
    }

    // Insert booking
    const { error: insertErr } = await supabase.from('bookings').insert({
      doctor_id: doctorId,
      patient_id: userId,
      doctor_name: doc.name,
      patient_name: user?.name || 'Patient',
      date: bookingDate,
      time: bookingSlot,
      reason: 'Booked via Health Companion',
      report: '',
      status: 'confirmed',
    });

    if (insertErr) {
      // Catch trigger-raised slot conflict too
      if (insertErr.message?.includes('SLOT_TAKEN')) {
        return `That slot was just taken by another patient. Please choose a different time with ${doc.name}.`;
      }
      return `Booking failed: ${insertErr.message}`;
    }

    // Write to health timeline
    await supabase.from('health_timeline').insert({
      patient_id: userId,
      event: `Appointment booked with ${doc.name}`,
      description: `Doctor: ${doc.name} (${doc.specialty})\nSlot: ${bookingDate} at ${bookingSlot}\nBooked via Health Companion`,
      highlight: false,
      date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
    });

    return `__BOOKING_CONFIRMED__:${doc.name}:${bookingDate}:${bookingSlot}`;
  }

  async function performCancellation(bookingId) {
    if (!userId || !bookingId) return null;
    const { data: bk } = await supabase.from('bookings').select('*').eq('id', bookingId).single();
    if (!bk) return null;
    await supabase.from('chat_messages').delete().eq('booking_id', bookingId);
    await supabase.from('bookings').delete().eq('id', bookingId);
    return `__CANCEL_CONFIRMED__:${bk.doctor_name}:${bk.date}:${bk.time}`;
  }
async function sendMessage(text) {
    if (!text.trim() || loading) return;

    // Drug interaction check
    const mentionedDrug = extractDrugName(text);
    if (mentionedDrug && savedMeds.length) {
      const warnings = checkDrugInteractions(mentionedDrug, savedMeds);
      if (warnings) setInteractionWarnings(warnings);
    }

    // Symptom tracking for follow-up nudge
    const symptom = extractSymptomForNudge(text);
    if (symptom && userId) saveSymptomEvent(userId, symptom, text);

    const userMsg = { role: 'user', text: text.trim(), time: now() };
    const updated = [...messages, userMsg];
    updateMessages(updated);
    setInput('');
    setLoading(true);
    setError('');

    try {
      // Fetch live doctor/booking context from Supabase
      const actionCtx = await executeCompanionAction(text.trim());

      // Build enriched context with live data
      let enrichedContext = userContext;
      if (actionCtx && actionCtx.type === 'action_context') {
        const today = new Date();
        const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
        const tomorrowStr = tomorrow.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
        const todayStr = today.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

        enrichedContext += `\n\n--- LIVE SYSTEM DATA ---
Today is ${todayStr}. Tomorrow is ${tomorrowStr}.

Registered doctors (use EXACT id values):
${actionCtx.doctorList}

User's active bookings:
${actionCtx.bookingList}

--- BOOKING RULES — READ CAREFULLY ---
You are a medical receptionist AI with the ability to DIRECTLY book appointments. Do NOT tell the user to go to another tab. Do NOT say "I can help you book". JUST BOOK IT.

WHEN the user asks to book an appointment (any phrasing like "book", "schedule", "make an appointment", "tomo", "tomorrow", "5pm", etc):
1. Pick the correct doctor from the list above using their EXACT id
2. Match the time slot exactly as listed in their slots (e.g. "5:00 PM" not "5pm")
3. Resolve date references: "tomo" or "tomorrow" = ${tomorrowStr}, "today" = ${todayStr}
4. Write your friendly confirmation message first
5. On the LAST LINE of your response, append EXACTLY this (no spaces, no extra text around it):
ACTION:BOOK:{"doctorId":"EXACT_ID_HERE","slot":"EXACT_SLOT_HERE","date":"EXACT_DATE_HERE"}

Example of correct last line:
ACTION:BOOK:{"doctorId":"141d15eb-45a6-49ac-ad96-1c721a632535","slot":"5:00 PM","date":"${tomorrowStr}"}

WHEN the user asks to cancel a booking, append on last line:
ACTION:CANCEL:{"bookingId":"EXACT_BOOKING_ID_HERE"}

NEVER tell the user to go to the Consult tab to book. NEVER say you cannot book directly. You CAN and MUST book directly using the action tag above.`;
      }

      if (backendAvailable) {
        const history = updated.slice(-12).map(m => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.text,
        }));
        const res = await apiFetch('/api/companion/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: history,
            user_context: enrichedContext,
            voice_lang: voiceLang,
            response_lang: responseLang,
          }),
        });
        if (!res.ok) throw new Error('Backend error');
        const data = await res.json();
        let rawReply = data.reply || data.response || '';
        if (rawReply && typeof rawReply === 'object' && rawReply.en) rawReply = rawReply.en;
        rawReply = String(rawReply || '');
        console.log('RAW AI REPLY:', rawReply);

        // Parse action blocks the AI may have appended
        let displayReply = rawReply;
        let actionPerformed = null;

        const bookMatch = rawReply.match(/ACTION:BOOK:(\{[\s\S]*?\})/);
        const cancelMatch = rawReply.match(/ACTION:CANCEL:(\{[\s\S]*?\})/);

        if (bookMatch) {
          displayReply = rawReply.replace(/ACTION:BOOK:\{[\s\S]*?\}/, '').trim();
          try {
            const parsed = JSON.parse(bookMatch[1]);
            actionPerformed = await performBooking(parsed.doctorId, parsed.slot, parsed.date);
          } catch (e) {
            actionPerformed = `Booking could not be completed: ${e.message}`;
          }
        } else if (cancelMatch) {
          displayReply = rawReply.replace(/ACTION:CANCEL:\{[\s\S]*?\}/, '').trim();
          try {
            const parsed = JSON.parse(cancelMatch[1]);
            actionPerformed = await performCancellation(parsed.bookingId);
          } catch (e) {
            actionPerformed = `Cancellation failed: ${e.message}`;
          }
        }

        // Build final reply text
        let finalText = displayReply;
        if (actionPerformed) {
          if (actionPerformed.startsWith('__BOOKING_CONFIRMED__:')) {
            const parts = actionPerformed.split(':');
            const dName = parts[1], dDate = parts[2], dSlot = parts[3];
            finalText = (displayReply ? displayReply + '\n\n' : '') +
              `✅ Booked! Your appointment with ${dName} is confirmed for ${dDate} at ${dSlot}. You'll find it in the Consult tab.`;
          } else if (actionPerformed.startsWith('__CANCEL_CONFIRMED__:')) {
            const parts = actionPerformed.split(':');
            const dName = parts[1], dDate = parts[2], dSlot = parts[3];
            finalText = (displayReply ? displayReply + '\n\n' : '') +
              `✅ Done — cancelled your appointment with ${dName} on ${dDate} at ${dSlot}.`;
          } else if (actionPerformed.startsWith('__SLOT_TAKEN__:')) {
            // Format: __SLOT_TAKEN__:date:slot:free1,free2,...
            const [, takenDate, takenSlot, freeSlotsCsv] = actionPerformed.split(':');
            const freeSlots = freeSlotsCsv ? freeSlotsCsv.split(',') : [];
            finalText = (displayReply ? displayReply + '\n\n' : '') +
              `⚠️ Sorry, the ${takenSlot} slot on ${takenDate} is already taken by another patient.\n\n` +
              (freeSlots.length > 0
                ? `These slots are still available on ${takenDate}:\n${freeSlots.map(s => `• ${s}`).join('\n')}\n\nWhich one works for you?`
                : 'No other slots are available on that date. Would you like to try a different day?');
          } else if (actionPerformed.startsWith('__SLOT_TAKEN_FULL__:')) {
            const [, takenDate, dName] = actionPerformed.split(':');
            finalText = (displayReply ? displayReply + '\n\n' : '') +
              `⚠️ ${dName} is fully booked on ${takenDate} — all slots are taken. Would you like to try a different date or a different doctor?`;
          } else {
            finalText = (displayReply ? displayReply + '\n\n' : '') + actionPerformed;
          }
        }

        const assistantMsg = {
          role: 'assistant',
          text: finalText || getOfflineResponse(text, updated, responseLang, voiceLang),
          translation: data.reply_translated || data.translation || null,
          time: now(),
        };
        updateMessages([...updated, assistantMsg]);
        if (ttsEnabled) speakText(assistantMsg.text, responseLang === 'match' ? voiceLang : 'en-IN', true);
      } else {
        await new Promise(r => setTimeout(r, 700 + Math.random() * 500));
        const offlineReply = getOfflineResponse(text, updated, responseLang, voiceLang);
        updateMessages([...updated, {
          role: 'assistant',
          text: typeof offlineReply === 'object' ? offlineReply.en : String(offlineReply),
          translation: typeof offlineReply === 'object' ? (offlineReply.trans || null) : null,
          time: now(),
        }]);
        if (backendAvailable === false)
          setError('Offline mode — start the backend with your GROQ_API_KEY for AI responses.');
      }
    } catch {
      setBackendAvailable(false);
      await new Promise(r => setTimeout(r, 400));
      const offlineReply2 = getOfflineResponse(text, updated, responseLang, voiceLang);
      updateMessages([...updated, {
        role: 'assistant',
        text: typeof offlineReply2 === 'object' ? offlineReply2.en : String(offlineReply2),
        translation: typeof offlineReply2 === 'object' ? (offlineReply2.trans || null) : null,
        time: now(),
      }]);
      setError('Backend unreachable — using offline responses.');
    } finally {
      setLoading(false);
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input); }
  }

  function newSession() {
    const id = String(Date.now());
    const session = { id, name: `Session ${sessions.length + 1}`, pinned: false, messages: [{ ...INIT_MSG, time: now() }] };
    setSessions(prev => {
      if (userId) saveSessionToSupabase(userId, id, session.name, session.messages);
      return [...prev, session];
    });
    setActiveId(id);
    setInput('');
    setError('');
  }

  function deleteSession(id) {
    if (userId) supabase.from('companion_sessions').delete().eq('id', String(id)).then(() => {});
    setSessions(prev => {
      const updated = prev.filter(s => s.id !== id);
      if (updated.length === 0) {
        const fresh = [{ id: String(Date.now()), name: 'Session 1', pinned: false, messages: [{ ...INIT_MSG, time: now() }] }];
        if (userId) saveSessionToSupabase(userId, fresh[0].id, fresh[0].name, fresh[0].messages);
        setActiveId(fresh[0].id);
        return fresh;
      }
      if (id === activeId) setActiveId(updated[updated.length - 1].id);
      return updated;
    });
  }

  function pinSession(id) {
    setSessions(prev => {
      const updated = prev.map(s => s.id === id ? { ...s, pinned: !s.pinned } : s);
      const toggled = updated.find(s => s.id === id);
      if (toggled && userId) supabase.from('companion_sessions').update({ pinned: toggled.pinned }).eq('id', String(id)).then(() => {});
      return updated;
    });
  }

  /* ── Render ── */
  return (
    <>
      <div className="companion-layout">
        {/* Sidebar */}
        <div className="companion-sidebar">
          <div className="companion-sidebar-head">
            <div className="companion-sidebar-title">Health Companion</div>
            <div className="companion-sidebar-sub">
              {backendAvailable ? 'Groq AI · Llama 3.3 70B' : 'Offline Mode'}
            </div>
          </div>

          <div className="companion-sessions">
            {[...sessions].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)).map(s => (
              <div key={s.id} className={`session-item${s.id === activeId ? ' active' : ''}`}
                onClick={() => setActiveId(s.id)}
                style={{ cursor: 'pointer', position: 'relative' }}>
                <div className="session-name" style={{ paddingRight: 48 }}>
                  {s.pinned ? '📌 ' : ''}{s.name}
                </div>
                <div className="session-preview">
                  {s.messages[s.messages.length - 1]?.text?.slice(0, 40) || 'New conversation'}…
                </div>
                <div style={{ position: 'absolute', top: 8, right: 8, display: 'flex', gap: 4 }}
                  onClick={e => e.stopPropagation()}>
                  <button onClick={() => pinSession(s.id)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, opacity: 0.6, padding: 2 }}
                    title={s.pinned ? 'Unpin' : 'Pin'}>
                    {s.pinned ? '📌' : '📍'}
                  </button>
                  <button onClick={() => deleteSession(s.id)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: '#dc2626', opacity: 0.6, padding: 2 }}
                    title="Delete">✕</button>
                </div>
              </div>
            ))}
          </div>
          <button className="new-chat-btn" onClick={newSession}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" strokeWidth="2" stroke="currentColor">
              <path d="M12 5v14M5 12h14" strokeLinecap="round"/>
            </svg>
            New conversation
          </button>
        </div>

        {/* Chat area */}
        <div className="companion-chat">
          <div className="chat-header">
            <div className="chat-avatar">
              <svg viewBox="0 0 24 24" fill="none" strokeWidth="2">
                <path d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                  stroke="white" strokeLinecap="round"/>
              </svg>
            </div>
            <div>
              <div className="chat-name">MedBridge Companion</div>
              <div className="chat-status">{backendAvailable ? 'Groq AI · Always available' : 'Offline Mode'}</div>
            </div>
            <div className="chat-meta">
              <div className="lang-controls">
                <select className="lang-select" value={voiceLang} onChange={e => { setVoiceLang(e.target.value); setLanguage?.(e.target.value); }} title="Voice input language">
                  {LANG_OPTIONS.map(l => <option key={l.code} value={l.code}>{l.short}</option>)}
                </select>
                <select className="lang-select small" value={responseLang} onChange={e => setResponseLang(e.target.value)} title="Response language">
                  <option value="en">English</option>
                  <option value="match">Match voice</option>
                </select>
              </div>
              <span className="badge badge-teal" style={{ fontSize: 12, marginLeft: 10 }}>{backendAvailable ? 'AI Powered' : 'Offline'}</span>
              <span style={{ fontSize: 13, color: 'var(--ink-3)', marginLeft: 10 }}>
                {messages.length - 1} {messages.length === 2 ? 'exchange' : 'exchanges'}
              </span>
            </div>
          </div>

          {/* Nudge banner */}
          <NudgeBanner
            nudges={nudges.filter(n => !dismissedNudges.has(n.id))}
            onReply={handleNudgeReply}
            onDismiss={id => { setDismissedNudges(prev => new Set([...prev, id])); dismissNudge(id); }}
          />

          {/* Interaction warning */}
          <InteractionWarning
            warnings={interactionWarnings}
            onDismiss={() => setInteractionWarnings(null)}
          />

          {error && (
            <div style={{ padding: '10px 20px', background: '#fef3c7', borderBottom: '1px solid #fde68a', fontSize: 13, color: '#92400e' }}>
              ⚠️ {error}
            </div>
          )}

          

          {/* Messages */}
          <div className="chat-messages">
            {messages.map((msg, i) => (
              <div key={i} className={`msg msg-${msg.role === 'assistant' ? 'bot' : 'user'}`}>
                {msg.role === 'assistant' && (
                  <div className="msg-avatar">
                    <svg viewBox="0 0 24 24" fill="none" strokeWidth="2">
                      <path d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5"
                        stroke="white" strokeLinecap="round"/>
                    </svg>
                  </div>
                )}
                <div className="msg-body">
                  <div className="msg-bubble">
                    <div className="msg-text">{msg.text}</div>
                    {msg.translation ? <div className="msg-translation">{msg.translation}</div> : null}
                  </div>
                  <div className="msg-time">{msg.time}</div>
                </div>
              </div>
            ))}
            {loading && (
              <div className="msg msg-bot">
                <div className="msg-avatar">
                  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2">
                    <path d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5" stroke="white" strokeLinecap="round"/>
                  </svg>
                </div>
                <div className="msg-body">
                  <div className="msg-bubble">
                    <div className="typing-bubble">
                      <div className="typing-dot"></div>
                      <div className="typing-dot"></div>
                      <div className="typing-dot"></div>
                    </div>
                  </div>
                </div>
              </div>
            )}
            <div ref={endRef}></div>
          </div>

          {showQuick && (
            <div className="quick-replies">
              {QUICK_REPLIES.map(r => (
                <button key={r} className="quick-reply" onClick={() => sendMessage(r)}>{r}</button>
              ))}
            </div>
          )}

          <div className="chat-input-area">
            {/* language selects moved to chat header to preserve input width */}

            <div className="chat-input-row">
              <VoiceButton
                onTranscript={text => { setInput(prev => prev + (prev ? ' ' : '') + text); }}
                onSpeechError={msg => setError(msg)}
                disabled={loading}
                lang={voiceLang}
              />
              <textarea className="chat-input" placeholder="Describe your symptoms or ask a health question…"
                value={input} onChange={e => setInput(e.target.value)} onKeyDown={onKeyDown} rows={1}
                onInput={e => { e.target.style.height = '36px'; e.target.style.height = Math.min(e.target.scrollHeight, 200) + 'px'; }}>
              </textarea>
              <button className="chat-send" onClick={() => sendMessage(input)} disabled={!input.trim() || loading}>
                <svg viewBox="0 0 24 24" fill="none" strokeWidth="2">
                  <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" stroke="white" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>
            <div className="chat-hint">Not a substitute for professional medical advice. Press Enter to send · Voice: {LANG_OPTIONS.find(l => l.code === voiceLang)?.short || voiceLang} · Return: {responseLang === 'en' ? 'English' : 'Match voice'}</div>
          </div>
        </div>
      </div>
    </>
  );
}
