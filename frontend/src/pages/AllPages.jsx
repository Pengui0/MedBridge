import { apiFetch, API_BASE } from '../config/api.js';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, getDoctorRegistry, upsertDoctor } from '../context/AuthContext';
import { useVoice } from '../context/VoiceContext';
import VoiceCaptureBar from '../components/VoiceCaptureBar';
import { draftConsultationNotes, rescheduleBooking } from '../services/voiceService';
import { supabase } from '../lib/supabase';
import { Calendar, CalendarDays, CheckCircle, ClipboardCheck, ClipboardList, Clock, LockKeyhole, MessageCircle, RefreshCw, Stethoscope, Video, Syringe, Pill, Layers } from 'lucide-react';

function isDoctorActuallyOnline(doctor) {
  return doctor?.online === true;
}

function normalizeDoctorPresence(doctor) {
  return { ...doctor, online: isDoctorActuallyOnline(doctor) };
}



/* ============================================================
   CARE CHAIN
   ============================================================ */
const CONDITIONS = ['Fever / Infection','Chest Pain','Trauma / Injury','Mental Health','Maternity Care','Chronic Disease','Ophthalmology','Dental'];

const SPECIALTIES_CC = ['Filter by Specialty (All)','General Medicine','Cardiology','Emergency Medicine','Orthopedics','Trauma Care','Neurology','Psychiatry','Neurosurgery','Clinical Psychology','Pediatrics','Oncology','Gastroenterology','Family Care','Obstetrics & Gynecology','Ophthalmology','Dermatology','ENT'];
const ACCESS_TYPES = ['Filter by Access Type (All)','Government Hospital','Private Medical College','PHC (Primary Health Centre)','Clinic / Doctor','Speciality Mental Health & Neuro'];

// Map OSM healthcare tags → your specialty labels


// Map OSM healthcare tags → your specialty labels
const OSM_SPECIALTY_MAP = {
  cardiology: 'Cardiology', neurology: 'Neurology', orthopaedics: 'Orthopedics',
  gynaecology: 'Obstetrics & Gynecology', obstetrics: 'Obstetrics & Gynecology',
  paediatrics: 'Pediatrics', oncology: 'Oncology', gastroenterology: 'Gastroenterology',
  ophthalmology: 'Ophthalmology', dermatology: 'Dermatology', psychiatry: 'Psychiatry',
  dentistry: 'Dental', emergency: 'Emergency Medicine', trauma: 'Trauma Care',
  surgery: 'General Surgery', general: 'General Medicine', doctor: 'General Medicine',
  doctors: 'General Medicine', clinic: 'General Medicine', dentist: 'Dental',
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const CARE_CHAIN_RADIUS_METERS = 30000;

const CACHED_CARE_FACILITIES = [
  { name: 'NIMHANS', lat: 12.9433, lng: 77.5965, type: 'GOVERNMENT HOSPITAL', typeColor: '#0ea5e9', tags: ['Neurology', 'Psychiatry', 'Trauma Care', 'Emergency Medicine'], cost: 'Rs', beds: 950, totalBeds: 950, desc: 'National Institute of Mental Health and Neuro Sciences, Bengaluru', accessType: 'Speciality Mental Health & Neuro' },
  { name: "St. John's Medical College Hospital", lat: 12.9298, lng: 77.6212, type: 'PRIVATE MEDICAL COLLEGE', typeColor: '#8b5cf6', tags: ['Cardiology', 'Neurology', 'Orthopedics', 'Trauma Care', 'Emergency Medicine'], cost: 'Rs Rs Rs', beds: 1350, totalBeds: 1350, desc: 'Teaching hospital with multispecialty emergency care', accessType: 'Private Medical College' },
  { name: 'Jayadeva Institute of Cardiology', lat: 12.9144, lng: 77.5960, type: 'GOVERNMENT HOSPITAL', typeColor: '#0ea5e9', tags: ['Cardiology', 'Emergency Medicine'], cost: 'Rs', beds: 650, totalBeds: 650, desc: 'Government cardiac specialty hospital', accessType: 'Government Hospital' },
  { name: 'Victoria Hospital (BMC&RI)', lat: 12.9577, lng: 77.5730, type: 'GOVERNMENT HOSPITAL', typeColor: '#0ea5e9', tags: ['General Medicine', 'Orthopedics', 'Trauma Care', 'Obstetrics & Gynecology'], cost: 'Rs', beds: 1500, totalBeds: 1500, desc: 'Government multispecialty hospital near KR Market', accessType: 'Government Hospital' },
  { name: 'Manipal Hospital, Old Airport Road', lat: 12.9611, lng: 77.6489, type: 'PRIVATE MEDICAL COLLEGE', typeColor: '#8b5cf6', tags: ['Cardiology', 'Neurology', 'Neurosurgery', 'Orthopedics', 'Trauma Care'], cost: 'Rs Rs Rs', beds: 600, totalBeds: 600, desc: 'Private multispecialty hospital with emergency services', accessType: 'Private Medical College' },
  { name: 'Narayana Health City', lat: 12.8460, lng: 77.6725, type: 'PRIVATE MEDICAL COLLEGE', typeColor: '#8b5cf6', tags: ['Cardiology', 'Neurology', 'Orthopedics', 'Trauma Care', 'Pediatrics'], cost: 'Rs Rs Rs', beds: 3000, totalBeds: 3000, desc: 'Large private multispecialty hospital campus', accessType: 'Private Medical College' },
  { name: 'Aster CMI Hospital', lat: 13.0472, lng: 77.5758, type: 'PRIVATE MEDICAL COLLEGE', typeColor: '#8b5cf6', tags: ['Cardiology', 'Neurology', 'Orthopedics', 'Trauma Care'], cost: 'Rs Rs Rs', beds: 500, totalBeds: 500, desc: 'Private multispecialty hospital in Hebbal', accessType: 'Private Medical College' },
  { name: 'KC General Hospital', lat: 12.9980, lng: 77.5710, type: 'GOVERNMENT HOSPITAL', typeColor: '#0ea5e9', tags: ['General Medicine', 'Orthopedics', 'Obstetrics & Gynecology', 'Emergency Medicine'], cost: 'Rs', beds: 400, totalBeds: 400, desc: 'Government hospital in Malleshwaram', accessType: 'Government Hospital' },
  { name: 'Bowring and Lady Curzon Hospital', lat: 12.9870, lng: 77.6050, type: 'GOVERNMENT HOSPITAL', typeColor: '#0ea5e9', tags: ['General Medicine', 'Orthopedics', 'Emergency Medicine'], cost: 'Rs', beds: 600, totalBeds: 600, desc: 'Government hospital near Shivajinagar', accessType: 'Government Hospital' },
  { name: 'PHC Yelahanka', lat: 13.1010, lng: 77.5940, type: 'PHC (PRIMARY HEALTH CENTRE)', typeColor: '#10b981', tags: ['General Medicine', 'Family Care'], cost: 'Rs', beds: 25, totalBeds: 25, desc: 'Primary health centre for basic outpatient care', accessType: 'PHC (Primary Health Centre)' },
  { name: 'Narayana Nethralaya', lat: 12.9590, lng: 77.6430, type: 'PRIVATE MEDICAL COLLEGE', typeColor: '#8b5cf6', tags: ['Ophthalmology'], cost: 'Rs Rs', beds: 120, totalBeds: 120, desc: 'Eye hospital with ophthalmology specialties', accessType: 'Private Medical College' },
  { name: 'Govt. Dental College and Hospital', lat: 12.9600, lng: 77.5750, type: 'GOVERNMENT HOSPITAL', typeColor: '#0ea5e9', tags: ['Dental'], cost: 'Rs', beds: 50, totalBeds: 50, desc: 'Government dental hospital and training centre', accessType: 'Government Hospital' },
];

function osmToHospital(el) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (!lat || !lng) return null;

  const name = t.name || t['name:en'] || 'Unnamed Facility';
  const osmSpec = [
    t['healthcare:speciality'],
    t.speciality,
    t.healthcare,
    t.amenity,
  ].filter(Boolean).join(';');
  const tags = osmSpec
    ? Array.from(new Set(osmSpec.split(';').map(s => OSM_SPECIALTY_MAP[s.trim().toLowerCase()]).filter(Boolean)))
    : ['General Medicine'];
  if (tags.length === 0) tags.push('General Medicine');

  const isGovt = /government|govt|public|district|taluk|phc|chc|sub.?centre/i.test(t.operator || t.name || '');
  const isPHC  = /phc|primary health|sub.?centre/i.test(t.name || t.amenity || '');
  const isMental = /nimhans|mental|psychiatr|neuro/i.test(t.name || '');
  const isClinic = /clinic|doctor|doctors|dentist/i.test(`${t.amenity || ''} ${t.healthcare || ''} ${t.name || ''}`);
  const accessType = isPHC ? 'PHC (Primary Health Centre)'
    : isMental ? 'Speciality Mental Health & Neuro'
    : isClinic ? 'Clinic / Doctor'
    : isGovt ? 'Government Hospital'
    : 'Private Medical College';

  const typeLabel = isPHC ? 'PHC (PRIMARY HEALTH CENTRE)'
    : isMental ? 'SPECIALITY MENTAL HEALTH & NEURO'
    : isClinic ? 'CLINIC / DOCTOR'
    : isGovt ? 'GOVERNMENT HOSPITAL'
    : 'PRIVATE HOSPITAL';

  const typeColor = isPHC ? '#10b981' : isMental ? '#f59e0b' : isClinic ? '#14b8a6' : isGovt ? '#0ea5e9' : '#8b5cf6';
  const beds = parseInt(t['capacity:beds'] || t.beds || '0', 10) || 0;
  const cost = isGovt || isPHC ? '₹' : '₹₹₹';
  const desc = [t.name, t.operator, t['addr:city']].filter(Boolean).join(' · ') || name;

  return { name, type: typeLabel, typeColor, lat, lng: lng, tags, cost, beds, totalBeds: beds || 50, desc, accessType };
}

function buildCareChainOverpassQuery(lat, lng) {
  const radius = CARE_CHAIN_RADIUS_METERS;
  return `
[out:json][timeout:60];
(
  node["amenity"~"^(hospital|clinic|doctors|dentist)$"](around:${radius},${lat},${lng});
  way["amenity"~"^(hospital|clinic|doctors|dentist)$"](around:${radius},${lat},${lng});
  relation["amenity"~"^(hospital|clinic|doctors|dentist)$"](around:${radius},${lat},${lng});
  node["healthcare"~"^(hospital|clinic|doctor|doctors|dentist|centre)$"](around:${radius},${lat},${lng});
  way["healthcare"~"^(hospital|clinic|doctor|doctors|dentist|centre)$"](around:${radius},${lat},${lng});
  relation["healthcare"~"^(hospital|clinic|doctor|doctors|dentist|centre)$"](around:${radius},${lat},${lng});
);
out center qt;
`.trim();
}

async function fetchCareChainFacilities(lat, lng) {
  const query = buildCareChainOverpassQuery(lat, lng);
  let lastError;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Overpass request failed: ${response.status}`);
      return await response.json();
    } catch (err) {
      lastError = err;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  throw lastError || new Error('Overpass request failed');
}

export function CareChainView() {
  const [search, setSearch] = useState('');
  const [specialty, setSpecialty] = useState('Filter by Specialty (All)');
  const [accessType, setAccessType] = useState('Filter by Access Type (All)');
  const [userCoords, setUserCoords] = useState(null);
  const [geoReady, setGeoReady] = useState(false);
  const [hospitals, setHospitals] = useState([]);
  const [osmLoading, setOsmLoading] = useState(false);
  const [osmError, setOsmError] = useState(null);
  const lastFetchKeyRef = useRef('');

  // Get user GPS position
  useEffect(() => {
    if (!navigator.geolocation) {
      setGeoReady(true);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      pos => {
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeoReady(true);
      },
      () => setGeoReady(true),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 300000 }
    );
  }, []);

  // Fetch from Overpass after GPS resolves, or after geolocation times out/gets denied.
  useEffect(() => {
    if (!geoReady) return;
    const lat = userCoords?.lat || 12.9716;
    const lng = userCoords?.lng || 77.5946;
    const fetchKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    if (lastFetchKeyRef.current === fetchKey) return;
    lastFetchKeyRef.current = fetchKey;

    let cancelled = false;
    setOsmLoading(true);
    setOsmError(null);

    fetchCareChainFacilities(lat, lng)
      .then(data => {
        if (cancelled) return;
        const parsed = (data.elements || [])
          .map(osmToHospital)
          .filter(Boolean)
          .filter((h, i, arr) => {
            const key = `${h.name.toLowerCase()}-${h.lat.toFixed(4)}-${h.lng.toFixed(4)}`;
            return arr.findIndex(x => `${x.name.toLowerCase()}-${x.lat.toFixed(4)}-${x.lng.toFixed(4)}` === key) === i;
          });
        if (parsed.length > 0) {
          setHospitals(parsed);
          setOsmError(null);
        } else {
          setHospitals(CACHED_CARE_FACILITIES);
          setOsmError('No live facilities found nearby. Showing cached hospital data.');
        }
        setOsmLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setHospitals(CACHED_CARE_FACILITIES);
        setOsmError('Could not load live facility data. Showing cached Bengaluru results.');
        setOsmLoading(false);
      });

    return () => { cancelled = true; };
  }, [geoReady, userCoords]);

  function getDistanceKm(h) {
    const lat = userCoords?.lat || 12.9716;
    const lng = userCoords?.lng || 77.5946;
    return Math.sqrt(Math.pow((h.lat - lat) * 111, 2) + Math.pow((h.lng - lng) * 85, 2));
  }

  function getEta(dKm) {
    const mins = Math.max(5, Math.ceil(dKm * 3));
    const traffic = Math.ceil(dKm * 0.8);
    return { mins, traffic };
  }

  const filtered = hospitals
    .map(h => ({ ...h, dKm: getDistanceKm(h) }))
    .filter(h => {
      const matchSearch = !search || h.name.toLowerCase().includes(search.toLowerCase()) || h.desc.toLowerCase().includes(search.toLowerCase());
      const matchSpec = specialty === 'Filter by Specialty (All)' || h.tags.includes(specialty);
      const matchAccess = accessType === 'Filter by Access Type (All)' || h.accessType === accessType;
      return matchSearch && matchSpec && matchAccess;
    })
    .sort((a, b) => a.dKm - b.dKm);

  return (
    <div className="page">
      <div className="container">
        <div className="page-head animate-up">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
            <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--teal-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--teal)" strokeWidth="2.5" strokeLinecap="round"><path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z"/><circle cx="12" cy="10" r="3"/></svg>
            </div>
            <div>
              <h1 className="page-title" style={{ margin: 0, fontSize: 22 }}>Intelligent Care Chain Coordinator</h1>
              <p style={{ color: 'var(--ink-3)', fontSize: 13, margin: 0 }}>Live facility data across India · {osmLoading ? 'Loading nearby facilities…' : `${filtered.length} facilities near you`}</p>
            </div>
          </div>
        </div>

        {/* Filters row */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 24 }} className="animate-up delay-1">
          <div style={{ position: 'relative' }}>
            <svg style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--ink-3)" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            <input className="form-input" style={{ paddingLeft: 34, marginBottom: 0 }} placeholder="Search by hospital name, bio details..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <select className="form-input" style={{ marginBottom: 0 }} value={specialty} onChange={e => setSpecialty(e.target.value)}>
            <option>Select Specialty Match</option>
            {SPECIALTIES_CC.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="form-input" style={{ marginBottom: 0 }} value={accessType} onChange={e => setAccessType(e.target.value)}>
            <option>Filter by Level</option>
            {ACCESS_TYPES.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>

        {/* Hospital cards */}
        <div className="animate-up delay-2">
          {filtered.map((h, i) => {
            const { mins, traffic } = getEta(h.dKm);
            return (
              <div key={i} className="card" style={{ marginBottom: 16, cursor: 'pointer' }}
                onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = 'var(--shadow-lg)'; }}
                onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = ''; }}>
                <div className="card-body">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: h.typeColor, background: h.typeColor + '18', padding: '3px 10px', borderRadius: 99, letterSpacing: '.3px' }}>{h.type}</span>
                        <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>📍 {h.dKm.toFixed(1)} km away</span>
                        <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>Cost: {h.cost}</span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 6 }}>{h.name}</div>
                      <div style={{ fontSize: 13.5, color: 'var(--ink-2)', lineHeight: 1.6, marginBottom: 10 }}>{h.desc}</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {h.tags.map((t, j) => (
                          <span key={j} style={{ fontSize: 12, padding: '3px 10px', background: 'var(--surface-2)', borderRadius: 20, color: 'var(--ink-2)' }}>{t}</span>
                        ))}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 24 }}>
                      <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--ink-1)', lineHeight: 1 }}>⏱ {mins} mins</div>
                      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginBottom: 4 }}>Incl. {traffic}m Bengaluru Traffic Delay</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: h.beds > 10 ? '#10b981' : '#f59e0b', marginBottom: 12 }}>
                        Beds Available: {h.beds} / {h.totalBeds}
                      </div>
                      <button className="btn btn-primary btn-sm" style={{ width: '100%' }}
                        onClick={() => window.open(`https://www.google.com/maps/dir/${userCoords?.lat || 12.9716},${userCoords?.lng || 77.5946}/${h.lat},${h.lng}`, '_blank')}>
                        🗺 Simulate Transit
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {osmLoading && (
            <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--ink-3)' }}>
              <Clock size={32} color="var(--ink-3)" style={{ marginBottom: 12 }} />
              <div style={{ fontWeight: 600 }}>Fetching hospitals near you from OpenStreetMap…</div>
            </div>
          )}
          {osmError && !osmLoading && (
            <div style={{ textAlign: 'center', padding: '16px 0', color: '#f59e0b', fontWeight: 600 }}>{osmError}</div>
          )}
          {!osmLoading && filtered.length === 0 && (
            <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--ink-3)' }}>
              <div style={{ fontSize: 32, marginBottom: 12 }}>🏥</div>
              <div style={{ fontWeight: 600 }}>No facilities match your filters</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   MOOD TRACKER
   ============================================================ */

// PHQ-2 validated questions (Kroenke et al. 2003, AUC 0.87 for depression screening)
// "Over the last 2 weeks, how often have you been bothered by:"
const PHQ2_QUESTIONS = [
  { id: 'phq1', text: 'Little interest or pleasure in doing things?' },
  { id: 'phq2', text: 'Feeling down, depressed, or hopeless?' },
];
const PHQ2_OPTIONS = [
  { label: 'Not at all',        score: 0 },
  { label: 'Several days',      score: 1 },
  { label: 'More than half the days', score: 2 },
  { label: 'Nearly every day',  score: 3 },
];
// PHQ-2 score ≥ 3 → sensitivity 0.83, specificity 0.90 for MDD (Löwe et al. 2005)

const MOODS = [
  { label: 'Great', val: 5, color: '#0b9c87' },
  { label: 'Good',  val: 4, color: '#059669' },
  { label: 'Okay',  val: 3, color: '#d97706' },
  { label: 'Low',   val: 2, color: '#f97316' },
  { label: 'Bad',   val: 1, color: '#dc2626' },
];
const MOOD_COLORS = {5:'#0d9488',4:'#059669',3:'#d97706',2:'#f97316',1:'#dc2626'};
const MOOD_TREND  = {5:'Positive',4:'Good',3:'Neutral',2:'Low',1:'Difficult'};
const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

// Mood data is now stored in Supabase — no localStorage
function getWeekChart(logs) {
  const today = new Date();
  return DAYS.map((day, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (today.getDay() === 0 ? 6 : today.getDay() - 1) + i);
    const dateStr = d.toDateString();
    const entry = [...logs].reverse().find(l => new Date(l.ts).toDateString() === dateStr);
    return { day, val: entry ? entry.val : 0 };
  });
}

// Sparkline SVG for the week chart
function MoodSparkline({ weekData }) {
  const W = 420, H = 100, PAD = 16;
  const pts = weekData.filter(d => d.val > 0);
  if (pts.length < 2) return null;

  // map day index (0–6) to x, val (1–5) to y
  const x = i => PAD + (i / 6) * (W - PAD * 2);
  const y = v => H - PAD - ((v - 1) / 4) * (H - PAD * 2);

  // build smooth path via cubic bezier
  const points = weekData.map((d, i) => ({ xi: x(i), yi: d.val > 0 ? y(d.val) : null, val: d.val }));
  let d = '';
  let prev = null;
  points.forEach((p, i) => {
    if (p.yi === null) { prev = null; return; }
    if (prev === null) { d += `M ${p.xi} ${p.yi}`; }
    else {
      const cpx = (prev.xi + p.xi) / 2;
      d += ` C ${cpx} ${prev.yi}, ${cpx} ${p.yi}, ${p.xi} ${p.yi}`;
    }
    prev = p;
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: H, overflow: 'visible' }}>
      {/* horizontal grid lines */}
      {[1,2,3,4,5].map(v => (
        <line key={v} x1={PAD} x2={W - PAD} y1={y(v)} y2={y(v)}
          stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" opacity="0.6"/>
      ))}
      {/* smooth line */}
      <path d={d} fill="none" stroke="#0d9488" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      {/* dots + day labels */}
      {points.map((p, i) => (
        <g key={i}>
          <text x={p.xi} y={H - 2} textAnchor="middle" fontSize="10" fill="var(--ink-3)" fontFamily="var(--font-body)">{weekData[i].day}</text>
          {p.yi !== null && (
            <>
              <circle cx={p.xi} cy={p.yi} r="5" fill={MOOD_COLORS[p.val]} stroke="#fff" strokeWidth="2"/>
              <text x={p.xi} y={p.yi - 10} textAnchor="middle" fontSize="9" fill={MOOD_COLORS[p.val]} fontWeight="700">{p.val}</text>
            </>
          )}
        </g>
      ))}
    </svg>
  );
}

export function MoodTracker() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [selected, setSelected]     = useState(null);
  const [note, setNote]             = useState('');
  const [logged, setLogged]         = useState(false);
  const [moodLogs, setMoodLogs]     = useState([]);
  const [loadingMoods, setLoadingMoods] = useState(true);
  const [showPHQ2, setShowPHQ2]     = useState(false);
  const [phq2Answers, setPHQ2Answers] = useState({ phq1: null, phq2: null });
  const [phq2Done, setPHQ2Done]     = useState(false);
  const weekData = getWeekChart(moodLogs);

  // Load mood logs from Supabase on mount
  useEffect(() => {
    if (!user?.id) return;
    async function fetchMoods() {
      const { data } = await supabase
        .from('mood_logs')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true })
        .limit(90); // last 3 months
      if (data) {
        setMoodLogs(data.map(r => ({ val: r.val, label: r.label, note: r.note, phq2_score: r.phq2_score, ts: new Date(r.created_at).getTime() })));
      }
      setLoadingMoods(false);
    }
    fetchMoods();
  }, [user?.id]);

  async function logMood() {
    if (!selected || !user?.id) return;
    const phq2Score = (phq2Answers.phq1 !== null && phq2Answers.phq2 !== null)
      ? phq2Answers.phq1 + phq2Answers.phq2
      : null;
    const { data, error } = await supabase
      .from('mood_logs')
      .insert({ user_id: user.id, val: selected.val, label: selected.label, note, phq2_score: phq2Score })
      .select()
      .single();
    if (!error && data) {
      const entry = { val: data.val, label: data.label, note: data.note, phq2_score: data.phq2_score, ts: new Date(data.created_at).getTime() };
      setMoodLogs(prev => [...prev, entry]);
    }
    setLogged(true);
    setTimeout(() => { setLogged(false); setSelected(null); setNote(''); setPHQ2Answers({ phq1: null, phq2: null }); setShowPHQ2(false); setPHQ2Done(false); }, 2500);
  }

  // ── Derived stats ────────────────────────────────────────────────────────
  const avgVal  = moodLogs.length > 0 ? moodLogs.reduce((a,b) => a + b.val, 0) / moodLogs.length : null;
  const streak  = (() => {
    if (moodLogs.length === 0) return 0;
    const days = new Set(moodLogs.map(l => new Date(l.ts).toDateString()));
    let count = 0;
    for (let i = 0; i < 30; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      if (days.has(d.toDateString())) count++; else break;
    }
    return count;
  })();
  const lastVal = moodLogs.length > 0 ? moodLogs[moodLogs.length - 1].val : null;
  const trend   = moodLogs.length >= 3
    ? (moodLogs.slice(-3).reduce((a,b) => a + b.val, 0) / 3 > avgVal ? '↑'
      : moodLogs.slice(-3).reduce((a,b) => a + b.val, 0) / 3 < avgVal ? '↓' : '→')
    : null;

  // ── Persistent low mood detection ────────────────────────────────────────
  // Flag if last 3 consecutive logs are all val ≤ 2 (Low or Bad)
  const recentLogs = moodLogs.slice(-3);
  const persistentLow = recentLogs.length >= 3 && recentLogs.every(l => l.val <= 2);

  // PHQ-2 score from most recent log that has it
  const latestPHQ2 = [...moodLogs].reverse().find(l => l.phq2_score !== null)?.phq2_score ?? null;
  const phq2Flag = latestPHQ2 !== null && latestPHQ2 >= 3; // PHQ-2 ≥ 3 = positive screen

  // ── Contextual insight ───────────────────────────────────────────────────
  const insightText = lastVal === null ? null
    : lastVal >= 4 ? 'Your recent mood is positive — that consistency matters for long-term wellbeing.'
    : lastVal <= 2 && trend === '↓' ? 'Your mood has been trending down. It helps to name what\'s contributing — sometimes just writing it down shifts things.'
    : lastVal <= 2 ? 'Your mood has been low recently. Small things help: a short walk, sunlight, talking to someone you trust.'
    : 'Your mood is in a neutral range. Regular logging reveals patterns that are easy to miss day-to-day.';

  // PHQ-2 composite score from current session
  const currentPHQ2Score = (phq2Answers.phq1 !== null && phq2Answers.phq2 !== null)
    ? phq2Answers.phq1 + phq2Answers.phq2 : null;

  return (
    <div className="page">
      <div className="container mood-page">
        <div className="page-head animate-up">
          <div>
            <div className="section-eyebrow" style={{ marginBottom: 10 }}>Mental Wellness</div>
            <h1 className="page-title">Mood journal</h1>
            <div style={{ fontSize: 14, color: 'var(--ink-3)', marginTop: 6 }}>Track your emotional health over time</div>
          </div>
        </div>

        {/* ── Persistent low mood crisis resource ── */}
        {(persistentLow || phq2Flag) && (
          <div className="animate-up" style={{
            padding: '16px 20px', marginBottom: 20,
            background: '#fef3c7', border: '1px solid #fcd34d',
            borderRadius: 'var(--radius)', display: 'flex', gap: 14, alignItems: 'flex-start',
          }}>
            <span style={{ fontSize: 22, flexShrink: 0 }}>💛</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: '#92400e', marginBottom: 4 }}>
                {phq2Flag ? 'Your PHQ-2 screen suggests you may benefit from support' : 'You\'ve logged low mood for several days in a row'}
              </div>
              <div style={{ fontSize: 13, color: '#78350f', lineHeight: 1.65, marginBottom: 10 }}>
                This doesn't mean something is wrong — but it's worth talking to someone.
                {phq2Flag && ' A PHQ-2 score ≥ 3 has 83% sensitivity for depression (Löwe et al. 2005) — it\'s a signal worth taking seriously, not a diagnosis.'}
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <a href="https://icallhelpline.org/" target="_blank" rel="noreferrer"
                  style={{ fontSize: 13, fontWeight: 600, color: '#92400e', textDecoration: 'underline' }}>
                  iCall helpline (India) →
                </a>
                <a href="tel:9152987821"
                  style={{ fontSize: 13, fontWeight: 600, color: '#92400e', textDecoration: 'underline' }}>
                  Vandrevala Foundation: 1860-2662-345
                </a>
                <button
                  type="button"
                  onClick={() => navigate('/companion')}
                  style={{ fontSize: 13, fontWeight: 600, color: '#92400e', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
                >
                  Talk to your health companion →
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Stat strip */}
        {moodLogs.length > 0 && (
          <div className="animate-up delay-1" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 24 }}>
            {[
              { label: 'Avg score', val: avgVal ? avgVal.toFixed(1) : '—', sub: 'out of 5', color: avgVal ? MOOD_COLORS[Math.round(avgVal)] : 'var(--ink-2)' },
              { label: 'Day streak', val: streak, sub: streak === 1 ? 'day logged' : 'days logged', color: '#0d9488' },
              { label: 'Trend', val: trend || '—', sub: 'last 3 entries', color: trend === '↑' ? '#059669' : trend === '↓' ? '#dc2626' : 'var(--ink-2)' },
            ].map((s, i) => (
              <div key={i} style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius)', padding: '14px 16px', border: '1px solid var(--border)' }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-3)', letterSpacing: '.4px', textTransform: 'uppercase', marginBottom: 6 }}>{s.label}</div>
                <div style={{ fontSize: 24, fontWeight: 700, color: s.color, lineHeight: 1 }}>{s.val}</div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-4)', marginTop: 4 }}>{s.sub}</div>
              </div>
            ))}
          </div>
        )}

        {/* Log card */}
        <div className="card animate-up delay-1" style={{ marginBottom: 24 }}>
          <div className="card-body">
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--ink-2)', marginBottom: 16 }}>How are you feeling right now?</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: selected ? 20 : 0 }}>
              {MOODS.map(m => (
                <button key={m.val} onClick={() => { setSelected(m); setShowPHQ2(m.val <= 2); }}
                  style={{
                    padding: '8px 18px', borderRadius: 999, fontSize: 13, fontWeight: 600,
                    fontFamily: 'var(--font-body)', cursor: 'pointer',
                    border: `1.5px solid ${selected?.val === m.val ? m.color : 'var(--border)'}`,
                    background: selected?.val === m.val ? m.color + '18' : 'var(--surface)',
                    color: selected?.val === m.val ? m.color : 'var(--ink-2)',
                    transition: 'all .15s',
                    boxShadow: selected?.val === m.val ? `0 0 0 3px ${m.color}22` : 'none',
                  }}>
                  {m.label}
                </button>
              ))}
            </div>

            {selected && (
              <div className="animate-in">

                {/* PHQ-2 — shown when mood is Low or Bad */}
                {showPHQ2 && !phq2Done && (
                  <div style={{ padding: '14px 16px', background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)', marginBottom: 16, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-2)', marginBottom: 4 }}>
                      Two quick questions (PHQ-2 — clinically validated)
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-3)', marginBottom: 14 }}>
                      Over the last 2 weeks, how often have you been bothered by:
                    </div>
                    {PHQ2_QUESTIONS.map(q => (
                      <div key={q.id} style={{ marginBottom: 14 }}>
                        <div style={{ fontSize: 13, color: 'var(--ink-1)', marginBottom: 8, fontWeight: 500 }}>{q.text}</div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {PHQ2_OPTIONS.map(opt => (
                            <button key={opt.score} type="button"
                              onClick={() => setPHQ2Answers(prev => ({ ...prev, [q.id]: opt.score }))}
                              style={{
                                padding: '5px 12px', borderRadius: 99, fontSize: 12, cursor: 'pointer',
                                fontFamily: 'var(--font-body)',
                                border: `1.5px solid ${phq2Answers[q.id] === opt.score ? 'var(--teal)' : 'var(--border)'}`,
                                background: phq2Answers[q.id] === opt.score ? 'rgba(20,184,166,.1)' : 'var(--surface)',
                                color: phq2Answers[q.id] === opt.score ? 'var(--teal)' : 'var(--ink-2)',
                                transition: 'all .12s',
                              }}>
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {phq2Answers.phq1 !== null && phq2Answers.phq2 !== null && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 }}>
                        <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>
                          PHQ-2 score: <strong style={{ color: currentPHQ2Score >= 3 ? '#b45309' : '#059669' }}>{currentPHQ2Score}/6</strong>
                          {currentPHQ2Score >= 3 && <span style={{ marginLeft: 6, fontSize: 12, color: '#b45309' }}>— positive screen</span>}
                        </div>
                        <button type="button" onClick={() => setPHQ2Done(true)}
                          style={{ fontSize: 12, color: 'var(--teal)', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
                          Continue →
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {(phq2Done || !showPHQ2) && (
                  <>
                    <div className="form-group" style={{ marginBottom: 16 }}>
                      <label className="form-label">What's contributing? (optional)</label>
                      <textarea className="form-input" style={{ minHeight: 72, resize: 'none' }}
                        placeholder="Work, sleep quality, exercise, social time…"
                        value={note} onChange={e => setNote(e.target.value)}/>
                    </div>
                    <button className="btn btn-primary" onClick={logMood}>
                      {logged ? '✓ Logged' : 'Save entry →'}
                    </button>
                  </>
                )}
              </div>
            )}
            {moodLogs.length > 0 && !selected && (
              <div style={{ marginTop: 14, fontSize: 13, color: 'var(--ink-3)' }}>
                Last entry: <span style={{ fontWeight: 600, color: MOOD_COLORS[lastVal] }}>{MOOD_TREND[lastVal]}</span>
                {moodLogs[moodLogs.length-1].note && <span style={{ color: 'var(--ink-4)' }}> · "{moodLogs[moodLogs.length-1].note}"</span>}
              </div>
            )}
          </div>
        </div>

        {/* Sparkline chart */}
        <div className="card animate-up delay-2" style={{ marginBottom: 24 }}>
          <div className="card-header"><div style={{ fontWeight: 700, fontSize: 15 }}>This week</div></div>
          <div className="card-body" style={{ paddingBottom: 8 }}>
            {moodLogs.length === 0
              ? <div style={{ fontSize: 14, color: 'var(--ink-3)', textAlign: 'center', padding: '20px 0' }}>Log your first mood above to see your weekly trend</div>
              : weekData.filter(d => d.val > 0).length < 2
                ? <div style={{ fontSize: 14, color: 'var(--ink-3)', textAlign: 'center', padding: '16px 0' }}>Log on at least 2 days to see the trend line</div>
                : <MoodSparkline weekData={weekData} />
            }
          </div>
        </div>

        {/* Contextual insight */}
        {insightText && (
          <div className="animate-up delay-3" style={{ padding: '16px 20px', background: 'var(--surface-2)', borderRadius: 'var(--radius)', border: '1px solid var(--border)', fontSize: 14, color: 'var(--ink-2)', lineHeight: 1.7 }}>
            {insightText}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   MEDICATIONS
   ============================================================ */
// Medications are now 100% Supabase — no localStorage cache

export function Medications() {
  const { user } = useAuth();
  const [meds, setMeds] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [newMed, setNewMed] = useState({ name: '', dose: '', time: '', type: '' });

  // Load all meds directly from Supabase — no local cache
  async function fetchMeds() {
    if (!user?.id) return;
    const { data } = await supabase
      .from('medications')
      .select('*')
      .eq('patient_id', user.id)
      .order('created_at', { ascending: false });
    if (data) {
      setMeds(data.map(m => ({
        id: m.id,
        name: m.name,
        dose: m.dose || 'As prescribed',
        times: Array.isArray(m.times) ? m.times : ['As directed'],
        taken: Array.isArray(m.taken) ? m.taken : [false],
        type: m.type || 'Prescribed',
        prescribed: true,
      })));
    }
  }

  useEffect(() => {
    fetchMeds();
    const id = setInterval(fetchMeds, 10000);
    return () => clearInterval(id);
  }, [user?.id]);

  async function toggleTaken(mi, ti) {
    const med = meds[mi];
    const newTaken = med.taken.map((t, j) => j === ti ? !t : t);
    // Optimistic update
    setMeds(prev => prev.map((m, i) => i === mi ? { ...m, taken: newTaken } : m));
    // Persist to Supabase
    await supabase.from('medications').update({ taken: newTaken }).eq('id', med.id);
  }

  async function addMedication() {
    if (!newMed.name.trim() || !user?.id) return;
    const times = [newMed.time || 'As needed'];
    const { data } = await supabase.from('medications').insert({
      patient_id: user.id,
      name: newMed.name,
      dose: newMed.dose || 'As prescribed',
      times,
      taken: times.map(() => false),
      type: newMed.type || 'General',
      prescribed: false,
    }).select().single();
    if (data) {
      setMeds(prev => [{
        id: data.id, name: data.name, dose: data.dose,
        times: data.times, taken: data.taken, type: data.type, prescribed: false,
      }, ...prev]);
    }
    setNewMed({ name: '', dose: '', time: '', type: '' });
    setShowAdd(false);
  }

  async function removeMed(mi) {
    const med = meds[mi];
    if (med?.id) {
      await supabase.from('medications').delete().eq('id', med.id);
    }
    setMeds(prev => prev.filter((_, i) => i !== mi));
  }

  const totalDoses = meds.flatMap(m => m.taken).length;
  const takenDoses = meds.flatMap(m => m.taken).filter(Boolean).length;

  return (
    <div className="page">
      <div className="container meds-page">
        <div className="page-head animate-up">
          <div>
            <div className="section-eyebrow" style={{ marginBottom: 10 }}>Medications</div>
            <h1 className="page-title">Your medication schedule</h1>
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => setShowAdd(s => !s)}>
            {showAdd ? 'Cancel' : '+ Add medication'}
          </button>
        </div>
        {showAdd && (
          <div className="card animate-in" style={{ marginBottom: 24 }}>
            <div className="card-body">
              <div style={{ fontWeight: 700, marginBottom: 16 }}>Add new medication</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div className="form-group">
                  <label className="form-label">Medication name *</label>
                  <input className="form-input" placeholder="e.g. Atorvastatin" value={newMed.name} onChange={e => setNewMed(p => ({...p, name: e.target.value}))}/>
                </div>
                <div className="form-group">
                  <label className="form-label">Dose</label>
                  <input className="form-input" placeholder="e.g. 10mg once daily" value={newMed.dose} onChange={e => setNewMed(p => ({...p, dose: e.target.value}))}/>
                </div>
                <div className="form-group">
                  <label className="form-label">Time</label>
                  <input className="form-input" placeholder="e.g. 9:00 AM" value={newMed.time} onChange={e => setNewMed(p => ({...p, time: e.target.value}))}/>
                </div>
                <div className="form-group">
                  <label className="form-label">Type / Purpose</label>
                  <input className="form-input" placeholder="e.g. Cholesterol" value={newMed.type} onChange={e => setNewMed(p => ({...p, type: e.target.value}))}/>
                </div>
              </div>
              <button className="btn btn-primary" onClick={addMedication}>Add medication</button>
            </div>
          </div>
        )}
        {meds.length >= 2 && (
          <div style={{ padding: '16px 20px', background: 'var(--amber-soft)', border: '1px solid #fde68a', borderRadius: 'var(--radius)', display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 28, fontSize: 14.5, color: '#92400e' }} className="animate-up delay-1">
            ⚠️ Always check with your doctor about drug interactions when taking multiple medications.
          </div>
        )}
        <div className="meds-grid animate-up delay-2">
          {meds.map((m, mi) => (
            <div key={mi} className="med-card">
              <div className="med-top">
                <div>
                  <div className="med-name">{m.name}</div>
                  <div className="med-dose">{m.dose}</div>
                  <div style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 2 }}>{m.type}</div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <span className={`badge badge-${m.taken.every(Boolean) ? 'green' : 'amber'}`} style={{ textAlign: 'center' }}>
                    {m.taken.filter(Boolean).length}/{m.taken.length} taken
                  </span>
                  <button onClick={() => removeMed(mi)} style={{ fontSize: 11, color: 'var(--ink-4)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Remove</button>
                </div>
              </div>
              <div className="med-times">
                {m.times.map((t, j) => (
                  <span key={j} className={`med-time-tag${m.taken[j] ? ' taken' : ''}`}>{m.taken[j] ? '✓' : '○'} {t}</span>
                ))}
              </div>
              <div className="med-action-row">
                {m.times.map((t, j) => (
                  <button key={j} className={`med-take-btn${m.taken[j] ? ' taken' : ''}`} onClick={() => toggleTaken(mi, j)}>
                    {m.taken[j] ? `✓ ${t} taken` : `Mark ${t} taken`}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="card animate-up delay-3">
          <div className="card-body">
            <div style={{ display: 'flex', gap: 28, alignItems: 'center' }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 42, color: 'var(--teal)', lineHeight: 1 }}>
                  {takenDoses}<span style={{ fontSize: 22, color: 'var(--ink-3)' }}>/{totalDoses}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 4 }}>doses taken today</div>
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ height: 10, background: 'var(--surface-2)', borderRadius: 5, overflow: 'hidden', marginBottom: 12 }}>
                  <div style={{ height: '100%', background: 'linear-gradient(90deg,var(--teal),var(--emerald))', width: `${totalDoses > 0 ? (takenDoses / totalDoses) * 100 : 0}%`, borderRadius: 5, transition: 'width .8s var(--ease)' }}/>
                </div>
                <div style={{ fontSize: 14.5, color: 'var(--ink-2)' }}>Good adherence reduces hospitalisation risk by up to 40%.</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   TELEMEDICINE
   ============================================================ */
const SPECIALTIES = [
  'General Physician','Cardiologist','Paediatrician','Dermatologist','Psychiatrist',
  'Orthopaedic Surgeon','Gynaecologist','Neurologist','Ophthalmologist','ENT Specialist',
  'Endocrinologist','Pulmonologist','Gastroenterologist','Urologist','Oncologist',
  'Diabetologist','Rheumatologist','Nephrologist','Haematologist','Radiologist',
];

const SPECIALTY_CATEGORY = {
  'General Physician': 'General', 'Cardiologist': 'Cardiology', 'Paediatrician': 'Paediatrics',
  'Dermatologist': 'Dermatology', 'Psychiatrist': 'Mental Health', 'Orthopaedic Surgeon': 'Orthopaedics',
  'Gynaecologist': 'Gynaecology', 'Neurologist': 'Neurology', 'Ophthalmologist': 'Ophthalmology',
  'ENT Specialist': 'ENT', 'Endocrinologist': 'Endocrinology', 'Pulmonologist': 'Pulmonology',
  'Gastroenterologist': 'Gastroenterology', 'Urologist': 'Urology', 'Oncologist': 'Oncology',
  'Diabetologist': 'Endocrinology', 'Rheumatologist': 'Orthopaedics', 'Nephrologist': 'Urology',
  'Haematologist': 'Oncology', 'Radiologist': 'General',
};

const ALL_LANGUAGES = ['English','Hindi','Kannada','Tamil','Telugu','Malayalam','Marathi','Bengali','Gujarati','Urdu','Odia','Punjabi'];

const SYMPTOM_MAP = [
  { keywords: ['chest pain','heart','palpitation','breathless','cardiac'], category: 'Cardiology' },
  { keywords: ['child','baby','infant','fever kid','vaccination','paediatric'], category: 'Paediatrics' },
  { keywords: ['skin','acne','rash','eczema','psoriasis','itching','hair loss'], category: 'Dermatology' },
  { keywords: ['anxiety','depression','stress','mental','sleep','panic','ocd'], category: 'Mental Health' },
  { keywords: ['bone','joint','knee','back pain','spine','fracture','sports'], category: 'Orthopaedics' },
  { keywords: ['period','pregnancy','pcos','ovary','uterus','gynaec'], category: 'Gynaecology' },
  { keywords: ['headache','migraine','seizure','stroke','parkinson','epilepsy'], category: 'Neurology' },
  { keywords: ['eye','vision','cataract','glaucoma','retina'], category: 'Ophthalmology' },
  { keywords: ['ear','nose','throat','ent','sinus','tonsil','hearing','vertigo'], category: 'ENT' },
  { keywords: ['diabetes','thyroid','hormone','sugar','insulin'], category: 'Endocrinology' },
  { keywords: ['cough','asthma','lung','breathing','copd','tuberculosis'], category: 'Pulmonology' },
  { keywords: ['stomach','gut','liver','ibs','acid','gastro','nausea','bloat'], category: 'Gastroenterology' },
  { keywords: ['kidney','urine','bladder','prostate'], category: 'Urology' },
  { keywords: ['cancer','tumour','chemotherapy','oncol'], category: 'Oncology' },
];

const SYMPTOM_QA = [
  { id: 'q1', q: 'How long have you been experiencing this?', type: 'options', options: ['Less than a day','1–3 days','4–7 days','More than a week'] },
  { id: 'q2', q: 'How severe is it on a scale of 1–10?', type: 'options', options: ['1–3 (Mild)','4–6 (Moderate)','7–8 (Severe)','9–10 (Unbearable)'] },
  { id: 'q3', q: 'Any of these accompanying symptoms?', type: 'multi', options: ['Fever','Nausea / Vomiting','Dizziness','Shortness of breath','Fatigue','None of the above'] },
  { id: 'q4', q: 'Any known allergies or existing medical conditions?', type: 'text' },
  { id: 'q5', q: 'Are you currently on any medications?', type: 'options', options: ['No','Yes — OTC drugs','Yes — Prescription drugs','Not sure'] },
  { id: 'q6', q: 'Have you experienced this before?', type: 'options', options: ['No, first time','Yes, occasionally','Yes, frequently','Chronic / ongoing'] },
];

const DEFAULT_SLOTS = [
  '9:00 AM','9:30 AM','10:00 AM','10:30 AM','11:00 AM','11:30 AM',
  '2:00 PM','2:30 PM','3:00 PM','3:30 PM','4:00 PM','4:30 PM','5:00 PM',
];

export function DoctorProfileSetup() {
  const { user, updateUser } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ specialty: '', experience: '', fee: '', bio: '' });
  const [selectedSlots, setSelectedSlots] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function toggleSlot(slot) {
    setSelectedSlots(s => s.includes(slot) ? s.filter(x => x !== slot) : [...s, slot]);
  }

  function nextStep() {
    if (!form.specialty) { setError('Please select your specialty.'); return; }
    if (!form.experience) { setError('Please enter your experience.'); return; }
    setError(''); setStep(2);
  }

  async function saveProfile() {
    if (selectedSlots.length === 0) { setError('Please select at least one time slot.'); return; }
    setSaving(true);
    setError('');
    try {
      // Step 1: upsert the users row — include password:'' to satisfy NOT NULL
      // on the legacy password column (harmless; Supabase Auth owns real passwords).
      // Works whether the row exists already or not.
      const profileRes = await apiFetch('/api/auth/profile', {
        method: 'POST',
        body: JSON.stringify({
          user_id: user.id,
          name: user.name,
          email: user.email,
          role: 'doctor',
        }),
      });
      if (!profileRes.ok) {
        const body = await profileRes.json().catch(() => ({}));
        throw new Error(body.detail || 'Profile save failed.');
      }

      // Step 2: now safe to upsert doctor profile
      const avatar = user.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
      const { error: docErr } = await supabase.from('doctors').upsert({
        id: user.id,
        name: user.name,
        specialty: form.specialty,
        category: SPECIALTY_CATEGORY[form.specialty] || 'General',
        experience: form.experience,
        fee: form.fee || 'Free',
        bio: form.bio,
        languages: [],
        available_slots: selectedSlots,
        rating: null,
        consultations: 0,
        online: false,
        busy: false,
        avatar,
      }, { onConflict: 'id' });
      if (docErr) throw docErr;

      await updateUser({
        doctorProfile: {
          id: user.id, name: user.name, specialty: form.specialty,
          availableSlots: selectedSlots,
        },
        profileComplete: true,
      });
      setSaving(false);
      setStep(3);
    } catch (e) {
      setError(`Failed to save profile: ${e.message}`);
      setSaving(false);
    }
  }

  if (step === 3) return (
    <div className="page">
      <div className="container" style={{ maxWidth: 520, textAlign: 'center', paddingTop: 60 }}>
        <Stethoscope size={56} color="var(--teal)" style={{ marginBottom: 20 }} />
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 28, marginBottom: 12 }}>Profile live!</h1>
        <p style={{ color: 'var(--ink-2)', fontSize: 16, marginBottom: 32 }}>You're now listed on MedBridge.</p>
        <button className="btn btn-primary btn-lg" onClick={() => navigate('/telemedicine')}>Go to Doctor Portal →</button>
      </div>
    </div>
  );

  return (
    <div className="page">
      <div className="container" style={{ maxWidth: 620 }}>
        <div className="page-head animate-up">
          <div>
            <div className="section-eyebrow" style={{ marginBottom: 10 }}>Welcome, {user?.name?.split(' ')[0]}</div>
            <h1 className="page-title">Set up your doctor profile</h1>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 32 }}>
          {['Basic info', 'Available slots'].map((label, i) => (
            <div key={i} style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ height: 4, borderRadius: 2, background: step >= i + 1 ? 'var(--teal)' : 'var(--surface-2)', marginBottom: 6 }} />
              <div style={{ fontSize: 12, color: step === i + 1 ? 'var(--teal)' : 'var(--ink-3)', fontWeight: step === i + 1 ? 700 : 400 }}>{label}</div>
            </div>
          ))}
        </div>
        {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}
        {step === 1 && (
          <div className="card animate-up">
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div className="form-group">
                <label className="form-label">Specialty *</label>
                <select className="form-input" value={form.specialty} onChange={e => setForm(f => ({ ...f, specialty: e.target.value }))}>
                  <option value="">Select your specialty…</option>
                  {SPECIALTIES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Years of experience *</label>
                <input className="form-input" placeholder="e.g. 12 years" value={form.experience} onChange={e => setForm(f => ({ ...f, experience: e.target.value }))} />
              </div>
              <div className="form-group">
                <label className="form-label">Consultation fee</label>
                <input className="form-input" placeholder="e.g. ₹400 or Free" value={form.fee} onChange={e => setForm(f => ({ ...f, fee: e.target.value }))} />
              </div>
              <div className="form-group">
                <label className="form-label">About / Bio</label>
                <textarea className="form-input" style={{ minHeight: 90, resize: 'none' }}
                  placeholder="Your qualifications, specialisations, what you treat…"
                  value={form.bio} onChange={e => setForm(f => ({ ...f, bio: e.target.value }))} />
              </div>
              <button className="btn btn-primary btn-lg" onClick={nextStep}>Next: Set availability →</button>
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="card animate-up">
            <div className="card-body">
              <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>Select your available time slots</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 24 }}>
                {DEFAULT_SLOTS.map(slot => {
                  const sel = selectedSlots.includes(slot);
                  return (
                    <button key={slot} onClick={() => toggleSlot(slot)}
                      style={{ padding: '9px 16px', borderRadius: 8, border: sel ? '2px solid var(--teal)' : '1px solid var(--border)', background: sel ? 'var(--teal-soft)' : 'var(--surface-2)', cursor: 'pointer', fontSize: 14, fontWeight: sel ? 700 : 400, color: 'var(--ink-1)' }}>
                      {sel ? '✓ ' : ''}{slot}
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 20 }}>{selectedSlots.length} slot{selectedSlots.length !== 1 ? 's' : ''} selected</div>
              <div style={{ display: 'flex', gap: 12 }}>
                <button className="btn btn-secondary" onClick={() => setStep(1)}>← Back</button>
                <button className="btn btn-primary btn-lg" style={{ flex: 1 }} onClick={saveProfile} disabled={saving}>{saving ? 'Saving…' : 'Go live →'}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   LOGIN
   ============================================================ */
export function Login() {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { login, register } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit() {
    if (!email.trim() || !password) { setError('Please fill in all fields.'); return; }
    if (mode === 'register' && !name.trim()) { setError('Please enter your name.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) { setError('Please enter a valid email address.'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setLoading(true); setError('');
    try {
      if (mode === 'login') {
        const u = await login(email, password);
        if (u.role === 'doctor') { setError('This is a doctor account. Please use the Doctor portal →'); setLoading(false); return; }
        if (u.role === 'government') navigate('/gov');
        else navigate('/voice');
      } else {
        await register(name, email, password, 'citizen');
        navigate('/voice');
      }
    } catch (e) { setError(e.message || 'Something went wrong.'); }
    finally { setLoading(false); }
  }

  return (
    <div className="auth-layout">
      <div className="auth-left">
        <div className="auth-left-logo">MedBridge</div>
        <div>
          <div className="auth-left-headline">Your health,<br/>your records,<br/>your doctor.</div>
          <div className="auth-left-sub">AI-powered health companion, real doctors, and care chain — built for Bengaluru and beyond.</div>
        </div>
        <div className="auth-left-tag">MedBridge care platform</div>
      </div>
      <div className="auth-right animate-up">
        <div className="auth-title">{mode === 'login' ? 'Welcome back' : 'Create patient account'}</div>
        <div className="auth-sub">{mode === 'login' ? 'Sign in to your MedBridge account.' : 'Free for all patients — no credit card needed.'}</div>
        {error && <div className="auth-error">{error}</div>}
        <div className="auth-form">
          {mode === 'register' && (
            <div className="form-group">
              <label className="form-label">Full name</label>
              <input className="form-input" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} />
            </div>
          )}
          <div className="form-group">
            <label className="form-label">Email address</label>
            <input className="form-input" type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Password</label>
            <input className="form-input" type="password" placeholder="••••••••" value={password}
              onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
          </div>
          <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={handleSubmit} disabled={loading}>
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign in →' : 'Create account →'}
          </button>
        </div>
        <div className="auth-footer">
          {mode === 'login'
            ? <>Don't have an account? <a href="#" onClick={() => { setMode('register'); setError(''); }}>Sign up free</a></>
            : <>Already have an account? <a href="#" onClick={() => { setMode('login'); setError(''); }}>Sign in</a></>}
        </div>
        <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--border)', textAlign: 'center' }}>
          <span style={{ fontSize: 14, color: 'var(--ink-3)' }}>Are you a doctor? </span>
          <a href="/doctor-login" style={{ fontSize: 14, color: 'var(--teal)', fontWeight: 600, textDecoration: 'none' }}>Doctor portal →</a>
        </div>
        <div style={{ marginTop: 12, textAlign: 'center' }}>
          <span style={{ fontSize: 14, color: 'var(--ink-3)' }}>Government official? </span>
          <a href="/gov-login" style={{ fontSize: 14, color: '#1d4ed8', fontWeight: 600, textDecoration: 'none' }}>Government portal →</a>
        </div>
      </div>
    </div>
  );
}

export function GovLogin() {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { login, register } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit() {
    if (!email.trim() || !password) { setError('Please fill in all fields.'); return; }
    if (mode === 'register' && !name.trim()) { setError('Please enter your full name.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) { setError('Please enter a valid email address.'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setLoading(true); setError('');
    try {
      if (mode === 'login') {
        const u = await login(email, password);
        if (u.role !== 'government') { setError('This account does not have government access.'); setLoading(false); return; }
        navigate('/gov');
      } else {
        await register(name, email, password, 'government');
        navigate('/gov');
      }
    } catch (e) { setError(e.message || 'Something went wrong.'); }
    finally { setLoading(false); }
  }

  return (
    <div className="auth-layout">
      <div className="auth-left" style={{ background: 'linear-gradient(160deg, #1e3a5f 0%, #1d4ed8 100%)' }}>
        <div className="auth-left-logo">MedBridge</div>
        <div>
          <div className="auth-left-headline">Government<br/>healthcare<br/>intelligence.</div>
          <div className="auth-left-sub">Ward-level dead zone monitoring, infrastructure gap analytics, and emergency dispatch oversight for Bengaluru officials.</div>
        </div>
        <div style={{ marginTop: 'auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {['Live ward coverage heatmaps', 'Infrastructure gap alerts & budget tracking', 'Emergency ambulance dispatch logs'].map((item, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: 'rgba(255,255,255,0.85)' }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, flexShrink: 0 }}>✓</div>
                {item}
              </div>
            ))}
          </div>
        </div>
        <div className="auth-left-tag">MedBridge care platform</div>
      </div>
      <div className="auth-right animate-up">
        <div className="auth-title">{mode === 'login' ? 'Government sign in' : 'Register government account'}</div>
        <div className="auth-sub">{mode === 'login' ? 'Sign in to the MedBridge government portal.' : 'Create a government official account.'}</div>
        {error && <div className="auth-error">{error}</div>}
        <div className="auth-form">
          {mode === 'register' && (
            <div className="form-group">
              <label className="form-label">Full name & designation</label>
              <input className="form-input" placeholder="Name, BBMP / BMTC / KSRTC" value={name} onChange={e => setName(e.target.value)} />
            </div>
          )}
          <div className="form-group">
            <label className="form-label">Official email address</label>
            <input className="form-input" type="email" placeholder="official@bbmp.gov.in" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Password</label>
            <input className="form-input" type="password" placeholder="••••••••" value={password}
              onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
          </div>
          <button className="btn btn-primary btn-lg" style={{ width: '100%', background: '#1d4ed8', boxShadow: '0 6px 24px rgba(29,78,216,0.3)' }} onClick={handleSubmit} disabled={loading}>
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign in →' : 'Create account →'}
          </button>
        </div>
        <div className="auth-footer">
          {mode === 'login'
            ? <>New official? <a href="#" onClick={() => { setMode('register'); setError(''); }}>Register here</a></>
            : <>Already have an account? <a href="#" onClick={() => { setMode('login'); setError(''); }}>Sign in</a></>}
        </div>
        <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--border)', textAlign: 'center' }}>
          <span style={{ fontSize: 14, color: 'var(--ink-3)' }}>Are you a patient? </span>
          <a href="/login" style={{ fontSize: 14, color: 'var(--teal)', fontWeight: 600, textDecoration: 'none' }}>Patient login →</a>
        </div>
      </div>
    </div>
  );
}

export function DoctorLogin() {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { login, register } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit() {
    if (!email.trim() || !password) { setError('Please fill in all fields.'); return; }
    if (mode === 'register' && !name.trim()) { setError('Please enter your full name.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) { setError('Please enter a valid email address.'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setLoading(true); setError('');
    try {
      if (mode === 'login') {
        const u = await login(email, password);
        if (u.role !== 'doctor') { setError('This is not a doctor account.'); setLoading(false); return; }
        if (!u.profileComplete) navigate('/doctor-setup');
        else navigate('/telemedicine');
      } else {
        const finalName = name.trim().toLowerCase().startsWith('dr') ? name.trim() : 'Dr. ' + name.trim();
        await register(finalName, email, password, 'doctor');
        navigate('/doctor-setup');
      }
    } catch (e) {
      console.error('Auth error:', e);
      setError(e.message || 'Registration failed. Check your password is at least 6 characters and try again.');
    }
    finally { setLoading(false); }
  }

  return (
    <div className="auth-layout">
      <div className="auth-left" style={{ background: 'linear-gradient(160deg, #064e3b 0%, #0b9c87 100%)' }}>
        <div className="auth-left-logo">MedBridge</div>
        <div>
          <div className="auth-left-headline">The doctor<br/>portal for<br/>modern care.</div>
          <div className="auth-left-sub">Register once. Set your speciality, availability, and fee. Start seeing patients via video call.</div>
        </div>
        <div style={{ marginTop: 'auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {['Set your speciality & availability', 'Receive patient symptom reports before calls', 'Prescribe medications directly to patient profiles'].map((item, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: 'rgba(255,255,255,0.85)' }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, flexShrink: 0 }}>✓</div>
                {item}
              </div>
            ))}
          </div>
        </div>
        <div className="auth-left-tag">MedBridge care platform</div>
      </div>
      <div className="auth-right animate-up">
        <div className="auth-title">{mode === 'login' ? 'Doctor sign in' : 'Doctor registration'}</div>
        <div className="auth-sub">{mode === 'login' ? 'Sign in to your MedBridge doctor account.' : 'Create your doctor account.'}</div>
        {error && <div className="auth-error">{error}</div>}
        <div className="auth-form">
          {mode === 'register' && (
            <div className="form-group">
              <label className="form-label">Full name (with title)</label>
              <input className="form-input" placeholder="Dr. Full Name" value={name} onChange={e => setName(e.target.value)} />
            </div>
          )}
          <div className="form-group">
            <label className="form-label">Email address</label>
            <input className="form-input" type="email" placeholder="doctor@hospital.com" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Password</label>
            <input className="form-input" type="password" placeholder="••••••••" value={password}
              onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSubmit()} />
          </div>
          <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={handleSubmit} disabled={loading}>
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign in →' : 'Register as Doctor →'}
          </button>
        </div>
        <div className="auth-footer">
          {mode === 'login'
            ? <>New to MedBridge? <a href="#" onClick={() => { setMode('register'); setError(''); }}>Register as a doctor</a></>
            : <>Already have an account? <a href="#" onClick={() => { setMode('login'); setError(''); }}>Sign in</a></>}
        </div>
        <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--border)', textAlign: 'center' }}>
          <span style={{ fontSize: 14, color: 'var(--ink-3)' }}>Are you a patient? </span>
          <a href="/login" style={{ fontSize: 14, color: 'var(--teal)', fontWeight: 600, textDecoration: 'none' }}>Patient login →</a>
        </div>
      </div>
    </div>
  );
}

/* ============================================================
   MAIN TELEMEDICINE COMPONENT
   ============================================================ */
export function Telemedicine() {
  const { user, updateUser } = useAuth();
  const { language, speak } = useVoice() || { language: 'en-IN', speak: () => {} };
  const navigate = useNavigate();

  const [view, setView] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('doctorView') === 'edit') return 'doctor-edit';
    if (params.get('specialty')) return 'doctor-list';
    return 'lobby';
  });
  const [doctors, setDoctors] = useState([]);
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('specialty') || '');
  const [filterCat, setFilterCat] = useState('All');
  const [selectedDoc, setSelectedDoc] = useState(null);
  const [bookingDate, setBookingDate] = useState('');
  const [bookingTime, setBookingTime] = useState('');
  const [bookingConfirmed, setBookingConfirmed] = useState(false);
  const [activeBookingId, setActiveBookingId] = useState(null);
  const [rescheduleMode, setRescheduleMode] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [rescheduleMsg, setRescheduleMsg] = useState('');
  // Voice-assisted consultation notes
  const [consultDictation, setConsultDictation] = useState('');
  const [draftNotes, setDraftNotes] = useState(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [clinicianVerified, setClinicianVerified] = useState(false);
  const [patientSummaryConfirmed, setPatientSummaryConfirmed] = useState(false);
  const [complaint, setComplaint] = useState('');
  const [qaStep, setQaStep] = useState(0);
  const [qaAnswers, setQaAnswers] = useState({});
  const [multiSel, setMultiSel] = useState([]);
  const [qaComplete, setQaComplete] = useState(false);
  const [suggestedCat, setSuggestedCat] = useState('');
  // Call state
  const [callActive, setCallActive] = useState(false);
  const [callInfo, setCallInfo] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [jitsiLoaded, setJitsiLoaded] = useState(true); // plain iframe, no SDK needed
  const [patientCanJoin, setPatientCanJoin] = useState(false); // gated until doc sends join message
  const [doctorReadyAlert, setDoctorReadyAlert] = useState(null); // { doctorName, bookingId }
  const jitsiContainerRef = useRef(null);
  const jitsiApiRef = useRef(null);
  const timerRef = useRef(null);
  // Doctor portal
  const [isOnline, setIsOnline] = useState(false);

  // Sync isOnline from DB when doctor loads
  useEffect(() => {
    if (user?.role !== 'doctor' || !user?.id) return;
    supabase.from('doctors').select('online,last_seen_at').eq('id', user.id).single()
      .then(({ data }) => { if (data) setIsOnline(isDoctorActuallyOnline(data)); });
  }, [user?.role, user?.id]);

  // Restore confirmed booking state when patient lands on Consult tab
  useEffect(() => {
    if (!user?.id || user?.role === 'doctor') return;
    async function restoreBooking() {
      const { data } = await supabase
        .from('bookings')
        .select('*')
        .eq('patient_id', user.id)
        .in('status', ['confirmed', 'live-call'])
        .order('created_at', { ascending: false })
        .limit(1);
      if (!data?.[0]) return;
      const bk = data[0];
      const { data: doc } = await supabase
        .from('doctors')
        .select('*')
        .eq('id', bk.doctor_id)
        .single();
      if (!doc) return;
      setSelectedDoc({ ...doc, availableSlots: doc.available_slots || [] });
      setActiveBookingId(bk.id);
      setBookingDate(bk.date);
      setBookingTime(bk.time);
      setRescheduleDate(bk.date);
      setRescheduleTime(bk.time);
      setBookingConfirmed(true);
      setView('doctor-detail');
      // Always reset — the global poll will re-enable it if doctor is truly waiting
      setPatientCanJoin(false);
    }
    restoreBooking();
  }, [user?.id, user?.role]);
  const [activePatient, setActivePatient] = useState(null);
  const [prescription, setPrescription] = useState({ meds: [], notes: '' });
  const [newPrescMed, setNewPrescMed] = useState({ name: '', dose: '', times: '', days: '', type: '' });
  const [prescSaved, setPrescSaved] = useState(false);
  const [queue, setQueue] = useState([]);
  const [editForm, setEditForm] = useState(null);
  // Chat
  const [chatBooking, setChatBooking] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');

  async function loadChatMessages(bookingId) {
    const { data } = await supabase.from('chat_messages').select('*').eq('booking_id', bookingId).order('created_at', { ascending: true });
    setChatMessages(data || []);
  }

  async function sendChatMessage() {
    if (!chatInput.trim() || !chatBooking) return;
    await supabase.from('chat_messages').insert({
      booking_id: chatBooking.id, sender_id: user?.id,
      sender_name: user?.name, sender_role: user?.role, message: chatInput.trim()
    });
    setChatInput('');
    loadChatMessages(chatBooking.id);
  }

  const refreshDoctors = useCallback(async () => {
    try {
      const { data } = await supabase.from('doctors').select('*');
      if (data) setDoctors(
        data
          .filter(d => Array.isArray(d.available_slots) && d.available_slots.length > 0)
          .map(d => ({ ...normalizeDoctorPresence(d), availableSlots: d.available_slots || [], waitMin: 0 }))
      );
    } catch { setDoctors([]); }
  }, []);

  useEffect(() => {
    refreshDoctors();
    const id = setInterval(refreshDoctors, 4000);
    return () => clearInterval(id);
  }, [refreshDoctors]);

  useEffect(() => {
    if (user?.role !== 'doctor' || view !== 'doctor-edit' || editForm) return;
    const myProfile = doctors.find(d => d.id === user.id) || user.doctorProfile;
    if (myProfile) setEditForm({ ...myProfile });
  }, [user, view, editForm, doctors]);

  // Poll bookings queue for doctor
  useEffect(() => {
    async function refreshQueue() {
      if (!user?.id) return;
      try {
        const { data } = await supabase.from('bookings').select('*')
          .eq('doctor_id', user.id)
          .not('status', 'eq', 'completed')
          .order('created_at', { ascending: true });
        const seen = new Set();
        const deduped = (data || []).filter(b => {
          if (seen.has(b.patient_id)) return false;
          seen.add(b.patient_id);
          return true;
        });
        setQueue(deduped.map(b => ({ ...b, doctorId: b.doctor_id, patientName: b.patient_name, doctorName: b.doctor_name })));
      } catch {}
    }
    refreshQueue();
    const qid = setInterval(refreshQueue, 5000);
    return () => clearInterval(qid);
  }, [user?.id]);

  // Patient polls chat to detect doctor "joined" message — gates the join button
  useEffect(() => {
    if (view !== 'call' || user?.role === 'doctor' || !callInfo?.bookingId) return;
    async function checkDoctorJoined() {
      const { data } = await supabase.from('chat_messages')
        .select('message').eq('booking_id', callInfo.bookingId)
        .eq('sender_role', 'doctor').order('created_at', { ascending: false }).limit(10);
      if (data?.some(m => m.message.includes('has joined the conference room'))) {
        if (!patientCanJoin) {
          setPatientCanJoin(true);
          // Show browser notification + in-app toast
          if (Notification.permission === 'granted') {
            new Notification('Your doctor is ready!', { body: 'Dr. is waiting in the call. Go to Consult tab to join.', icon: '/favicon.ico' });
          } else if (Notification.permission !== 'denied') {
            Notification.requestPermission().then(p => {
              if (p === 'granted') new Notification('Your doctor is ready!', { body: 'Dr. is waiting in the call. Join now from the Consult tab.' });
            });
          }
        }
      }
    }
    checkDoctorJoined();
    const pid = setInterval(checkDoctorJoined, 3000);
    return () => clearInterval(pid);
  }, [view, user?.role, callInfo?.bookingId]);

  // Global poll — notify patient anywhere in the app when doctor joins
  useEffect(() => {
    if (user?.role === 'doctor' || !user?.id) return;
    async function checkAnyDoctorJoined() {
      const { data: activeBk } = await supabase.from('bookings').select('id, doctor_name, doctor_id')
        .eq('patient_id', user.id).eq('status', 'live-call').limit(1);
      if (!activeBk?.[0]) {
        setPatientCanJoin(false); // no active live-call session → keep gate closed
        return;
      }
      const bk = activeBk[0];
      const { data: msgs } = await supabase.from('chat_messages').select('message, created_at')
        .eq('booking_id', bk.id).eq('sender_role', 'doctor')
        .ilike('message', '%has joined the conference room%')
        .order('created_at', { ascending: false }).limit(1);
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
      if (msgs?.length > 0 && msgs[0].created_at > fiveMinutesAgo) {
        setDoctorReadyAlert({ doctorName: bk.doctor_name, bookingId: bk.id });
        setPatientCanJoin(true);
      }
    }
    checkAnyDoctorJoined();
    const gid = setInterval(checkAnyDoctorJoined, 4000);
    return () => clearInterval(gid);
  }, [user?.role, user?.id]);

  useEffect(() => {
    if (user?.role === 'doctor' && !user?.profileComplete) navigate('/doctor-setup');
  }, [user, navigate]);

  useEffect(() => {
    if (callActive) timerRef.current = setInterval(() => setElapsed(e => e + 1), 1000);
    else { clearInterval(timerRef.current); setElapsed(0); }
    return () => clearInterval(timerRef.current);
  }, [callActive]);

  // Plain iframe approach — no external SDK, no hanging

  const formatTime = s => `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;

  function joinCall(doc, bookingId = null) {
    const roomId = 'medbridgeapp' + (doc.id || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
    const jitsiUrl = `https://meet.jit.si/${roomId}#userInfo.displayName="${encodeURIComponent(user?.name || 'User')}"&config.prejoinPageEnabled=false&config.disableDeepLinking=true&config.startWithAudioMuted=false&config.startWithVideoMuted=false`;
    setCallInfo({ roomId, doctor_name: doc.name, doctorId: doc.id, bookingId });
    setPatientCanJoin(false);
    setDoctorReadyAlert(null);
    setView('call');
    setCallActive(true);
  }

  function endCall() {
    // Snapshot before clearing anything
    const patientSnapshot = activePatient
      || (queue.length > 0
        ? { name: queue[0].patientName || 'Patient', id: queue[0].id, patientId: queue[0].patient_id }
        : null);

    setCallInfo(null);
    setCallActive(false);
    setPrescription({ meds: [], notes: '' });

    if (user?.role === 'doctor') {
      setActivePatient(patientSnapshot);
      setView('post-call');
    } else {
      navigate('/medications');
    }
  }

  function detectCategory(text) {
    const low = text.toLowerCase();
    for (const entry of SYMPTOM_MAP) {
      if (entry.keywords.some(k => low.includes(k))) return entry.category;
    }
    return '';
  }

  function startQA() {
    if (!complaint.trim()) return;
    setSuggestedCat(detectCategory(complaint));
    setQaStep(0); setQaAnswers({}); setMultiSel([]); setQaComplete(false);
    setView('symptom-qa');
  }

  function answerQA(answer) {
    const q = SYMPTOM_QA[qaStep];
    const updated = { ...qaAnswers, [q.id]: answer };
    setQaAnswers(updated);
    if (qaStep + 1 >= SYMPTOM_QA.length) {
      setQaComplete(true); setFilterCat(suggestedCat || 'All'); setView('doctor-list');
    } else { setQaStep(s => s + 1); setMultiSel([]); }
  }

  function buildReport() {
    const lines = [`Chief Complaint: ${complaint}`];
    SYMPTOM_QA.forEach(q => { if (qaAnswers[q.id]) lines.push(`${q.q}: ${qaAnswers[q.id]}`); });
    return lines.join('\n');
  }

  const categories = ['All', ...Array.from(new Set(doctors.map(d => d.category)))];
  const filtered = doctors.filter(d => {
    const matchCat = filterCat === 'All' || d.category === filterCat;
    const matchSearch = !search || d.name.toLowerCase().includes(search.toLowerCase()) ||
      d.specialty.toLowerCase().includes(search.toLowerCase()) || (d.bio || '').toLowerCase().includes(search.toLowerCase());
    return matchCat && matchSearch;
  });

  const today = new Date();
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today); d.setDate(today.getDate() + i);
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  });

  async function generateVoiceConsultDraft(dictatedText) {
    if (!dictatedText.trim()) return;
    setDraftBusy(true);
    try {
      const res = await draftConsultationNotes({
        dictation: dictatedText.trim(),
        language,
        patientName: activePatient?.name || 'Patient',
        chiefComplaint: complaint || '',
      });
      setDraftNotes(res);
      setClinicianVerified(false);
    } catch (err) {
      alert(err.message || 'Could not structure consultation notes.');
    } finally {
      setDraftBusy(false);
    }
  }

  function applyVerifiedDraft() {
    if (!draftNotes?.draft || !clinicianVerified) return;
    const d = draftNotes.draft;
    const noteText = [
      d.chief_complaint ? `Chief Complaint: ${d.chief_complaint}` : '',
      d.assessment_draft ? `Clinician-Verified Assessment: ${d.assessment_draft}` : '',
      d.follow_up_instructions ? `Follow-up Instructions: ${d.follow_up_instructions}` : '',
      d.patient_plain_summary ? `Patient Summary: ${d.patient_plain_summary}` : '',
    ].filter(Boolean).join('\n');
    setPrescription(prev => ({
      meds: Array.isArray(d.medications_draft) && d.medications_draft.length > 0
        ? [...prev.meds, ...d.medications_draft]
        : prev.meds,
      notes: noteText || prev.notes,
    }));
  }

  function addPrescMed() {
    if (!newPrescMed.name.trim()) return;
    setPrescription(p => ({ ...p, meds: [...p.meds, { ...newPrescMed }] }));
    setNewPrescMed({ name: '', dose: '', times: '', days: '', type: '' });
  }

  async function savePrescription() {
    try {
      // Step 1: resolve patientId — use activePatient, fallback to most recent booking
      let patientId = activePatient?.patientId || null;
      let patientName = activePatient?.name || 'Patient';
      if (!patientId) {
        const { data: fallbackBk } = await supabase
          .from('bookings').select('patient_id, patient_name, id')
          .eq('doctor_id', user?.id)
          .in('status', ['live-call', 'completed'])
          .order('created_at', { ascending: false }).limit(1);
        if (fallbackBk?.[0]) {
          patientId = fallbackBk[0].patient_id;
          patientName = fallbackBk[0].patient_name || 'Patient';
        }
      }

      // Step 2: save prescription record
      await supabase.from('prescriptions').insert({
        doctor_id: user?.id, patient_id: patientId,
        doctor_name: user?.name, patient_name: patientName,
        meds: prescription.meds, notes: prescription.notes,
      });

      // Step 3: push each med directly into patient's medications table
      if (patientId && prescription.meds.length > 0) {
        for (const m of prescription.meds) {
          const times = m.times ? m.times.split(',').map(t => t.trim()).filter(Boolean) : ['As directed'];
          const { error: medErr } = await supabase.from('medications').insert({
            patient_id: patientId,
            name: m.name,
            dose: m.dose || 'As prescribed',
            times,
            taken: times.map(() => false),
            type: (m.type || 'Prescribed') + ' by ' + (user?.name || 'Doctor') + ' · ' + (m.days || 'As directed'),
            prescribed: true,
          });
          if (medErr) console.error('Med insert error:', medErr);
        }
      }

      // Step 4: health timeline entry — write to Supabase
      let symptomReport = '';
      try {
        const { data: bkReport } = await supabase
          .from('bookings').select('report')
          .eq('patient_id', patientId)
          .order('created_at', { ascending: false }).limit(1);
        if (bkReport?.[0]?.report) symptomReport = bkReport[0].report;
      } catch {}
      await supabase.from('health_timeline').insert({
        patient_id: patientId,
        event: `Teleconsultation with ${user?.name}`,
        description: [
          symptomReport ? `Symptom Report:\n${symptomReport}` : '',
          `Prescribed: ${prescription.meds.map(m => `${m.name} ${m.dose || ''} (${m.times || 'as directed'}) for ${m.days || 'as directed'}`).join(', ') || 'See notes'}.`,
          prescription.notes ? `Notes: ${prescription.notes}` : '',
        ].filter(Boolean).join('\n\n'),
        highlight: false,
        date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
      });

      // Step 5: find the booking (live-call OR just completed), send chat + mark done
      const { data: activeBk } = await supabase.from('bookings').select('id')
        .eq('doctor_id', user?.id)
        .in('status', ['live-call', 'completed'])
        .order('created_at', { ascending: false }).limit(1);
      if (draftNotes?.draft && clinicianVerified && patientId) {
        try {
          await supabase.from('consultation_notes').insert({
            booking_id: activeBk?.[0]?.id || null,
            patient_id: patientId,
            doctor_id: user?.id,
            raw_dictation: consultDictation,
            structured_draft: draftNotes.draft,
            patient_summary: draftNotes.draft.patient_plain_summary || '',
            clinician_verified: true,
            verified_at: new Date().toISOString(),
            language,
          });
        } catch {}
      }
      if (activeBk?.[0]) {
        const medSummary = prescription.meds.map(m => `• ${m.name} ${m.dose || ''} — ${m.times} for ${m.days || 'as directed'}`).join('\n');
        await supabase.from('chat_messages').insert({
          booking_id: activeBk[0].id, sender_id: user?.id,
          sender_name: user?.name, sender_role: 'doctor',
          message: `📋 Prescription issued:\n\n${medSummary}${prescription.notes ? '\n\n📝 Notes: ' + prescription.notes : ''}\n\nThese medications have been added to your Medications tab automatically.`,
        });
        await supabase.from('bookings').update({ status: 'completed' }).eq('id', activeBk[0].id);
      }

      setPrescSaved(true);
      setTimeout(() => {
        setPrescSaved(false);
        setView('doctor-portal');
        setPrescription({ meds: [], notes: '' });
        setActivePatient(null);
      }, 2200);
    } catch (e) { console.error('savePrescription error:', e); }
  }

  async function toggleOnline() {
    const next = !isOnline;
    setIsOnline(next);
    if (user?.role === 'doctor') {
      const patch = next
        ? { online: true, last_seen_at: new Date().toISOString() }
        : { online: false };
      await supabase.from('doctors').update(patch).eq('id', user.id);
      refreshDoctors();
    }
  }

  useEffect(() => {
    if (user?.role !== 'doctor' || !user?.id) return;
    const goOffline = () => supabase.from('doctors').update({ online: false }).eq('id', user.id);
    window.addEventListener('beforeunload', goOffline);
    return () => {
      window.removeEventListener('beforeunload', goOffline);
      // Do NOT call goOffline() here — React runs this cleanup on every re-render,
      // not just on actual page close, which was silently toggling the doctor offline.
    };
  }, [user?.role, user?.id]);

  useEffect(() => {
    if (user?.role !== 'doctor' || !user?.id || !isOnline) return;

    const heartbeat = () => {
      supabase.from('doctors').update({
        online: true,
        last_seen_at: new Date().toISOString(),
      }).eq('id', user.id);
    };

    let hiddenTimer = null;

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        // Wait 60s before going offline — switching tabs should not disconnect
        hiddenTimer = setTimeout(() => {
          heartbeat();
        }, 60_000);
      } else {
        // Tab came back — cancel offline timer and send immediate heartbeat
        if (hiddenTimer) { clearTimeout(hiddenTimer); hiddenTimer = null; }
        heartbeat();
      }
    };

    heartbeat();
    const heartbeatId = setInterval(heartbeat, 10_000);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', heartbeat);
    window.addEventListener('online', heartbeat);

    return () => {
      clearInterval(heartbeatId);
      if (hiddenTimer) clearTimeout(hiddenTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', heartbeat);
      window.removeEventListener('online', heartbeat);
    };
  }, [user?.role, user?.id, isOnline]);

  async function saveEdit() {
    if (!editForm) return;
    await supabase.from('doctors').update({
      specialty: editForm.specialty, category: editForm.category,
      experience: editForm.experience, fee: editForm.fee, bio: editForm.bio,
      languages: editForm.languages || [], available_slots: editForm.availableSlots || [],
    }).eq('id', user.id);
    await updateUser({ doctorProfile: { ...(user.doctorProfile || {}), ...editForm } });
    refreshDoctors();
    setView('doctor-portal');
  }

  /* Queue info widget for patient */
  function QueueInfo({ doctorId, userId }) {
    const [queueData, setQueueData] = useState({ position: null, total: 0, slotCount: 0 });
    useEffect(() => {
      async function fetch() {
        const { data } = await supabase.from('bookings').select('*')
          .eq('doctor_id', doctorId).in('status', ['confirmed', 'live-call'])
          .order('created_at', { ascending: true });
        if (!data) return;
        const liveQueue = data.filter(b => b.status === 'live-call');
        const confirmed = data.filter(b => b.status === 'confirmed');
        const myPos = confirmed.findIndex(b => b.patient_id === userId);
        setQueueData({ position: myPos >= 0 ? myPos + 1 : null, total: liveQueue.length, slotCount: confirmed.length });
      }
      fetch();
      const id = setInterval(fetch, 5000);
      return () => clearInterval(id);
    }, [doctorId, userId]);
    return (
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, padding: '12px 16px', background: 'var(--teal-soft)', borderRadius: 10, border: '1px solid var(--teal)', textAlign: 'center' }}>
          <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--teal)' }}>{queueData.total}</div>
          <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>in session now</div>
        </div>
        <div style={{ flex: 1, padding: '12px 16px', background: 'var(--surface-2)', borderRadius: 10, border: '1px solid var(--border)', textAlign: 'center' }}>
          <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--ink-1)' }}>{queueData.slotCount}</div>
          <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>slots booked</div>
        </div>
        {queueData.position !== null && (
          <div style={{ flex: 1, padding: '12px 16px', background: '#fef3c7', borderRadius: 10, border: '1px solid #f59e0b', textAlign: 'center' }}>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#d97706' }}>#{queueData.position}</div>
            <div style={{ fontSize: 12, color: '#92400e' }}>your position</div>
          </div>
        )}
      </div>
    );
  }

  /* ── GLOBAL DOCTOR READY TOAST ── */
  const DoctorReadyToast = doctorReadyAlert && view !== 'call' && (
    <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 9999, background: '#0f172a', color: 'white', borderRadius: 14, padding: '16px 20px', boxShadow: '0 8px 32px rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', gap: 14, maxWidth: 340, border: '1px solid #10b981' }}>
      <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Stethoscope size={21} color="white" />
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>{doctorReadyAlert.doctorName} is in the call!</div>
        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 10 }}>Your doctor is waiting. Join now from the Consult tab.</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => { setView('lobby'); setBookingConfirmed(true); setDoctorReadyAlert(null); }}
            style={{ fontSize: 12, fontWeight: 700, padding: '6px 14px', borderRadius: 8, background: '#10b981', color: 'white', border: 'none', cursor: 'pointer' }}>
            Go to Consult →
          </button>
          <button onClick={() => setDoctorReadyAlert(null)}
            style={{ fontSize: 12, padding: '6px 10px', borderRadius: 8, background: 'transparent', color: '#64748b', border: '1px solid #334155', cursor: 'pointer' }}>
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );

  /* ── DOCTOR-PATIENT CHAT ── */
  if (view === 'doctor-chat' && chatBooking) {
    return (
      <div className="page">
        <div className="container" style={{ maxWidth: 680 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setView(user?.role === 'doctor' ? 'doctor-portal' : 'lobby')}>← Back</button>
            <div>
              <div style={{ fontWeight: 700, fontSize: 18 }}>Chat with {chatBooking.patientName || chatBooking.patient_name || 'Patient'}</div>
              <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>{chatBooking.reason || 'Consultation'}</div>
            </div>
          </div>
          <div className="card" style={{ marginBottom: 16, minHeight: 400 }}>
            <div className="card-body" style={{ maxHeight: 400, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
              {chatMessages.length === 0 && (
                <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--ink-3)', fontSize: 14 }}>No messages yet. Start the conversation.</div>
              )}
              {chatMessages.map((msg, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: msg.sender_id === user?.id ? 'flex-end' : 'flex-start' }}>
                  <div style={{ maxWidth: '70%', padding: '10px 16px', borderRadius: 16, background: msg.sender_id === user?.id ? 'var(--teal)' : 'var(--surface-2)', color: msg.sender_id === user?.id ? 'white' : 'var(--ink-1)', fontSize: 14, lineHeight: 1.5 }}>
                    <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 4, fontWeight: 600 }}>{msg.sender_name} · {msg.sender_role === 'doctor' ? 'Doctor' : 'Patient'}</div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{msg.message}</div>
                    <div style={{ fontSize: 10, opacity: 0.5, marginTop: 4, textAlign: 'right' }}>{new Date(msg.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <input className="form-input" style={{ flex: 1, marginBottom: 0 }} placeholder="Type or dictate a message…" value={chatInput}
              onChange={e => setChatInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') sendChatMessage(); }} />
            <button className="btn btn-primary" onClick={sendChatMessage} disabled={!chatInput.trim()}>Send</button>
          </div>
          <div style={{ marginTop: 12 }}>
            <VoiceCaptureBar
              compact
              contextMode="consultation"
              value={chatInput}
              onChange={setChatInput}
              submitLabel="Send Voice Message"
              onSubmit={async (spoken) => {
                if (!spoken.trim() || !chatBooking) return;
                await supabase.from('chat_messages').insert({
                  booking_id: chatBooking.id, sender_id: user?.id,
                  sender_name: user?.name, sender_role: user?.role, message: spoken.trim(),
                });
                setChatInput('');
                loadChatMessages(chatBooking.id);
              }}
              placeholder="Speak or use Wispr Flow OS dictation for consultation messages…"
            />
          </div>
          {user?.role !== 'doctor' && chatMessages.some(m => m.sender_role === 'doctor' && m.message.includes('Prescription issued')) && (
            <div style={{ marginTop: 12, padding: '12px 14px', borderRadius: 10, background: patientSummaryConfirmed ? 'var(--emerald-soft)' : 'var(--teal-soft)', border: '1px solid var(--teal-mid)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13, color: 'var(--ink-1)', fontWeight: 600 }}>
                {patientSummaryConfirmed ? '✓ You confirmed understanding of your doctor’s follow-up instructions.' : 'Have you understood your prescription and follow-up instructions?'}
              </div>
              {!patientSummaryConfirmed && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={async () => {
                    setPatientSummaryConfirmed(true);
                    await supabase.from('chat_messages').insert({
                      booking_id: chatBooking.id, sender_id: user?.id,
                      sender_name: user?.name, sender_role: user?.role,
                      message: '✓ Patient confirmed understanding of follow-up instructions and medications.',
                    });
                    loadChatMessages(chatBooking.id);
                  }}
                >
                  Confirm Summary
                </button>
              )}
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
            {user?.role === 'doctor' && (
              <button className="btn btn-primary btn-sm" onClick={() => {
                setActivePatient({ name: chatBooking.patientName || 'Patient', id: chatBooking.id, patientId: chatBooking.patient_id });
                joinCall({ id: user?.id, name: user?.name }, chatBooking.id);
              }}><Video size={14} /> Switch to Video Call</button>
            )}
            {user?.role !== 'doctor' && (() => {
              const doctorJoined = chatMessages.some(m => m.sender_role === 'doctor' && m.message.includes('has joined the conference room'));
              return (
                <button
                  className="btn btn-primary btn-sm"
                  style={{ background: doctorJoined ? '#10b981' : '#334155', cursor: doctorJoined ? 'pointer' : 'not-allowed', opacity: doctorJoined ? 1 : 0.6 }}
                  disabled={!doctorJoined}
                  onClick={async () => {
                    if (!doctorJoined) return;
                    const { data } = await supabase.from('bookings').select('*')
                      .eq('patient_id', user?.id)
                      .eq('doctor_id', chatBooking.doctor_id)
                      .eq('status', 'live-call')
                      .order('created_at', { ascending: false }).limit(1);
                    if (data?.[0]) joinCall({ id: chatBooking.doctor_id, name: chatBooking.doctorName || chatBooking.doctor_name }, data[0].id);
                  }}>
                  {doctorJoined ? <><Video size={14} /> Join Conference Now</> : <><LockKeyhole size={14} /> Waiting for doctor</>}
                </button>
              );
            })()}
            <button className="btn btn-secondary btn-sm" onClick={() => loadChatMessages(chatBooking.id)}><RefreshCw size={14} /> Refresh</button>
          </div>
        </div>
      </div>
    );
  }


  /* ── PATIENT: WAITING FOR PRESCRIPTION ── */
  if (view === 'waiting-presc') {
    return (
      <div className="page">
        <div className="container" style={{ maxWidth: 600 }}>
          <div style={{ textAlign: 'center', padding: '60px 0 32px' }}>
            <Pill size={54} color="var(--teal)" style={{ marginBottom: 16 }} />
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 28, marginBottom: 12 }}>Call ended</h1>
            <p style={{ color: 'var(--ink-2)', fontSize: 15, marginBottom: 32, lineHeight: 1.7 }}>
              Your consultation is complete. Your doctor will send a prescription shortly — it will appear in your <strong>Medications</strong> tab automatically.
            </p>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn btn-primary btn-lg" onClick={() => { window.location.href = '/medications'; }}>
                <Pill size={18} /> Go to Medications
              </button>
              <button className="btn btn-secondary" onClick={() => setView('lobby')}>
                Back to Consult
              </button>
            </div>
          </div>

          <div className="card animate-up" style={{ background: 'var(--teal-soft)', border: '1px solid var(--teal)' }}>
            <div className="card-body" style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <Clock size={30} color="var(--teal)" style={{ flexShrink: 0 }} />
              <div>
                <div style={{ fontWeight: 700, color: 'var(--teal-dark)', marginBottom: 4 }}>Waiting for prescription</div>
                <div style={{ fontSize: 14, color: 'var(--ink-2)', lineHeight: 1.6 }}>
                  Once your doctor issues the prescription, all medications will be added to your Medications tab automatically. You'll see them the next time you open that page.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ── POST CALL: PRESCRIPTION ── */
  if (view === 'post-call') {
    return (
      <div className="page">
        <div className="container" style={{ maxWidth: 680 }}>
          {complaint && (
            <div className="card animate-up delay-1" style={{ marginBottom: 20, background: 'var(--teal-soft)', border: '1px solid var(--teal)' }}>
              <div className="card-header"><div style={{ fontWeight: 700, color: 'var(--teal-dark)' }}>📋 Patient Symptom Report</div></div>
              <div className="card-body">
                <pre style={{ margin: 0, fontFamily: 'inherit', fontSize: 14, whiteSpace: 'pre-wrap', color: 'var(--ink-1)', lineHeight: 1.7 }}>{buildReport()}</pre>
              </div>
            </div>
          )}

          {/* Voice-Assisted Consultation Note Drafter */}
          <div className="card animate-up delay-1" style={{ marginBottom: 20, border: '1.5px solid var(--teal-mid)' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontWeight: 700 }}>Voice-Assisted Consultation Notes</div>
              <span className="badge badge-amber">Clinician Verification Required</span>
            </div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-2)' }}>
                Dictate your post-call findings and follow-up plan (via mic or Wispr Flow OS). MedBridge structures a <strong>draft</strong> — you must verify before sending to the patient.
              </p>
              <VoiceCaptureBar
                compact
                contextMode="consultation"
                value={consultDictation}
                onChange={setConsultDictation}
                disabled={draftBusy}
                submitLabel={draftBusy ? 'Structuring Draft…' : 'Generate Draft Notes'}
                onSubmit={generateVoiceConsultDraft}
                placeholder="e.g. Patient has viral pharyngitis for 3 days, afebrile today. Advise Paracetamol 500mg SOS, warm saline gargles, review in 4 days if fever returns."
              />

              {draftNotes && (
                <div style={{ padding: 14, borderRadius: 12, background: '#fffbeb', border: '1.5px solid #f59e0b', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#92400e', textTransform: 'uppercase' }}>
                    {draftNotes.warning}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--ink-1)', lineHeight: 1.6 }}>
                    <div><strong>Chief Complaint:</strong> {draftNotes.draft?.chief_complaint}</div>
                    <div><strong>Assessment Draft:</strong> {draftNotes.draft?.assessment_draft}</div>
                    <div><strong>Follow-up Instructions:</strong> {draftNotes.draft?.follow_up_instructions}</div>
                    <div><strong>Patient Summary:</strong> {draftNotes.draft?.patient_plain_summary}</div>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: '#78350f', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={clinicianVerified}
                      onChange={e => setClinicianVerified(e.target.checked)}
                    />
                    I have reviewed and clinically verified this AI-generated draft
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!clinicianVerified}
                    onClick={applyVerifiedDraft}
                  >
                    Apply Verified Draft to Prescription & Notes
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="card animate-up delay-1" style={{ marginBottom: 20 }}>
            <div className="card-header"><div style={{ fontWeight: 700 }}>Medications <span style={{ fontSize: 13, color: 'var(--ink-3)', fontWeight: 400 }}>· Prescribed by {user?.name}</span></div></div>
            <div className="card-body">
              {prescription.meds.length === 0 && <div style={{ fontSize: 14, color: 'var(--ink-3)', marginBottom: 16 }}>No medications added yet.</div>}
              {prescription.meds.map((m, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{m.name} — {m.dose}</div>
                    <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>{m.type && `${m.type} · `}{m.times} · {m.days || 'As directed'}</div>
                  </div>
                  <button onClick={() => setPrescription(p => ({ ...p, meds: p.meds.filter((_, j) => j !== i) }))}
                    style={{ fontSize: 12, color: '#dc2626', background: 'none', border: 'none', cursor: 'pointer' }}>Remove</button>
                </div>
              ))}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 16 }}>
                {[
                  { label: 'Medicine name *', key: 'name', placeholder: 'e.g. Paracetamol' },
                  { label: 'Dose', key: 'dose', placeholder: 'e.g. 500 mg' },
                  { label: 'Medicine type', key: 'type', placeholder: 'e.g. Antibiotic' },
                  { label: 'Duration', key: 'days', placeholder: 'e.g. 5 days' },
                ].map(({ label, key, placeholder }) => (
                  <div className="form-group" key={key}>
                    <label className="form-label">{label}</label>
                    <input className="form-input" placeholder={placeholder}
                      value={newPrescMed[key]} onChange={e => setNewPrescMed(p => ({ ...p, [key]: e.target.value }))} />
                  </div>
                ))}
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label">Timing (comma separated)</label>
                  <input className="form-input" placeholder="8:00 AM, 2:00 PM, 9:00 PM"
                    value={newPrescMed.times} onChange={e => setNewPrescMed(p => ({ ...p, times: e.target.value }))} />
                </div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={addPrescMed} style={{ marginTop: 8 }}>+ Add medication</button>
            </div>
          </div>
          <div className="card animate-up delay-2" style={{ marginBottom: 20 }}>
            <div className="card-header"><div style={{ fontWeight: 700 }}>Clinical Notes</div></div>
            <div className="card-body">
              <textarea className="form-input" style={{ minHeight: 100, resize: 'none', width: '100%', boxSizing: 'border-box', marginBottom: 0 }}
                placeholder="e.g. Take with food. Return if fever persists beyond 3 days."
                value={prescription.notes} onChange={e => setPrescription(p => ({ ...p, notes: e.target.value }))} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <button className="btn btn-primary btn-lg" style={{ flex: 1 }} onClick={savePrescription} disabled={prescription.meds.length === 0}>
              {prescSaved ? '✓ Sent to patient!' : 'Send Prescription to Patient →'}
            </button>
            <button className="btn btn-secondary" onClick={async () => {
              // Even if skipped, mark booking completed to clean queue
              const { data: activeBk } = await supabase.from('bookings').select('id').eq('doctor_id', user?.id).eq('status', 'live-call').order('created_at', { ascending: false }).limit(1);
              if (activeBk?.[0]) await supabase.from('bookings').update({ status: 'completed' }).eq('id', activeBk[0].id);
              setView('doctor-portal'); setActivePatient(null);
            }}>Skip</button>
          </div>
        </div>
      </div>
    );
  }

  /* ── DOCTOR PORTAL ── */
  if (user?.role === 'doctor' && view !== 'call' && view !== 'post-call' && view !== 'doctor-chat' && view !== 'waiting-presc') {
    const myProfile = doctors.find(d => d.id === user.id) || user.doctorProfile;

    if (view === 'doctor-edit' && editForm) {
      return (
        <div className="page">
          <div className="container" style={{ maxWidth: 640 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 28 }}>
              <button className="btn btn-secondary btn-sm" onClick={() => setView('doctor-portal')}>← Back</button>
              <h1 className="page-title" style={{ fontSize: 24, margin: 0 }}>Edit Profile</h1>
            </div>
            <div className="card animate-up">
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="form-group">
                  <label className="form-label">Specialty</label>
                  <select className="form-input" value={editForm.specialty} onChange={e => setEditForm(f => ({ ...f, specialty: e.target.value, category: SPECIALTY_CATEGORY[e.target.value] || 'General' }))}>
                    {SPECIALTIES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Experience</label>
                  <input className="form-input" value={editForm.experience} onChange={e => setEditForm(f => ({ ...f, experience: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Consultation fee</label>
                  <input className="form-input" value={editForm.fee} onChange={e => setEditForm(f => ({ ...f, fee: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Bio</label>
                  <textarea className="form-input" style={{ minHeight: 90, resize: 'none' }} value={editForm.bio} onChange={e => setEditForm(f => ({ ...f, bio: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Languages</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {ALL_LANGUAGES.map(lang => {
                      const sel = (editForm.languages || []).includes(lang);
                      return (
                        <button key={lang} onClick={() => setEditForm(f => ({ ...f, languages: sel ? f.languages.filter(l => l !== lang) : [...(f.languages || []), lang] }))}
                          style={{ padding: '6px 14px', borderRadius: 20, border: sel ? '2px solid var(--teal)' : '1px solid var(--border)', background: sel ? 'var(--teal-soft)' : 'var(--surface-2)', cursor: 'pointer', fontSize: 13, fontWeight: sel ? 700 : 400, color: 'var(--ink-1)' }}>
                          {sel ? '✓ ' : ''}{lang}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Available time slots</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {DEFAULT_SLOTS.map(slot => {
                      const sel = (editForm.availableSlots || []).includes(slot);
                      return (
                        <button key={slot} onClick={() => setEditForm(f => ({ ...f, availableSlots: sel ? f.availableSlots.filter(s => s !== slot) : [...(f.availableSlots || []), slot] }))}
                          style={{ padding: '7px 14px', borderRadius: 8, border: sel ? '2px solid var(--teal)' : '1px solid var(--border)', background: sel ? 'var(--teal-soft)' : 'var(--surface-2)', cursor: 'pointer', fontSize: 13, fontWeight: sel ? 700 : 400, color: 'var(--ink-1)' }}>
                          {sel ? '✓ ' : ''}{slot}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button className="btn btn-primary btn-lg" onClick={saveEdit}>Save changes →</button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="page">
        <div className="container">
          <div className="page-head animate-up">
            <div>
              <div className="section-eyebrow" style={{ marginBottom: 10 }}>Doctor Portal</div>
              <h1 className="page-title">Teleconsult Dashboard</h1>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button className="btn btn-secondary btn-sm" onClick={() => { setEditForm(myProfile ? { ...myProfile } : null); setView('doctor-edit'); }}>Edit Profile</button>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 10, height: 10, borderRadius: '50%', background: isOnline ? '#10b981' : '#6b7a95' }}></div>
                <span style={{ fontSize: 14, color: 'var(--ink-2)', fontWeight: 600 }}>{isOnline ? 'Online' : 'Offline'}</span>
              </div>
              <button className="btn btn-primary btn-sm" onClick={toggleOnline}>{isOnline ? 'Go Offline' : 'Go Online'}</button>
            </div>
          </div>

          {myProfile && (
            <div className="card animate-up delay-1" style={{ marginBottom: 24 }}>
              <div className="card-body">
                <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                  <div style={{ width: 60, height: 60, borderRadius: '50%', background: 'linear-gradient(135deg,var(--teal),#059669)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, color: 'white', fontWeight: 700, flexShrink: 0 }}>
                    {myProfile.avatar}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 18 }}>{myProfile.name}</div>
                    <div style={{ fontSize: 14, color: 'var(--ink-3)', marginTop: 2 }}>{myProfile.specialty} · {myProfile.experience} · {myProfile.fee}</div>
                    <div style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 4 }}>Speaks: {(myProfile.languages || []).join(', ')}</div>
                    <div style={{ fontSize: 13, color: 'var(--teal)', marginTop: 4 }}>{(myProfile.availableSlots || []).length} time slots available</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="card animate-up delay-2">
            <div className="card-header">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 700 }}>Upcoming Appointments</div>
                <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>
                  {queue.filter(p => p.status === 'live-call').length} in session · {queue.filter(p => p.status === 'confirmed').length} booked
                </div>
              </div>
            </div>
            <div className="card-body">
              {queue.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--ink-3)' }}>No appointments yet. Go online so patients can book with you.</div>
              ) : queue.map((p, i) => (
                <div key={i} style={{ padding: '16px 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>#{i + 1} · {p.patientName || p.name || 'Patient'}</div>
                      <div style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 2 }}>{p.date} at {p.time}</div>
                      <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 4 }}>{p.reason || 'General consultation'}</div>
                      <div style={{ fontSize: 12, color: p.status === 'live-call' ? '#10b981' : 'var(--ink-3)', marginTop: 2, fontWeight: 600 }}>
                        {p.status === 'live-call' ? 'In session' : 'Scheduled'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
                      <button className="btn btn-primary btn-sm"
                        onClick={async () => {
                          // Set activePatient FIRST — this is what prescription needs
                          const patient = { name: p.patientName || 'Patient', id: p.id, patientId: p.patient_id };
                          setActivePatient(patient);
                          await supabase.from('bookings').update({ status: 'live-call' }).eq('id', p.id);
                          await supabase.from('chat_messages').insert({
                            booking_id: p.id, sender_id: user.id,
                            sender_name: user.name, sender_role: 'doctor',
                            message: `${user.name} is joining the conference now. Please open your MedBridge Consult tab and click "Join Conference" to connect.`,
                          });
                          joinCall({ id: p.doctor_id || user.id, name: user?.name }, p.id);
                          setTimeout(async () => {
                            await supabase.from('chat_messages').insert({
                              booking_id: p.id, sender_id: user.id,
                              sender_name: user.name, sender_role: 'doctor',
                              message: `${user.name} has joined the conference room. You can now join — click "Join Conference" in your Consult tab. The session has begun.`,
                            });
                          }, 4000);
                        }}>
                        <Video size={14} /> Start Call
                      </button>
                      <button className="btn btn-secondary btn-sm" style={{ fontSize: 12 }}
                        onClick={() => { setChatBooking(p); setChatMessages([]); loadChatMessages(p.id); setView('doctor-chat'); }}>
                        <MessageCircle size={14} /> Chat
                      </button>
                      <button style={{ fontSize: 11, color: '#6b7a95', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                        onClick={async () => { await supabase.from('bookings').update({ status: 'completed' }).eq('id', p.id); }}>
                        Mark Done
                      </button>
                    </div>
                  </div>
                  {p.report && (
                    <div style={{ background: 'var(--teal-soft)', borderRadius: 8, padding: '10px 14px', fontSize: 13, color: 'var(--ink-2)', marginTop: 8 }}>
                      <div style={{ fontWeight: 700, color: 'var(--teal-dark)', marginBottom: 4 }}>Patient Symptom Report</div>
                      <pre style={{ margin: 0, fontFamily: 'inherit', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{p.report}</pre>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ── VIDEO CALL — EMBEDDED JITSI ── */
  if (view === 'call') {
    const roomId = callInfo?.roomId || '';
    const jitsiSrc = `https://meet.jit.si/${roomId}#userInfo.displayName="${encodeURIComponent(user?.name || 'User')}"&config.prejoinPageEnabled=false&config.disableDeepLinking=true&config.startWithAudioMuted=false&config.startWithVideoMuted=false&interfaceConfig.SHOW_JITSI_WATERMARK=false&interfaceConfig.TOOLBAR_BUTTONS=["microphone","camera","hangup"]`;
    return (
      <div className="page">
        <div className="container" style={{ maxWidth: 900, paddingTop: 20 }}>
          {/* Embedded Jitsi */}
          <div style={{ borderRadius: 16, overflow: 'hidden', border: '1px solid #1e293b', background: '#0f172a', position: 'relative' }}>
            <iframe
              src={jitsiSrc}
              allow="camera; microphone; fullscreen; display-capture"
              style={{ width: '100%', height: 500, border: 'none', display: 'block' }}
              title="MedBridge Consultation"
            />
            {/* Bottom bar overlaid */}
            <div style={{ background: 'rgba(15,23,42,0.95)', borderTop: '1px solid #1e293b', padding: '14px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#10b981', boxShadow: '0 0 6px #10b981' }} />
                <span style={{ color: '#94a3b8', fontSize: 14, fontWeight: 600 }}>Connected</span>
                <span style={{ color: '#475569', fontSize: 13, marginLeft: 8 }}>Session: {formatTime(elapsed)}</span>
              </div>
              <button
                onClick={endCall}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 20px', background: '#dc2626', color: 'white', border: 'none', borderRadius: 8, fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                {user?.role === 'doctor' ? 'Complete consultation & digital prescription' : 'Complete consultation & digital prescription'}
              </button>
            </div>
          </div>
          {/* Doctor note */}
          {user?.role !== 'doctor' && !patientCanJoin && (
            <div style={{ marginTop: 16, padding: '12px 18px', background: '#fef3c7', borderRadius: 10, border: '1px solid #f59e0b', fontSize: 14, color: '#92400e' }}>
              <Clock size={16} /> Waiting for your doctor to join the room…
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ── SYMPTOM Q&A ── */
  if (view === 'symptom-qa') {
    const q = SYMPTOM_QA[qaStep];
    return (
      <div className="page">
        <div className="container" style={{ maxWidth: 620 }}>
          <div className="page-head animate-up">
            <div>
              <div className="section-eyebrow" style={{ marginBottom: 10 }}>Symptom Assessment</div>
              <h1 className="page-title" style={{ fontSize: 26 }}>Quick health questionnaire</h1>
            </div>
          </div>
          <div style={{ height: 6, background: 'var(--surface-2)', borderRadius: 3, marginBottom: 32, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${(qaStep / SYMPTOM_QA.length) * 100}%`, background: 'var(--teal)', borderRadius: 3, transition: 'width .4s' }}></div>
          </div>
          <div className="card animate-up">
            <div className="card-body">
              <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 8 }}>Question {qaStep + 1} of {SYMPTOM_QA.length}</div>
              <div style={{ fontSize: 19, fontWeight: 700, marginBottom: 24, lineHeight: 1.4 }}>{q.q}</div>
              {q.type === 'text' && (
                <div>
                  <textarea className="form-input" style={{ minHeight: 80, resize: 'none' }} placeholder="Type your answer…"
                    onChange={e => setQaAnswers(a => ({ ...a, [q.id]: e.target.value }))} value={qaAnswers[q.id] || ''} />
                  <button className="btn btn-primary" style={{ marginTop: 12, width: '100%' }} onClick={() => answerQA(qaAnswers[q.id] || 'Not specified')}>Next →</button>
                </div>
              )}
              {q.type === 'options' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {q.options.map(opt => (
                    <button key={opt} onClick={() => answerQA(opt)}
                      style={{ textAlign: 'left', padding: '13px 18px', borderRadius: 10, border: '1.5px solid var(--border)', background: 'var(--surface-2)', cursor: 'pointer', fontSize: 15, fontWeight: 500, color: 'var(--ink-1)' }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--teal)'; e.currentTarget.style.background = 'var(--teal-soft)'; }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.background = 'var(--surface-2)'; }}>
                      {opt}
                    </button>
                  ))}
                </div>
              )}
              {q.type === 'multi' && (
                <div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                    {q.options.map(opt => {
                      const sel = multiSel.includes(opt);
                      return (
                        <button key={opt} onClick={() => setMultiSel(ms => sel ? ms.filter(x => x !== opt) : [...ms, opt])}
                          style={{ textAlign: 'left', padding: '13px 18px', borderRadius: 10, border: sel ? '2px solid var(--teal)' : '1.5px solid var(--border)', background: sel ? 'var(--teal-soft)' : 'var(--surface-2)', cursor: 'pointer', fontSize: 15, fontWeight: sel ? 700 : 500, color: 'var(--ink-1)' }}>
                          {sel ? '✓ ' : ''}{opt}
                        </button>
                      );
                    })}
                  </div>
                  <button className="btn btn-primary" style={{ width: '100%' }} onClick={() => answerQA(multiSel.length ? multiSel.join(', ') : 'None selected')}>Next →</button>
                </div>
              )}
            </div>
          </div>
          <button className="btn btn-secondary btn-sm" style={{ marginTop: 16 }} onClick={() => { if (qaStep > 0) setQaStep(s => s - 1); else setView('lobby'); }}>← Back</button>
        </div>
      </div>
    );
  }

  /* ── DOCTOR LIST ── */
  if (view === 'doctor-list') {
    const sorted = [...filtered.filter(d => d.online), ...filtered.filter(d => !d.online)];
    return (
      <div className="page">
        <div className="container">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => setView('lobby')}>← Back</button>
            <div>
              <div className="section-eyebrow">Find a Doctor</div>
              <h1 className="page-title" style={{ fontSize: 26, marginTop: 4 }}>{suggestedCat ? `Suggested: ${suggestedCat}` : 'All Specialists'}</h1>
            </div>
          </div>
          {qaComplete && complaint && (
            <div className="card animate-up" style={{ marginBottom: 20, background: 'var(--teal-soft)', border: '1px solid var(--teal)' }}>
              <div className="card-body" style={{ fontSize: 14 }}>
                <span style={{ fontWeight: 700, color: 'var(--teal-dark)' }}>✓ Symptom report ready</span>
                <span style={{ color: 'var(--ink-2)', marginLeft: 8 }}>It will be shared with your doctor before the call.</span>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            <input className="form-input" style={{ flex: 1, minWidth: 200, marginBottom: 0 }}
              placeholder="Search by name, specialty…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 24 }}>
            {categories.map(c => (
              <button key={c} onClick={() => setFilterCat(c)}
                style={{ padding: '6px 14px', borderRadius: 20, border: filterCat === c ? '2px solid var(--teal)' : '1px solid var(--border)', background: filterCat === c ? 'var(--teal-soft)' : 'var(--surface-2)', cursor: 'pointer', fontSize: 13, fontWeight: filterCat === c ? 700 : 500, color: 'var(--ink-1)' }}>
                {c}
              </button>
            ))}
          </div>
          {sorted.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--ink-3)' }}>
              <Stethoscope size={40} color="var(--ink-3)" style={{ marginBottom: 16 }} />
              <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>No doctors registered yet</div>
            </div>
          ) : (
            <div className="providers-grid">
              {sorted.map((d, i) => (
                <div key={i} className="provider-card" style={{ cursor: 'pointer', opacity: d.online ? 1 : 0.72 }}
                  onClick={() => { setSelectedDoc(d); setView('doctor-detail'); }}>
                  <div className="provider-av" style={{ position: 'relative' }}>
                    {d.avatar}
                    <div style={{ position: 'absolute', bottom: 2, right: 2, width: 12, height: 12, borderRadius: '50%', background: d.online ? '#10b981' : '#6b7a95', border: '2px solid white' }}></div>
                  </div>
                  <div className="provider-name">{d.name}</div>
                  <div className="provider-spec">{d.specialty}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>{d.experience} · {d.fee}</div>
                  {d.rating && <div style={{ fontSize: 13, color: '#f59e0b', marginTop: 4 }}>★ {d.rating}</div>}
                  <div className="provider-status" style={{ marginTop: 8 }}>
                    <div className="provider-status-dot" style={{ background: d.online ? '#10b981' : '#6b7a95' }}></div>
                    <span style={{ fontSize: 13, color: d.online ? '#10b981' : '#6b7a95', fontWeight: 600 }}>
                      {d.online ? 'Available now' : 'Offline'}
                    </span>
                  </div>
                  <button className="btn btn-primary btn-sm" style={{ marginTop: 10, width: '100%' }}
                    onClick={e => { e.stopPropagation(); setSelectedDoc(d); setView('doctor-detail'); }}>
                    Book Slot →
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ── DOCTOR DETAIL + BOOKING ── */
  if (view === 'doctor-detail' && selectedDoc) {
    const slots = selectedDoc.availableSlots || DEFAULT_SLOTS;
    return (
      <div className="page">
        <div className="container" style={{ maxWidth: 700 }}>
          <button className="btn btn-secondary btn-sm" style={{ marginBottom: 20 }} onClick={() => { setView('doctor-list'); setBookingDate(''); setBookingTime(''); setBookingConfirmed(false); }}>← Back</button>

          {bookingConfirmed ? (
            <div className="card animate-in" style={{ textAlign: 'center', padding: '48px 24px' }}>
              <CheckCircle size={52} color="var(--teal)" style={{ marginBottom: 16 }} />
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 26, marginBottom: 8 }}>Appointment confirmed!</h2>
              <p style={{ color: 'var(--ink-2)', marginBottom: 4 }}>{selectedDoc.name} · {selectedDoc.specialty}</p>
              <p style={{ color: 'var(--teal)', fontWeight: 700, fontSize: 18 }}>{bookingDate} at {bookingTime}</p>
              {complaint && <p style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 12 }}>Your symptom report will be shared with {selectedDoc.name} before the call.</p>}
              <p style={{ fontSize: 13, color: 'var(--ink-3)', marginTop: 8 }}>
                When it's your turn, your doctor will send you a message in chat. You'll be able to join the video call from the Consult tab.
              </p>
              <div style={{ display: 'flex', gap: 12, marginTop: 24, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button className="btn btn-primary" onClick={() => { setView('lobby'); setBookingConfirmed(false); }}>Back to home</button>
                <button className="btn btn-secondary" onClick={async () => {
                  const { data } = await supabase.from('bookings').select('*').eq('patient_id', user?.id).eq('doctor_id', selectedDoc.id).in('status', ['confirmed', 'live-call']).order('created_at', { ascending: false }).limit(1);
                  if (data && data[0]) { setChatBooking({ ...data[0], patientName: data[0].patient_name }); setChatMessages([]); loadChatMessages(data[0].id); setView('doctor-chat'); }
                }}><MessageCircle size={16} /> Chat with doctor</button>
                <button className="btn btn-secondary" onClick={() => setRescheduleMode(r => !r)}>
                  <RefreshCw size={15} /> Reschedule
                </button>
                <button className="btn btn-secondary" style={{ color: '#dc2626' }} onClick={async () => {
                  const { data: bk } = await supabase.from('bookings').select('status').eq('patient_id', user?.id).eq('doctor_id', selectedDoc.id).in('status', ['confirmed', 'live-call']).limit(1);
                  if (bk?.[0]?.status === 'live-call') { alert('Your doctor has already started the session. You cannot withdraw now.'); return; }
                  await supabase.from('bookings').delete().eq('patient_id', user?.id).eq('doctor_id', selectedDoc.id).eq('status', 'confirmed');
                  setBookingConfirmed(false); setView('lobby');
                }}>Withdraw appointment</button>
                {/* Join Conference — only enabled once doctor is in */}
                <button className="btn btn-primary" style={{ background: patientCanJoin ? '#10b981' : '#334155', cursor: patientCanJoin ? 'pointer' : 'not-allowed', opacity: patientCanJoin ? 1 : 0.6 }}
                  disabled={!patientCanJoin}
                  onClick={async () => {
                    if (!patientCanJoin) return;
                    const { data } = await supabase.from('bookings').select('*').eq('patient_id', user?.id).eq('doctor_id', selectedDoc.id).eq('status', 'live-call').order('created_at', { ascending: false }).limit(1);
                    if (data?.[0]) {
                      joinCall({ id: selectedDoc.id, name: selectedDoc.name }, data[0].id);
                    }
                  }}>
                  {patientCanJoin ? <><Video size={16} /> Join Conference Now</> : <><LockKeyhole size={16} /> Join Conference (waiting for doctor)</>}
                </button>
              </div>
              {rescheduleMode && (
                <div style={{ marginTop: 20, padding: 16, borderRadius: 12, background: 'var(--surface-2)', border: '1px solid var(--border)', textAlign: 'left' }}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>Reschedule Appointment</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                    <select className="form-input" value={rescheduleDate} onChange={e => setRescheduleDate(e.target.value)}>
                      {dates.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <select className="form-input" value={rescheduleTime} onChange={e => setRescheduleTime(e.target.value)}>
                      {slots.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  {rescheduleMsg && <div style={{ fontSize: 13, color: 'var(--teal)', marginBottom: 8 }}>{rescheduleMsg}</div>}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      try {
                        let bkId = activeBookingId;
                        if (!bkId) {
                          const { data } = await supabase.from('bookings').select('id').eq('patient_id', user?.id).eq('doctor_id', selectedDoc.id).eq('status', 'confirmed').limit(1);
                          bkId = data?.[0]?.id;
                        }
                        if (!bkId) { setRescheduleMsg('Could not locate confirmed booking.'); return; }
                        await rescheduleBooking({ bookingId: bkId, newDate: rescheduleDate, newTime: rescheduleTime });
                        setBookingDate(rescheduleDate);
                        setBookingTime(rescheduleTime);
                        setRescheduleMsg('Appointment rescheduled successfully.');
                        speak?.(`Appointment rescheduled to ${rescheduleDate} at ${rescheduleTime}`);
                        setRescheduleMode(false);
                      } catch (err) {
                        setRescheduleMsg(err.message || 'Could not reschedule.');
                      }
                    }}
                  >
                    Confirm New Slot
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="card animate-up" style={{ marginBottom: 20 }}>
                <div className="card-body">
                  <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                    <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'linear-gradient(135deg,var(--teal),#059669)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, color: 'white', fontWeight: 700, flexShrink: 0 }}>
                      {selectedDoc.avatar}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 21, marginBottom: 2 }}>{selectedDoc.name}</div>
                      <div style={{ color: 'var(--ink-3)', fontSize: 14, marginBottom: 8 }}>{selectedDoc.specialty} · {selectedDoc.experience} · {selectedDoc.fee}/consult</div>
                      {selectedDoc.bio && <div style={{ fontSize: 13, color: 'var(--ink-2)', marginBottom: 8, lineHeight: 1.6 }}>{selectedDoc.bio}</div>}
                      {selectedDoc.languages?.length > 0 && <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>Speaks: {selectedDoc.languages.join(', ')}</div>}
                      {selectedDoc.rating && <div style={{ fontSize: 14, color: '#f59e0b', marginTop: 6 }}>★ {selectedDoc.rating}</div>}
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end' }}>
                        <div style={{ width: 9, height: 9, borderRadius: '50%', background: selectedDoc.online ? '#10b981' : '#6b7a95' }}></div>
                        <span style={{ fontSize: 13, fontWeight: 600, color: selectedDoc.online ? '#10b981' : '#6b7a95' }}>
                          {selectedDoc.online ? 'Available' : 'Offline'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <QueueInfo doctorId={selectedDoc.id} userId={user?.id} />

              <div style={{ marginBottom: 20 }}>
                <button className="btn btn-primary btn-lg" style={{ padding: 16, fontSize: 15, width: '100%' }}
                  onClick={() => document.getElementById('slot-picker')?.scrollIntoView({ behavior: 'smooth' })}>
                  <Calendar size={16} /> Book a Slot
                  <div style={{ fontSize: 12, opacity: 0.85, marginTop: 3 }}>Choose your date &amp; time below</div>
                </button>
              </div>

              <button className="btn btn-secondary" style={{ width: '100%', marginBottom: 20 }} onClick={async () => {
                const { data } = await supabase.from('bookings').select('*').eq('patient_id', user?.id).eq('doctor_id', selectedDoc.id).in('status', ['confirmed', 'live-call']).order('created_at', { ascending: false }).limit(1);
                if (data && data[0]) { setChatBooking({ ...data[0], patientName: data[0].patient_name }); setChatMessages([]); loadChatMessages(data[0].id); setView('doctor-chat'); }
                else { alert('Book a slot first to chat with the doctor.'); }
              }}><MessageCircle size={16} /> Chat with {selectedDoc.name}</button>

              <div className="card animate-up delay-1" id="slot-picker" style={{ marginBottom: 20 }}>
                <div className="card-body">
                  <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 14 }}>Select date</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
                    {dates.map((label, i) => (
                      <button key={i} onClick={() => setBookingDate(label)}
                        style={{ padding: '8px 14px', borderRadius: 8, border: bookingDate === label ? '2px solid var(--teal)' : '1px solid var(--border)', background: bookingDate === label ? 'var(--teal-soft)' : 'var(--surface-2)', cursor: 'pointer', fontWeight: bookingDate === label ? 700 : 400, fontSize: 13, color: 'var(--ink-1)' }}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {bookingDate && (
                    <>
                      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 12 }}>Select time</div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
                        {slots.map(s => (
                          <button key={s} onClick={() => setBookingTime(s)}
                            style={{ padding: '8px 14px', borderRadius: 8, border: bookingTime === s ? '2px solid var(--teal)' : '1px solid var(--border)', background: bookingTime === s ? 'var(--teal-soft)' : 'var(--surface-2)', cursor: 'pointer', fontWeight: bookingTime === s ? 700 : 400, fontSize: 13, color: 'var(--ink-1)' }}>
                            {s}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {bookingDate && bookingTime && (
                    <button className="btn btn-primary" style={{ width: '100%' }} onClick={async () => {
                      try {
                        const { data: anyActive } = await supabase.from('bookings').select('id').eq('doctor_id', selectedDoc.id).eq('patient_id', user?.id).in('status', ['confirmed', 'live-call']).limit(1);
                        if (anyActive && anyActive.length > 0) { alert('You already have an active booking with this doctor. Withdraw it first.'); return; }
                        const { error: bkErr } = await supabase.from('bookings').insert({
                          doctor_id: selectedDoc.id, patient_id: user?.id,
                          doctor_name: selectedDoc.name, patient_name: user?.name || 'Patient',
                          date: bookingDate, time: bookingTime,
                          reason: complaint || 'General consultation',
                          report: complaint ? buildReport() : '', status: 'confirmed',
                        });
                        if (bkErr) { alert('Booking failed: ' + bkErr.message); return; }
                        await supabase.from('health_timeline').insert({
                          patient_id: user?.id,
                          event: `Appointment booked with ${selectedDoc.name}`,
                          description: complaint
                            ? `Symptom Report:\n${buildReport()}\n\nDoctor: ${selectedDoc.name} (${selectedDoc.specialty})\nSlot: ${bookingDate} at ${bookingTime}`
                            : `Doctor: ${selectedDoc.name} (${selectedDoc.specialty})\nSlot: ${bookingDate} at ${bookingTime}`,
                          highlight: false,
                          date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
                        });
                      } catch(e) { alert('Booking failed: ' + e.message); return; }
                      setBookingConfirmed(true);
                    }}>
                      Confirm — {bookingDate} at {bookingTime} →
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  /* ── LOBBY ── */
  const onlineDocs = doctors.filter(d => d.online && !d.busy);
  return (
    <div className="page">
      {DoctorReadyToast}
      <div className="container telemed-page">
        <div className="page-head animate-up">
          <div>
            <div className="section-eyebrow" style={{ marginBottom: 10 }}>Telemedicine</div>
            <h1 className="page-title">Video Consultation</h1>
            <p style={{ color: 'var(--ink-2)', fontSize: 15, marginTop: 8, maxWidth: 520 }}>
              Describe your symptoms to find the right specialist, or browse all registered doctors.
            </p>
          </div>
        </div>
        <div className="card animate-up delay-1" style={{ marginBottom: 24 }}>
          <div className="card-body">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, textAlign: 'center' }}>
              <div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 30, color: 'var(--teal)' }}>{onlineDocs.length}</div>
                <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>Available now</div>
              </div>
              <div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 30, color: 'var(--ink-2)' }}>{doctors.length}</div>
                <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>Registered doctors</div>
              </div>
              <div>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: 30, color: '#8b5cf6' }}>{new Set(doctors.map(d => d.specialty)).size}</div>
                <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>Specialties</div>
              </div>
            </div>
          </div>
        </div>
        <div className="card animate-up delay-2" style={{ marginBottom: 24 }}>
          <div className="card-body">
            <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 6 }}>What brings you here today?</div>
            <p style={{ fontSize: 14, color: 'var(--ink-3)', marginBottom: 14 }}>
              Speak or type your symptom — we'll match you to the right specialist and generate a report for your doctor.
            </p>
            <VoiceCaptureBar
              compact
              contextMode="symptom_intake"
              value={complaint}
              onChange={setComplaint}
              submitLabel="Match Specialist →"
              onSubmit={spoken => { setComplaint(spoken); setSuggestedCat(detectCategory(spoken)); setQaStep(0); setQaAnswers({}); setMultiSel([]); setQaComplete(false); setView('symptom-qa'); }}
              placeholder="e.g. chest pain, skin rash, child fever, anxiety…"
            />
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 20 }}>{onlineDocs.length > 0 ? 'Available now' : 'Registered doctors'}</div>
          <button className="btn btn-secondary btn-sm" onClick={() => { setView('doctor-list'); setSuggestedCat(''); }}>Browse all →</button>
        </div>
        {doctors.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--ink-3)' }}>
            <Stethoscope size={40} color="var(--ink-3)" style={{ marginBottom: 12 }} />
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>No doctors registered yet</div>
            <div style={{ fontSize: 14 }}>Doctors can create an account and set up their profile to appear here.</div>
          </div>
        ) : (
          <div className="providers-grid">
            {(onlineDocs.length > 0 ? onlineDocs : doctors).slice(0, 6).map((d, i) => (
              <div key={i} className="provider-card" style={{ cursor: 'pointer', opacity: d.online ? 1 : 0.75 }}
                onClick={() => { setSelectedDoc(d); setView('doctor-detail'); }}>
                <div className="provider-av" style={{ position: 'relative' }}>
                  {d.avatar}
                  <div style={{ position: 'absolute', bottom: 2, right: 2, width: 12, height: 12, borderRadius: '50%', background: d.online ? '#10b981' : '#6b7a95', border: '2px solid white' }}></div>
                </div>
                <div className="provider-name">{d.name}</div>
                <div className="provider-spec">{d.specialty}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>{d.experience} · {d.fee}</div>
                {d.rating && <div style={{ fontSize: 13, color: '#f59e0b', marginTop: 4 }}>★ {d.rating}</div>}
                <div className="provider-status" style={{ marginTop: 8 }}>
                  <div className="provider-status-dot" style={{ background: d.online ? '#10b981' : '#6b7a95' }}></div>
                  <span style={{ fontSize: 13, color: d.online ? '#10b981' : '#6b7a95', fontWeight: 600 }}>
                    {d.online ? 'Available now' : 'Offline'}
                  </span>
                </div>
                <button className="btn btn-primary btn-sm" style={{ marginTop: 10, width: '100%' }}
                  onClick={e => { e.stopPropagation(); setSelectedDoc(d); setView('doctor-detail'); }}>
                  Book Slot →
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   HEALTH TIMELINE
   ============================================================ */

/* ============================================================
   GOVERNMENT ANALYTICS DASHBOARD
   ============================================================ */
export function GovernmentAnalytics() {
  const [data, setData] = useState(null);
  const [budget, setBudget] = useState({ total: 350, spent: 145 });
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/gov/analytics')
      .then(r => r.json())
      .then(d => {
        setData(d);
        setBudget(d.budget);
        setAlerts(d.wardAlerts || []);
      })
      .catch(() => {
        setData({
          chartData: [
            { name: 'East',        deserts: 4, phcs: 14, score: 78 },
            { name: 'West',        deserts: 5, phcs: 12, score: 72 },
            { name: 'South',       deserts: 2, phcs: 19, score: 87 },
            { name: 'North',       deserts: 7, phcs: 8,  score: 61 },
            { name: 'Mahadevapura',deserts: 8, phcs: 6,  score: 54 },
            { name: 'Bommanahalli',deserts: 6, phcs: 9,  score: 65 },
            { name: 'Yelahanka',   deserts: 3, phcs: 11, score: 81 },
          ],
          trendData: [
            { month: 'Jan', responseMin: 18 }, { month: 'Feb', responseMin: 16 },
            { month: 'Mar', responseMin: 17 }, { month: 'Apr', responseMin: 12 },
            { month: 'May-26', responseMin: 4.8 },
          ],
          dispatchLogs: [
            { vehicle: 'Ambulance A-12', zone: 'Koramangala',    status: "Enroute St. John's Trauma",        eta: 8  },
            { vehicle: 'Ambulance A-24', zone: 'KR Market Hub',  status: 'Patient collection complete (108)', eta: 3  },
            { vehicle: 'Ambulance A-09', zone: 'JP Nagar Centre',status: 'Navigating PHC diversion',          eta: 11 },
          ],
        });
        setAlerts([
          { id: 'al-1', wardName: 'Ejipura Care Desert Zone',   wardNumber: 148, crisisType: 'Seasonal Dengue Spike — Vector Sprayers needed',  severity: 'critical', budgetNeeded: 18, status: 'active' },
          { id: 'al-2', wardName: 'K.R. Market Transit Zone',   wardNumber: 139, crisisType: 'Trauma Bed Shortage — Victoria buffer supply',    severity: 'critical', budgetNeeded: 45, status: 'active' },
          { id: 'al-3', wardName: 'JP Nagar 9th Phase Area',    wardNumber: 177, crisisType: 'Midwife vacancy — PHC staffing contract',         severity: 'warning',  budgetNeeded: 12, status: 'active' },
          { id: 'al-4', wardName: 'Vasanth Nagar Central Ward', wardNumber: 93,  crisisType: 'PHC cold-chain refrigeration failure',            severity: 'warning',  budgetNeeded: 8,  status: 'active' },
        ]);
        setBudget({ total: 350, spent: 145 });
      })
      .finally(() => setLoading(false));
  }, []);

  function allocate(alertId, amount) {
    if (budget.total < amount) return;
    setBudget(b => ({ total: b.total - amount, spent: b.spent + amount }));
    setAlerts(prev => prev.map(a => a.id === alertId ? { ...a, status: 'allocated' } : a));
  }

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>Loading BBMP analytics…</div>;

  const budgetPct = Math.round((budget.spent / (budget.total + budget.spent)) * 100);

  function SimpleBar({ chartData }) {
    const max = Math.max(...chartData.map(d => Math.max(d.deserts, d.phcs)));
    return (
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 120, marginTop: 12 }}>
        {chartData.map(d => (
          <div key={d.name} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
            <div style={{ width: '100%', display: 'flex', gap: 2, alignItems: 'flex-end', height: 90 }}>
              <div style={{ flex: 1, background: '#f87171', borderRadius: 3, height: `${(d.deserts / max) * 90}px` }} />
              <div style={{ flex: 1, background: '#34d399', borderRadius: 3, height: `${(d.phcs    / max) * 90}px` }} />
            </div>
            <span style={{ fontSize: 9, color: '#94a3b8', textAlign: 'center', lineHeight: 1.2 }}>{d.name}</span>
          </div>
        ))}
      </div>
    );
  }

  function SparkLine({ trendData }) {
    const vals = trendData.map(d => d.responseMin);
    const min = Math.min(...vals), max = Math.max(...vals);
    const w = 300, h = 60, pad = 6;
    const pts = trendData.map((d, i) => {
      const x = pad + (i / (trendData.length - 1)) * (w - pad * 2);
      const y = pad + (1 - (d.responseMin - min) / (max - min || 1)) * (h - pad * 2);
      return `${x},${y}`;
    }).join(' ');
    return (
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 60 }}>
        <polyline points={pts} fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        {trendData.map((d, i) => {
          const x = pad + (i / (trendData.length - 1)) * (w - pad * 2);
          const y = pad + (1 - (d.responseMin - min) / (max - min || 1)) * (h - pad * 2);
          return <circle key={i} cx={x} cy={y} r={3} fill="#6366f1" />;
        })}
      </svg>
    );
  }

  return (
    <div style={{ padding: '20px 16px', maxWidth: 900, margin: '0 auto', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: '#1e293b', margin: 0 }}>🏛 Municipal Surveillance Analytics</h2>
        <p style={{ fontSize: 12, color: '#64748b', margin: '4px 0 0' }}>Bengaluru BBMP health desert heatmaps · Budget response trackers · Live 108 dispatch</p>
      </div>
      <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: '#475569' }}>BBMP Health Budget</span>
          <span style={{ fontSize: 12, color: '#64748b' }}>₹{budget.spent}L spent / ₹{budget.total}L remaining</span>
        </div>
        <div style={{ background: '#e2e8f0', borderRadius: 99, height: 8 }}>
          <div style={{ width: `${budgetPct}%`, background: 'linear-gradient(90deg,#6366f1,#8b5cf6)', borderRadius: 99, height: 8, transition: 'width 0.4s' }} />
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16 }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: '#475569', margin: '0 0 4px' }}>Health Deserts vs PHCs by Division</p>
          <div style={{ display: 'flex', gap: 12, fontSize: 10, color: '#64748b', marginBottom: 4 }}>
            <span><span style={{ background: '#f87171', borderRadius: 2, display: 'inline-block', width: 10, height: 10, marginRight: 3 }} />Deserts</span>
            <span><span style={{ background: '#34d399', borderRadius: 2, display: 'inline-block', width: 10, height: 10, marginRight: 3 }} />PHCs</span>
          </div>
          {data && <SimpleBar chartData={data.chartData} />}
        </div>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16 }}>
          <p style={{ fontSize: 12, fontWeight: 600, color: '#475569', margin: '0 0 4px' }}>Telemedicine Response Impact (avg. min)</p>
          <p style={{ fontSize: 10, color: '#94a3b8', margin: '0 0 8px' }}>Response time trending down to under 5 min</p>
          {data && <SparkLine trendData={data.trendData} />}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
            {data?.trendData.map(d => <span key={d.month}>{d.month}</span>)}
          </div>
        </div>
      </div>
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <p style={{ fontSize: 13, fontWeight: 600, color: '#1e293b', margin: '0 0 12px' }}>⚠️ Live Ward Crisis Alerts</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {alerts.map(al => (
            <div key={al.id} style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '10px 14px', borderRadius: 10,
              background: al.status === 'allocated' ? '#f0fdf4' : al.severity === 'critical' ? '#fff1f2' : '#fffbeb',
              border: `1px solid ${al.status === 'allocated' ? '#86efac' : al.severity === 'critical' ? '#fecaca' : '#fde68a'}`,
            }}>
              <div>
                <span style={{ fontSize: 11, fontWeight: 700, color: al.severity === 'critical' ? '#dc2626' : '#d97706' }}>
                  Ward {al.wardNumber} — {al.wardName}
                </span>
                <p style={{ fontSize: 11, color: '#475569', margin: '2px 0 0' }}>{al.crisisType}</p>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
                {al.status === 'allocated'
                  ? <span style={{ fontSize: 11, color: '#16a34a', fontWeight: 600 }}>✓ Allocated</span>
                  : <button onClick={() => allocate(al.id, al.budgetNeeded)} style={{ fontSize: 11, fontWeight: 600, padding: '5px 10px', borderRadius: 7, cursor: 'pointer', background: '#6366f1', color: '#fff', border: 'none' }}>
                      Allocate ₹{al.budgetNeeded}L
                    </button>
                }
              </div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: 12, padding: 16 }}>
        <p style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', margin: '0 0 10px', fontFamily: 'monospace' }}>🚑 LIVE 108 DISPATCH LOG</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {data?.dispatchLogs.map((d, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'monospace', fontSize: 11 }}>
              <span style={{ color: '#38bdf8' }}>{d.vehicle}</span>
              <span style={{ color: '#94a3b8' }}>{d.zone}</span>
              <span style={{ color: '#4ade80' }}>{d.status}</span>
              <span style={{ color: '#fbbf24' }}>ETA {d.eta} min</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ClinicalTriage() {
  const { user } = useAuth();
  const [age, setAge] = useState(28);
  const [gender, setGender] = useState('Female');
  const [initialSymptoms, setInitialSymptoms] = useState('');
  const [isActive, setIsActive] = useState(false);
  const [history, setHistory] = useState([]);
  const [currentQuestion, setCurrentQuestion] = useState('');
  const [currentAnswer, setCurrentAnswer] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [finalReport, setFinalReport] = useState(null);
  const [loadingText, setLoadingText] = useState('Analyzing symptom patterns…');
  const chatEndRef = useRef(null);

  // Restore last triage result from Supabase on mount so navigating away doesn't lose it
  useEffect(() => {
    if (!user?.id) return;
    async function restoreLastTriage() {
      const { data } = await supabase
        .from('triage_reports')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1);
      if (data?.[0] && !finalReport) {
        const r = data[0];
        setFinalReport({
          urgency: r.urgency,
          specialtyNeeded: r.specialty_needed,
          clinicalSummary: r.clinical_summary,
          conditions: r.conditions || [],
          recommendations: r.recommendations || [],
        });
        setInitialSymptoms(r.initial_symptoms || '');
        setIsActive(true);
      }
    }
    restoreLastTriage();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [history, currentQuestion]);

  async function persistTriageToSupabase(rep, symptoms) {
    if (!user?.id) return;
    try {
      // Save to triage_reports
      await supabase.from('triage_reports').insert({
        user_id: user.id,
        initial_symptoms: symptoms,
        age,
        gender,
        urgency: rep.urgency,
        specialty_needed: rep.specialtyNeeded,
        clinical_summary: rep.clinicalSummary,
        conditions: rep.conditions,
        recommendations: rep.recommendations,
      });
      // ALSO save to health_timeline so it shows in History
      await supabase.from('health_timeline').insert({
        patient_id: user.id,
        event: `Triage: ${symptoms.slice(0, 60)}${symptoms.length > 60 ? '…' : ''}`,
        description: [
          `Symptoms: ${symptoms}`,
          `Urgency: ${rep.urgency}`,
          `Matched Specialty: ${rep.specialtyNeeded}`,
          rep.clinicalSummary ? `Clinical Summary: ${rep.clinicalSummary}` : '',
          rep.recommendations?.length
            ? `Recommendations: ${rep.recommendations.join(', ')}`
            : '',
        ].filter(Boolean).join('\n'),
        highlight: rep.urgency === 'EMERGENCY' || rep.urgency === 'URGENT',
        date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
      });
    } catch (err) { console.error('Triage persist error:', err); }
  }

  async function startTriage(e) {
    e.preventDefault();
    if (!initialSymptoms.trim()) return;
    setIsActive(true); setIsLoading(true); setHistory([]); setFinalReport(null);
    setLoadingText('Initializing symptom checking algorithms…');
    try {
      const res = await apiFetch('/api/symptom/triage/next', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ age, gender, history: [], initialSymptoms }),
      });
      const data = await res.json();
      if (data.isComplete) {
        setFinalReport(data.report);
        await persistTriageToSupabase(data.report, initialSymptoms);
      } else setCurrentQuestion(data.nextQuestion);
    } catch { setCurrentQuestion('How long have you been experiencing these symptoms?'); }
    finally { setIsLoading(false); }
  }

  async function submitAnswer(e) {
    e.preventDefault();
    if (!currentAnswer.trim()) return;
    const updated = [...history, { question: currentQuestion, answer: currentAnswer }];
    setHistory(updated); setCurrentAnswer(''); setIsLoading(true);
    const tickers = ['Evaluating diagnostic markers…','Matching regional clinical guidelines…','Cross-referencing secondary risk profiles…','Calculating clinical probability matrices…'];
    let ti = 0;
    const iv = setInterval(() => { setLoadingText(tickers[ti++ % tickers.length]); }, 1200);
    try {
      const res = await apiFetch('/api/symptom/triage/next', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ age, gender, history: updated, initialSymptoms }),
      });
      const data = await res.json();
      if (data.isComplete) {
        setFinalReport(data.report);
        setCurrentQuestion('');
        await persistTriageToSupabase(data.report, initialSymptoms);
      } else setCurrentQuestion(data.nextQuestion);
    } catch { setCurrentQuestion('Are there any other symptoms you would like to mention?'); }
    finally { clearInterval(iv); setIsLoading(false); }
  }

  function resetSession() {
    setIsActive(false); setInitialSymptoms(''); setHistory([]);
    setCurrentQuestion(''); setCurrentAnswer(''); setFinalReport(null);
  }

  function getUrgencyConfig(urgency) {
    switch (urgency) {
      case 'EMERGENCY': return { color: '#dc2626', bg: '#fff1f2', border: '#fecaca', dot: '#dc2626', label: 'Emergency Room Match Required', desc: 'Severe risk detected. Proceed directly to the nearest cardiology / critical trauma facility or call 108.' };
      case 'URGENT':    return { color: '#d97706', bg: '#fffbeb', border: '#fde68a', dot: '#f59e0b', label: 'Urgent Outpatient Clinical Care', desc: 'Secondary risks indicated. Visit your nearest PHC or district clinical division within 24 hours.' };
      case 'ROUTINE':   return { color: '#2563eb', bg: '#eff6ff', border: '#bfdbfe', dot: '#3b82f6', label: 'Routine Doctor Appointment', desc: 'Schedule a non-emergency consult or teleconsultation to configure personalized medication adjustments.' };
      default:          return { color: '#059669', bg: '#ecfdf5', border: '#a7f3d0', dot: '#10b981', label: 'Symptomatic Home Care Support', desc: 'Manageable with fluid intake, thermal rest routines, and local prescribed remedies.' };
    }
  }

  return (
    <div className="page">
      <div className="container animate-up" style={{ maxWidth: 720 }}>

        {/* Header */}
        <div className="card animate-up delay-1" style={{ marginBottom: 20 }}>
          <div className="card-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--teal-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--teal)" strokeWidth="2.5" strokeLinecap="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--ink-1)' }}>Clinical AI Triage Desk</div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Ada-style adaptive diagnostic interviewer & risk indexer</div>
              </div>
            </div>
            {isActive && (
              <button className="btn btn-secondary btn-sm" onClick={resetSession}>↺ Restart</button>
            )}
          </div>
        </div>

        {/* STEP 1: Start form */}
        {!isActive && (
          <div className="card animate-up delay-2">
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div style={{ textAlign: 'center', paddingBottom: 8 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 14px', background: 'var(--teal-soft)', borderRadius: 99, fontSize: 12, fontWeight: 600, color: 'var(--teal-dark)', marginBottom: 12 }}>
                  ✦ Clinical Llama 3.3 Engine Activated
                </div>
                <h2 className="page-title" style={{ fontSize: 26, marginBottom: 8 }}>Symptom Assessment</h2>
                <p style={{ fontSize: 14, color: 'var(--ink-3)', maxWidth: 420, margin: '0 auto' }}>
                  Describe symptoms in your own words. The platform asks one adaptive question at a time to determine condition statistics.
                </p>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div className="form-group">
                  <label className="form-label">Age</label>
                  <input type="number" className="form-input" value={age} onChange={e => setAge(Number(e.target.value))} min={1} max={120} />
                </div>
                <div className="form-group">
                  <label className="form-label">Gender</label>
                  <select className="form-input" value={gender} onChange={e => setGender(e.target.value)}>
                    {['Female','Male','Non-binary','Prefer not to say'].map(g => <option key={g}>{g}</option>)}
                  </select>
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">What symptoms are you feeling? (Be descriptive)</label>
                <textarea className="form-input" value={initialSymptoms} onChange={e => setInitialSymptoms(e.target.value)} rows={4}
                  placeholder="e.g. Severe upper stomach pain since last evening. Feeling feverish with intense nausea."
                  style={{ resize: 'vertical' }} />
                <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 6 }}>
                  Examples: "Chest tightness stretching near jaw", "Sudden heavy migraine with visual blurriness"
                </div>
              </div>
              <button className="btn btn-primary btn-lg" onClick={startTriage} disabled={!initialSymptoms.trim()}>
                Begin Diagnostic Intake →
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Loading */}
        {isActive && isLoading && (
          <div className="card animate-up" style={{ marginBottom: 16 }}>
            <div className="card-body" style={{ textAlign: 'center', padding: '48px 0' }}>
              <div style={{ position: 'relative', width: 64, height: 64, margin: '0 auto 20px' }}>
                <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '4px solid var(--surface-2)' }} />
                <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '4px solid var(--teal)', borderTopColor: 'transparent', animation: 'spin 0.8s linear infinite' }} />
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--teal)" strokeWidth="2.5" strokeLinecap="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
                </div>
              </div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-1)', marginBottom: 6 }}>{loadingText}</div>
              <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>MedBridge matches symptoms with national ICMR & WHO protocol databases.</div>
            </div>
          </div>
        )}

        {/* STEP 3: Active question — slideshow */}
        {isActive && !isLoading && !finalReport && currentQuestion && (
          <div className="animate-up">
            {/* Progress bar */}
            <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
              {[...Array(5)].map((_, i) => (
                <div key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= history.length ? 'var(--teal)' : 'var(--surface-2)', transition: 'background 0.3s' }} />
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--ink-3)', marginBottom: 16, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.5px' }}>
              <span>Diagnostic Step {history.length + 1} of 5</span>
              <span style={{ color: 'var(--teal)' }}>Adaptive Flow</span>
            </div>

            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-body" style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--teal-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: 'var(--teal-dark)', flexShrink: 0 }}>Q</div>
                <p style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink-1)', lineHeight: 1.5, margin: 0, paddingTop: 6 }}>{currentQuestion}</p>
              </div>
            </div>

            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <textarea className="form-input" rows={3} value={currentAnswer} onChange={e => setCurrentAnswer(e.target.value)}
                  placeholder="Type your reply here…" autoFocus style={{ resize: 'none', marginBottom: 0 }}
                  onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) submitAnswer(e); }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>Be specific: e.g. "No, only minor throat scratchiness"</span>
                  <button className="btn btn-primary btn-sm" onClick={submitAnswer} disabled={!currentAnswer.trim()}>
                    Submit ↗
                  </button>
                </div>
              </div>
            </div>

            {/* Past Q&A log */}
            {history.length > 0 && (
              <div className="card" style={{ marginBottom: 16 }}>
                <div className="card-header"><div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.5px' }}>Consultation Record</div></div>
                <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 200, overflowY: 'auto' }}>
                  {history.map((step, idx) => (
                    <div key={idx} style={{ padding: '10px 14px', background: 'var(--surface-2)', borderRadius: 'var(--radius)', borderLeft: '3px solid var(--teal)' }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-3)', marginBottom: 4 }}>Q{idx+1}: {step.question}</div>
                      <div style={{ fontSize: 13, color: 'var(--ink-1)' }}>↳ {step.answer}</div>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 4: Final Report */}
        {finalReport && !isLoading && (() => {
          const urg = getUrgencyConfig(finalReport.urgency);
          return (
            <div className="animate-up" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

              {/* Urgency callout */}
              <div style={{ padding: '20px 24px', borderRadius: 'var(--radius)', background: urg.bg, border: `1px solid ${urg.border}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <div style={{ width: 10, height: 10, borderRadius: '50%', background: urg.dot, animation: 'ping 1s infinite' }} />
                  <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.5px', color: urg.color }}>Urgency: {finalReport.urgency}</span>
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--ink-1)', marginBottom: 6 }}>{urg.label}</div>
                <div style={{ fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.6 }}>{urg.desc}</div>
              </div>

              {/* Differentials */}
              <div className="card">
                <div className="card-header">
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.5px' }}>
                    Differentials & Probability Metrics
                  </div>
                </div>
                <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {finalReport.conditions?.map((c, i) => (
                    <div key={i} style={{ padding: '14px 16px', borderRadius: 'var(--radius)', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink-1)' }}>{c.name}</span>
                        <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 99, border: '1px solid var(--border)', color: 'var(--ink-2)' }}>{c.likelihood}% Match Likelihood</span>
                      </div>
                      <div style={{ height: 8, background: 'var(--border)', borderRadius: 4, overflow: 'hidden', marginBottom: 8 }}>
                        <div style={{ width: `${c.likelihood}%`, height: '100%', background: i === 0 ? 'linear-gradient(90deg,var(--teal),var(--emerald))' : 'var(--ink-4)', borderRadius: 4, transition: 'width 1s ease' }} />
                      </div>
                      <p style={{ fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.6, margin: 0 }}>{c.explanation}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Clinical reasoning log */}
              <div style={{ padding: '20px 24px', borderRadius: 'var(--radius)', background: '#1e293b', color: 'var(--surface)' }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--teal)', textTransform: 'uppercase', letterSpacing: '.8px', marginBottom: 10 }}>Clinical Reasoning Log</div>
                <p style={{ fontSize: 13, lineHeight: 1.7, color: '#cbd5e1', margin: 0 }}>{finalReport.clinicalSummary}</p>
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, color: '#94a3b8' }}>Matched Specialty: <strong style={{ color: '#fff' }}>{finalReport.specialtyNeeded}</strong></span>
                  <span style={{ fontSize: 10, fontFamily: 'monospace', background: '#0f172a', padding: '3px 8px', borderRadius: 4, color: '#64748b', letterSpacing: '2px' }}>ADA-L3</span>
                </div>
              </div>

              {/* Recommendations grid */}
              {finalReport.recommendations?.length > 0 && (
                <div className="card">
                  <div className="card-header"><div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.5px' }}>Actionable Relief & Safety Actions</div></div>
                  <div className="card-body">
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      {finalReport.recommendations.map((r, i) => (
                        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 14px', background: 'var(--surface-2)', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" style={{ flexShrink: 0, marginTop: 1 }}><polyline points="20 6 9 17 4 12"/></svg>
                          <span style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.5 }}>{r}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, paddingBottom: 8 }}>
                <button className="btn btn-secondary btn-lg" onClick={() => window.location.href = '/care-chain'}>
                  Locate Matched Facilities ›
                </button>
                <button className="btn btn-primary btn-lg" style={{ background: '#dc2626', borderColor: '#dc2626' }} onClick={() => window.location.href = '/telemedicine'}>
                  Start Doctor WebRTC Consult
                </button>
              </div>

              {/* Disclaimer */}
              <div style={{ padding: '14px 20px', background: 'var(--surface-2)', borderRadius: 'var(--radius)', fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.6, textAlign: 'center' }}>
                <strong>Advisory Disclaimer:</strong> MedBridge Clinical Triage provides statistical diagnostics based on model calculations and general regional clinical pathways. For physical diagnostic anomalies, please consult our telehealth doctors or visit your nearest public health provider directly.
              </div>

              <button className="btn btn-secondary" onClick={resetSession}>↺ Start New Assessment</button>
            </div>
          );
        })()}

      </div>
    </div>
  );
}

const TL_TYPE_CONFIG = {
  TRIAGE:       { color: '#dc2626', bg: '#fee2e2', label: 'TRIAGE',       icon: Stethoscope },
  CONSULTATION: { color: '#7c3aed', bg: '#ede9fe', label: 'CONSULTATION', icon: Video },
  VACCINE:      { color: '#d97706', bg: '#fef3c7', label: 'VACCINE',      icon: Syringe },
  PRESCRIPTION: { color: '#0891b2', bg: '#e0f2fe', label: 'PRESCRIPTION', icon: Pill },
  BOOKING:      { color: '#059669', bg: '#d1fae5', label: 'BOOKING',      icon: CalendarDays },
  DEFAULT:      { color: '#64748b', bg: '#f1f5f9', label: 'EVENT',        icon: ClipboardList },
};

function detectEventType(ev) {
  const t = (ev.event || '').toLowerCase() + (ev.description || '').toLowerCase();
  if (t.includes('triage') || t.includes('symptom check')) return 'TRIAGE';
  if (t.includes('teleconsult') || t.includes('consultation') || t.includes('video')) return 'CONSULTATION';
  if (t.includes('vaccine') || t.includes('vaccination') || t.includes('immuniz')) return 'VACCINE';
  if (t.includes('prescri') || t.includes('medication')) return 'PRESCRIPTION';
  if (t.includes('appointment') || t.includes('booking') || t.includes('booked')) return 'BOOKING';
  return 'DEFAULT';
}

export function HealthTimeline() {
  const { user } = useAuth();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);
  const [filter, setFilter] = useState('ALL');

  useEffect(() => {
    if (!user?.id) return;
    async function fetchTimeline() {
      setLoading(true);
      const { data } = await supabase
        .from('health_timeline')
        .select('*')
        .eq('patient_id', user.id)
        .order('created_at', { ascending: false });
      setEvents(data || []);
      setLoading(false);
    }
    fetchTimeline();
  }, [user?.id]);

  const allTypes = ['ALL', 'TRIAGE', 'CONSULTATION', 'PRESCRIPTION', 'BOOKING'];
  const filtered = filter === 'ALL' ? events : events.filter(ev => detectEventType(ev) === filter);

  return (
    <div className="page">
      <div className="container" style={{ maxWidth: 860 }}>
        <div className="page-head animate-up">
          <div>
            <div className="section-eyebrow" style={{ marginBottom: 10 }}>Health History</div>
            <h1 className="page-title">Your health timeline</h1>
            <p style={{ color: 'var(--ink-2)', fontSize: 15, marginTop: 8 }}>Every consultation, triage, and prescription — in one place.</p>
          </div>
          <button className="btn btn-secondary btn-sm">Export PDF</button>
        </div>

        {/* Filter pills */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 28 }} className="animate-up delay-1">
          {allTypes.map(t => {
            const cfg = TL_TYPE_CONFIG[t] || TL_TYPE_CONFIG.DEFAULT;
            const Icon = t === 'ALL' ? Layers : cfg.icon;
            return (
              <button key={t} onClick={() => setFilter(t)}
                style={{ padding: '6px 14px', borderRadius: 99, fontSize: 12, fontWeight: 700, cursor: 'pointer', border: filter === t ? `2px solid ${cfg.color}` : '1.5px solid var(--border)', background: filter === t ? cfg.bg : 'var(--surface-2)', color: filter === t ? cfg.color : 'var(--ink-3)', fontFamily: 'var(--font-body)', transition: 'all .15s', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Icon size={14} color={filter === t ? cfg.color : 'var(--ink-3)'} />
                {t === 'ALL' ? 'All Events' : cfg.label}
              </button>
            );
          })}
          <span style={{ fontSize: 13, color: 'var(--ink-3)', alignSelf: 'center', marginLeft: 4 }}>{filtered.length} event{filtered.length !== 1 ? 's' : ''}</span>
        </div>

        {loading && (
          <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--ink-3)' }}>
            <div className="spinner" style={{ margin: '0 auto 14px' }} />
            <div style={{ fontSize: 14 }}>Loading your health history…</div>
          </div>
        )}

        {!loading && events.length === 0 && (
          <div style={{ textAlign: 'center', padding: '64px 0', color: 'var(--ink-3)' }}>
            <div style={{ fontSize: 44, marginBottom: 16 }}><ClipboardList size={44} color="var(--ink-3)" /></div>
            <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 8, color: 'var(--ink-2)' }}>No health events yet</div>
            <div style={{ fontSize: 14 }}>Your consultations and medical events will appear here as you use MedBridge.</div>
          </div>
        )}

        {/* Timeline */}
        <div style={{ position: 'relative' }} className="animate-up delay-2">
          {/* Vertical line */}
          {filtered.length > 0 && (
            <div style={{ position: 'absolute', left: 19, top: 28, bottom: 28, width: 2, background: 'linear-gradient(to bottom, var(--teal), var(--border))', borderRadius: 2, zIndex: 0 }} />
          )}

          {filtered.map((ev, i) => {
            const type = detectEventType(ev);
            const cfg = TL_TYPE_CONFIG[type];
            const isOpen = expanded === i;
            const lines = (ev.description || '').split('\n').filter(Boolean);
            const preview = lines.slice(0, 2).join(' · ');
            const hasMore = lines.length > 2 || (ev.description || '').length > 160;

            return (
              <div key={i} style={{ display: 'flex', gap: 18, marginBottom: 20, position: 'relative', zIndex: 1 }}>
                {/* Dot */}
                <div style={{ flexShrink: 0, width: 40, height: 40, borderRadius: '50%', background: cfg.bg, border: `2px solid ${cfg.color}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, zIndex: 2, boxShadow: `0 0 0 4px var(--surface)` }}>
                  {cfg.icon && <cfg.icon size={18} color={cfg.color} />}
                </div>

                {/* Card */}
                <div style={{ flex: 1, border: `1.5px solid ${isOpen ? cfg.color : 'var(--border)'}`, borderRadius: 12, background: 'var(--surface)', overflow: 'hidden', transition: 'border-color .2s', boxShadow: isOpen ? `0 4px 20px ${cfg.color}22` : '0 1px 4px rgba(0,0,0,.04)' }}>
                  {/* Card header — always visible, clickable */}
                  <div style={{ padding: '14px 18px', cursor: hasMore ? 'pointer' : 'default', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}
                    onClick={() => hasMore && setExpanded(isOpen ? null : i)}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: cfg.color, background: cfg.bg, padding: '2px 9px', borderRadius: 99, letterSpacing: '.5px' }}>{cfg.label}</span>
                        {ev.highlight && <span style={{ fontSize: 11, fontWeight: 700, color: '#d97706', background: '#fef3c7', padding: '2px 9px', borderRadius: 99 }}>FOLLOW-UP REQUIRED</span>}
                        <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>{ev.date}</span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink-1)', marginBottom: 4 }}>{ev.event}</div>
                      {!isOpen && (
                        <div style={{ fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>
                          {preview}{hasMore ? '…' : ''}
                        </div>
                      )}
                    </div>
                    {hasMore && (
                      <div style={{ fontSize: 18, color: cfg.color, flexShrink: 0, marginTop: 2, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}>⌄</div>
                    )}
                  </div>

                  {/* Expanded body */}
                  {isOpen && (
                    <div style={{ padding: '0 18px 16px', borderTop: `1px solid ${cfg.color}22` }}>
                      <div style={{ paddingTop: 14 }}>
                        {lines.map((line, li) => {
                          const isHeader = line.endsWith(':') || line.startsWith('Symptom') || line.startsWith('Prescribed') || line.startsWith('Doctor') || line.startsWith('Notes') || line.startsWith('Slot');
                          return (
                            <div key={li} style={{ fontSize: isHeader ? 11 : 13.5, fontWeight: isHeader ? 700 : 400, color: isHeader ? cfg.color : 'var(--ink-2)', letterSpacing: isHeader ? '.5px' : 0, textTransform: isHeader ? 'uppercase' : 'none', marginBottom: isHeader ? 4 : 8, lineHeight: 1.6 }}>
                              {line}
                            </div>
                          );
                        })}
                      </div>
                      {/* Action buttons per type */}
                      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                        {type === 'TRIAGE' && (
                          <button className="btn btn-secondary btn-sm" style={{ fontSize: 12, color: cfg.color, borderColor: cfg.color }}
                            onClick={() => window.location.href = '/symptoms'}>
                            🔁 Run New Triage
                          </button>
                        )}
                        {type === 'CONSULTATION' && (
                          <button className="btn btn-secondary btn-sm" style={{ fontSize: 12, color: cfg.color, borderColor: cfg.color }}
                            onClick={() => window.location.href = '/telemedicine'}>
                            <Video size={14} /> Book Follow-up
                          </button>
                        )}
                        {(type === 'PRESCRIPTION' || type === 'CONSULTATION') && (
                          <button className="btn btn-secondary btn-sm" style={{ fontSize: 12 }}
                            onClick={() => window.location.href = '/medications'}>
                            <Pill size={14} /> View Medications
                          </button>
                        )}
                        {type === 'BOOKING' && (
                          <button className="btn btn-secondary btn-sm" style={{ fontSize: 12 }}
                            onClick={() => window.location.href = '/telemedicine'}>
                            <Calendar size={14} /> View Appointment
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
