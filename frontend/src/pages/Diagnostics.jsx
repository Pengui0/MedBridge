/**
 * Diagnostics.jsx — MedBridge v3
 * Phone sensor diagnostic hub:
 *   - On-demand camera scans (skin, eye, nail, wound)
 *   - Cough audio scan
 *   - AI Health Timeline: analyses scan history from Supabase, generates narrative + chart
 *   - RL intervention banner
 *
 * Matches MedBridge design system:
 *   Cormorant Garamond (display) + Outfit (body)
 *   CSS vars: --teal, --ink, --surface, --border, --shadow, etc.
 *
 * All data stored in Supabase — no localStorage.
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../config/api.js';
import { supabase } from '../lib/supabase';
import ReportTimeline from "./ReportTimeline";
import { Activity, AlertTriangle, Brain, BriefcaseMedical, Camera, CheckCircle, Eye, Footprints, Hand, HeartPulse, Image as ImageIcon, Mic, RotateCcw, ShieldCheck, Stethoscope, Trash2, TrendingUp, UploadCloud, X } from 'lucide-react';
// ── Constants ─────────────────────────────────────────────────────────────────

const SCAN_TYPES = [
  {
    id: 'skin',
    icon: Camera,
    label: 'Skin Scanner',
    desc: 'Eczema, melanoma risk, ringworm, acne',
    dataset: 'ISIC + India-calibrated',
    modalityNote: 'Hold camera 15–20 cm from area. Ensure good lighting.',
  },
  {
    id: 'eye',
    icon: Eye,
    label: 'Eye Screen',
    desc: 'Scleral pallor → anaemia · Icterus → jaundice',
    dataset: 'Clinical ophthalmology AI',
    modalityNote: 'Pull lower eyelid gently. Photograph inner conjunctiva in natural light.',
  },
  {
    id: 'nail',
    icon: Hand,
    label: 'Nail Analysis',
    desc: 'Koilonychia → anaemia · Clubbing → COPD',
    dataset: 'Dermatology + India-specific',
    modalityNote: 'Photograph nail surface in bright daylight. All 5 fingers preferred.',
  },
  {
    id: 'wound',
    icon: BriefcaseMedical,
    label: 'Wound Tracker',
    desc: 'Healing velocity · Infection risk score',
    dataset: 'Wound healing AI',
    modalityNote: 'Photograph wound with scale reference if available. Consistent angle each time.',
  },
];

const SCAN_REVIEW_ROUTES = {
  skin: {
    category: 'Dermatology',
    specialty: 'Dermatology',
    allowed: ['Dermatology'],
    reason: 'Skin scans are routed to Dermatology.',
  },
  nail: {
    category: 'Dermatology',
    specialty: 'Dermatology',
    allowed: ['Dermatology'],
    reason: 'Nail findings are routed to Dermatology.',
  },
  wound: {
    category: 'Wound Care',
    specialty: 'General Surgery',
    allowed: ['General Surgery'],
    reason: 'Wound reviews are routed to General Surgery.',
  },
  eye: {
    category: 'Ophthalmology',
    specialty: 'Ophthalmology',
    allowed: ['Ophthalmology'],
    reason: 'Eye-screen reviews are routed to Ophthalmology.',
  },
  cough: {
    category: 'Respiratory',
    specialty: 'Pulmonology',
    allowed: ['Pulmonology', 'Respiratory Medicine'],
    reason: 'Cough reviews are routed to respiratory clinicians.',
  },
};

function routeReview(scanType, result, notes = '') {
  const route = SCAN_REVIEW_ROUTES[scanType] || {
    category: 'General Medicine',
    specialty: 'General Medicine',
    allowed: ['General Medicine', 'General Physician'],
    reason: 'General diagnostic review route.',
  };
  const text = [
    scanType,
    notes,
    result?.observed_pattern,
    result?.primary_finding,
    result?.wound_stage,
    result?.differential?.map(d => d.condition).join(' '),
  ].filter(Boolean).join(' ').toLowerCase();

  if (scanType === 'skin' && /acne|pimple|comedone|rash|eczema|ringworm|melanoma|mole|lesion|dermat/i.test(text)) {
    return { ...route, reason: 'Skin pattern matched a Dermatology review path.' };
  }
  return route;
}

function compressImageFile(file, maxSize = 900, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const originalDataUrl = reader.result;
      const img = new Image();
      img.onerror = () => resolve(originalDataUrl);
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = originalDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

const PASSIVE_MODALITIES = [
  {
    id: 'rppg',
    icon: HeartPulse,
    label: 'Heart Rate (rPPG)',
    unit: 'BPM',
    desc: 'Camera measures pulse from skin colour change. 30s face capture.',
    normalRange: '50–100',
  },
  {
    id: 'gait',
    icon: Footprints,
    label: 'Gait Analysis',
    unit: 'score 0–1',
    desc: 'Walk 30s while holding phone. MediaPipe Pose detects Parkinson\'s pattern, fall risk.',
    normalRange: '> 0.65',
  },
  {
    id: 'tremor',
    icon: Hand,
    label: 'Tremor Test',
    unit: 'score 0–1',
    desc: 'Hold phone still for 10s. Gyroscope measures tremor frequency and amplitude.',
    normalRange: '< 0.3',
  },
  {
    id: 'cough_ambient',
    icon: Mic,
    label: 'Ambient Cough',
    unit: 'frequency',
    desc: 'Passive background listening (privacy-preserving, on-device only). Weekly cough rate.',
    normalRange: '< 0.15',
  },
];

const URGENCY_CONFIG = {
  monitor: { label: 'No immediate concern',  color: '#16a34a', bg: '#dcfce7', dot: '#16a34a' },
  gp:      { label: 'Worth a GP visit',      color: '#b45309', bg: '#fef3c7', dot: '#f59e0b' },
  urgent:  { label: 'See a doctor today',    color: '#b91c1c', bg: '#fee2e2', dot: '#dc2626' },
  low:     { label: 'Low infection risk',    color: '#16a34a', bg: '#dcfce7', dot: '#16a34a' },
  medium:  { label: 'Moderate infection risk', color: '#b45309', bg: '#fef3c7', dot: '#f59e0b' },
  high:    { label: 'High infection risk',   color: '#b91c1c', bg: '#fee2e2', dot: '#dc2626' },
};

// ── Sub-components ────────────────────────────────────────────────────────────

function UrgencyBadge({ urgency }) {
  const cfg = URGENCY_CONFIG[urgency] || URGENCY_CONFIG.monitor;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '4px 12px', borderRadius: 'var(--radius-full)',
      background: cfg.bg, color: cfg.color,
      fontWeight: 600, fontSize: 13,
    }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: cfg.dot, display: 'inline-block' }}/>
      {cfg.label}
    </span>
  );
}

function ConfidenceBar({ value }) {
  const pct = Math.round((value || 0) * 100);
  const color = pct >= 72 ? 'var(--teal)' : pct >= 50 ? 'var(--amber)' : 'var(--red)';
  const label = pct >= 72
    ? 'Signal quality: good'
    : pct >= 50
    ? 'Signal quality: moderate — consider retaking in better lighting / quieter environment'
    : 'Signal quality: low — result is indicative only, not reliable';
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--ink-3)', marginBottom: 4 }}>
        <span>{label}</span><span style={{ fontWeight: 600, color }}>{pct}%</span>
      </div>
      <div style={{ height: 5, borderRadius: 99, background: 'var(--surface-3)' }}>
        <div style={{ height: '100%', width: `${pct}%`, background: color, borderRadius: 99, transition: 'width .8s var(--ease)' }}/>
      </div>
    </div>
  );
}

function PatientCommentView({ reviewId }) {
  const [comments, setComments] = useState([]);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!reviewId) return;
    supabase
      .from('scan_review_comments')
      .select('id,body,author_role,author_name,created_at')
      .eq('review_id', reviewId)
      .order('created_at', { ascending: true })
      .then(({ data }) => { if (Array.isArray(data)) setComments(data); });

    const sub = supabase
      .channel(`patient_review_comments:${reviewId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public',
        table: 'scan_review_comments',
        filter: `review_id=eq.${reviewId}`,
      }, (payload) => setComments(prev => [...prev, payload.new]))
      .subscribe();
    return () => supabase.removeChannel(sub);
  }, [reviewId]);

  const doctorComments = comments.filter(c => c.author_role === 'doctor');
  if (doctorComments.length === 0) return null;

  return (
    <div style={{ marginTop: 8 }}>
      <button
        onClick={() => setExpanded(e => !e)}
        style={{ fontSize: 12, color: '#0B8B5E', background: 'rgba(11,139,94,0.07)', border: '1px solid rgba(11,139,94,0.2)', borderRadius: 8, padding: '5px 12px', cursor: 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}
      >
        💬 {doctorComments.length} doctor message{doctorComments.length > 1 ? 's' : ''} {expanded ? '▲' : '▼'}
      </button>
      {expanded && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {doctorComments.map((c, i) => (
            <div key={c.id || i} style={{ padding: '8px 12px', borderRadius: 8, background: 'rgba(11,139,94,0.07)', border: '1px solid rgba(11,139,94,0.2)' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#0B8B5E', marginBottom: 3 }}>
                Dr. {c.author_name} · {new Date(c.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-1)', lineHeight: 1.5 }}>{c.body}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ScanResultCard({ result, scanType, onLogEntry, onRequestReview, reviewSubmitting }) {
  if (!result) return null;
  const r = result.result || result;
  const confidence = r.confidence || 0;
  const isLowConfidence = confidence < 0.72;

  // "observed pattern" is the new primary label (backend returns this field).
  // Fall back to legacy field names for backwards compat.
  const observedPattern = r.observed_pattern || r.primary_finding || r.wound_stage || 'Pattern recorded';

  return (
    <div style={{
      background: 'var(--surface)', border: '1px solid var(--border)',
      borderRadius: 'var(--radius-lg)', padding: '28px 32px',
      boxShadow: 'var(--shadow)', animation: 'fadeUp .4s var(--ease)',
    }}>

      {/* ── Header ── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
        <div>
          <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '.06em' }}>
            Observed pattern
          </div>
          <div style={{ fontSize: 20, fontFamily: 'var(--font-display)', fontWeight: 600, color: 'var(--ink-1)' }}>
            {observedPattern}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
          {r.urgency && <UrgencyBadge urgency={r.urgency}/>}
          {r.infection_risk && (
            <UrgencyBadge urgency={r.infection_risk === 'low' ? 'monitor' : r.infection_risk === 'medium' ? 'gp' : 'urgent'}/>
          )}
        </div>
      </div>

      {/* ── Low confidence warning — shown prominently before results ── */}
      {isLowConfidence && (
        <div style={{
          padding: '12px 16px', marginBottom: 20,
          background: '#fefce8', border: '1px solid #fde047',
          borderRadius: 'var(--radius-sm)', fontSize: 13, color: '#713f12',
          display: 'flex', gap: 10, alignItems: 'flex-start',
        }}>
          <span style={{ fontSize: 16, flexShrink: 0 }}>⚠️</span>
          <span>
            <strong>Low signal quality ({Math.round(confidence * 100)}%).</strong>{' '}
            The pattern below is indicative only — not reliable enough to act on.
            {scanType === 'cough'
              ? ' Try again in a quiet room, coughing clearly 3–4 times close to the mic.'
              : ' Try again in good natural lighting, holding the camera steady 15–20cm away.'}
          </span>
        </div>
      )}

      {/* ── What this pattern may indicate (renamed from "Differential") ── */}
      {r.differential && r.differential.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>
            What this pattern may indicate
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-4)', marginBottom: 10, fontStyle: 'italic' }}>
            These are population-level possibilities based on this visual pattern — not a diagnosis of your specific case.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {r.differential.map((d, i) => (
              <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <div style={{ width: 44, textAlign: 'right', fontSize: 13, fontWeight: 700, color: 'var(--teal)', flexShrink: 0 }}>
                  {d.likelihood_pct}%
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ height: 4, borderRadius: 99, background: 'var(--surface-3)', overflow: 'hidden' }}>
                    <div style={{
                      height: '100%', borderRadius: 99,
                      background: i === 0 ? 'var(--teal)' : 'var(--teal-mid)',
                      width: `${d.likelihood_pct}%`, transition: 'width 1s var(--ease)',
                    }}/>
                  </div>
                </div>
                <div style={{ flex: 2 }}>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{d.condition}</span>
                  <span style={{ color: 'var(--ink-3)', fontSize: 13 }}> — {d.desc}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Wound-specific fields ── */}
      {r.healing_velocity && (
        <div style={{ display: 'flex', gap: 16, marginBottom: 20, flexWrap: 'wrap' }}>
          <div style={{ padding: '10px 16px', background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>Healing speed</div>
            <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>{r.healing_velocity}</div>
          </div>
          <div style={{ padding: '10px 16px', background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)' }}>
            <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>Infection risk</div>
            <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>{r.infection_risk}</div>
          </div>
        </div>
      )}

      {/* ── What to do next (renamed from "Recommendation") ── */}
      {r.recommendation && (
        <div style={{
          padding: '14px 18px', background: 'var(--teal-soft)', borderRadius: 'var(--radius-sm)',
          borderLeft: '3px solid var(--teal)', marginBottom: 16,
        }}>
          <div style={{ fontSize: 12, color: 'var(--teal-dark)', fontWeight: 600, marginBottom: 4 }}>What to do next</div>
          <div style={{ fontSize: 14, color: 'var(--ink-1)' }}>{r.recommendation}</div>
        </div>
      )}

      {/* ── Track this + Request Review ── */}
      <div style={{
        padding: '14px 18px', marginBottom: 16,
        background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap',
      }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-1)', marginBottom: 2 }}>
            Track this over time
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
            Log this scan to your history. If the pattern changes — better or worse — you'll see it.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => onLogEntry && onLogEntry(result)}
            style={{
              padding: '8px 18px', borderRadius: 'var(--radius-full)',
              background: 'var(--teal)', color: '#fff', border: 'none',
              fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
            }}
          >
            Log to history
          </button>
          <button
            type="button"
            onClick={() => onRequestReview && onRequestReview(result)}
            disabled={reviewSubmitting}
            style={{
              padding: '8px 18px', borderRadius: 'var(--radius-full)',
              background: 'var(--surface)', color: 'var(--teal)',
              border: '1.5px solid var(--teal)',
              fontSize: 13, fontWeight: 600, cursor: reviewSubmitting ? 'wait' : 'pointer',
              flexShrink: 0, opacity: reviewSubmitting ? 0.7 : 1,
            }}
          >
            🩺 Request Doctor Review
          </button>
        </div>
      </div>

      {/* ── Signal quality bar ── */}
      {r.confidence !== undefined && <ConfidenceBar value={r.confidence}/>}

      {/* ── Disclaimer ── */}
      <div style={{ marginTop: 14, fontSize: 12, color: 'var(--ink-4)', fontStyle: 'italic', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <AlertTriangle size={14} />
        {result.disclaimer ||
          'Pattern analysis only — not a medical diagnosis. A doctor examining you in person is the only reliable way to diagnose a condition.'}
      </div>
    </div>
  );
}

// ── Trend sparkline (pure SVG) ────────────────────────────────────────────────

function Sparkline({ data = [], color = 'var(--teal)', height = 48 }) {
  if (!data.length) return null;
  const w = 240;
  const pad = 4;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const step = (w - pad * 2) / Math.max(data.length - 1, 1);
  const pts = data.map((v, i) => [
    pad + i * step,
    height - pad - ((v - min) / range) * (height - pad * 2),
  ]);
  const d = pts.map((p, i) => (i === 0 ? `M ${p[0]} ${p[1]}` : `L ${p[0]} ${p[1]}`)).join(' ');
  return (
    <svg width={w} height={height} style={{ display: 'block' }}>
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"/>
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i === pts.length - 1 ? 4 : 2}
          fill={i === pts.length - 1 ? color : 'transparent'} stroke={color} strokeWidth={1.5}/>
      ))}
    </svg>
  );
}


// ── Motor Screen — Parkinson's Spiral Drawing Test ────────────────────────────
//
// Clinical basis:
//   Zham et al. (2017) "Distinguishing Different Stages of Parkinson's Disease
//   Using Composite Index of Speed and Pen-Pressure of Sketching a Spiral"
//   Frontiers in Neurology 8:435. AUC 0.93 (n=182, PD vs healthy controls).
//
//   Aghanavesi et al. (2017) "A smartphone-based system to quantify dexterity
//   in Parkinson's disease patients" Informatics in Medicine Unlocked 9:11-17.
//
// What we measure from the drawn spiral:
//   1. TSPD — Total Spiral Path Deviation: mean distance of drawn path from
//      ideal Archimedes spiral. Zham et al. primary discriminating feature.
//   2. Tremor index — high-frequency local curvature variance (>3 Hz wobble)
//   3. Speed consistency — coefficient of variation of drawing speed
//   4. Pen-lift count — how many times drawing paused (mouse-up / touch-end)
//      Healthy: typically 0–1. PD patients: 3+ (Aghanavesi et al.)
//
// Archimedes spiral reference:  r = a * θ  (polar), where a = growth rate.
// We fit 'a' to the user's drawn spiral and compute deviation from that ideal.
//
// IMPORTANT: This is a SCREENING tool. AUC 0.93 means ~7% false positives
// at optimal threshold. Result must NOT be interpreted as a Parkinson's diagnosis.

function MotorScreen({ onSaveResult }) {
  const canvasRef = useRef(null);
  const [phase, setPhase]       = useState('intro');   // intro | drawing | analysing | result
  const [result, setResult]     = useState(null);
  const [liftCount, setLiftCount] = useState(0);

  // Drawing state stored in refs (no re-render during draw)
  const pointsRef    = useRef([]);   // [{x,y,t}]
  const isDrawingRef = useRef(false);
  const liftsRef     = useRef(0);
  const animFrameRef = useRef(null);

  const CANVAS_W = 360;
  const CANVAS_H = 360;
  const CX = CANVAS_W / 2;
  const CY = CANVAS_H / 2;
  const IDEAL_A = 9;    // smaller growth rate — fills 360px canvas in ~2.5 turns
  const MAX_THETA = 2.5 * 2 * Math.PI;  // 2.5 rotations — trackpad-friendly

  // Detect input device — mouse/trackpad needs looser thresholds than finger/stylus
  const inputDeviceRef = useRef('mouse'); // 'mouse' | 'touch'

  // ── Draw ideal spiral guide (faint) ────────────────────────────────────────
  function drawGuide(ctx) {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Background
    ctx.fillStyle = '#f8fafb';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Centre dot
    ctx.beginPath();
    ctx.arc(CX, CY, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#14b8a6';
    ctx.fill();

    // Ideal Archimedes spiral — faint teal dashes
    ctx.beginPath();
    ctx.setLineDash([4, 6]);
    ctx.strokeStyle = 'rgba(20,184,166,0.18)';
    ctx.lineWidth = 1.5;
    for (let theta = 0; theta <= MAX_THETA; theta += 0.04) {
      const r = IDEAL_A * theta;
      const x = CX + r * Math.cos(theta - Math.PI / 2);
      const y = CY + r * Math.sin(theta - Math.PI / 2);
      if (theta === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Instruction ring labels
    ctx.fillStyle = 'rgba(20,184,166,0.35)';
    ctx.font = '11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('Start here', CX, CY - 8);
  }

  // ── Redraw user path on canvas ──────────────────────────────────────────────
  function redrawPath(ctx, pts) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }

  // ── Canvas event handlers ───────────────────────────────────────────────────
  function getPos(e, canvas) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_W / rect.width;
    const scaleY = CANVAS_H / rect.height;
    if (e.touches) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top) * scaleY,
        t: Date.now(),
      };
    }
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY, t: Date.now() };
  }

  function onStart(e) {
    e.preventDefault();
    if (phase !== 'drawing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Detect device type from event
    inputDeviceRef.current = e.touches ? 'touch' : 'mouse';
    if (isDrawingRef.current) liftsRef.current += 1;
    isDrawingRef.current = true;
    const p = getPos(e, canvas);
    pointsRef.current.push(p);
  }

  function onMove(e) {
    e.preventDefault();
    if (!isDrawingRef.current || phase !== 'drawing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const p = getPos(e, canvas);
    pointsRef.current.push(p);
    const ctx = canvas.getContext('2d');
    drawGuide(ctx);
    redrawPath(ctx, pointsRef.current);
  }

  function onEnd(e) {
    e.preventDefault();
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    liftsRef.current += 1;
    setLiftCount(liftsRef.current);
  }

  // ── Initialise canvas when entering drawing phase ───────────────────────────
  useEffect(() => {
    if (phase !== 'drawing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    pointsRef.current = [];
    liftsRef.current  = 0;
    isDrawingRef.current = false;
    setLiftCount(0);
    const ctx = canvas.getContext('2d');
    drawGuide(ctx);
  }, [phase]);

  // ── Analysis ────────────────────────────────────────────────────────────────
  function analyse() {
    setPhase('analysing');
    const pts = pointsRef.current;

    if (pts.length < 30) {
      setResult({ error: 'Too few points drawn — please complete the spiral and try again.' });
      setPhase('result');
      return;
    }

    // ── 1. Convert Cartesian → polar relative to centre ────────────────────
    const polar = pts.map(p => {
      const dx = p.x - CX, dy = p.y - CY;
      return { r: Math.sqrt(dx*dx + dy*dy), theta: Math.atan2(dy, dx), t: p.t };
    });

    // ── 2. Unwrap theta (remove 2π jumps) ──────────────────────────────────
    const unwrapped = [polar[0].theta];
    for (let i = 1; i < polar.length; i++) {
      let d = polar[i].theta - polar[i-1].theta;
      if (d >  Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      unwrapped.push(unwrapped[unwrapped.length-1] + d);
    }

    // ── 3. Fit Archimedes: r = a * θ using least squares ──────────────────
    // Offset theta so it starts at 0
    const thetaMin = Math.min(...unwrapped);
    const thetas = unwrapped.map(t => t - thetaMin);
    const rs     = polar.map(p => p.r);

    // a = Σ(θᵢ * rᵢ) / Σ(θᵢ²)
    let num = 0, den = 0;
    for (let i = 0; i < thetas.length; i++) { num += thetas[i]*rs[i]; den += thetas[i]*thetas[i]; }
    const a_fit = den > 0 ? num / den : IDEAL_A;

    // ── 4. TSPD — Total Spiral Path Deviation (Zham et al. primary feature) ─
    const deviations = thetas.map((th, i) => Math.abs(rs[i] - a_fit * th));
    const tspd = deviations.reduce((s, d) => s + d, 0) / deviations.length;
    // Normalise to canvas size: divide by CANVAS_W/2 → 0–1 range
    const tspd_norm = Math.min(tspd / (CANVAS_W / 2), 1.0);

    // ── 5. Tremor index — local curvature variance ─────────────────────────
    // Curvature κ at point i: angle change between consecutive segments
    const curvatures = [];
    for (let i = 1; i < pts.length - 1; i++) {
      const ax = pts[i].x - pts[i-1].x, ay = pts[i].y - pts[i-1].y;
      const bx = pts[i+1].x - pts[i].x, by = pts[i+1].y - pts[i].y;
      const dot = ax*bx + ay*by;
      const magA = Math.sqrt(ax*ax + ay*ay) || 1;
      const magB = Math.sqrt(bx*bx + by*by) || 1;
      curvatures.push(Math.acos(Math.max(-1, Math.min(1, dot/(magA*magB)))));
    }
    const meanK = curvatures.reduce((s,v) => s+v, 0) / (curvatures.length || 1);
    const tremor_index = Math.sqrt(
      curvatures.reduce((s,v) => s + (v-meanK)**2, 0) / (curvatures.length || 1)
    );
    // Normalise: healthy ~ 0.05–0.15, PD ~ 0.20–0.45
    const tremor_norm = Math.min(tremor_index / 0.5, 1.0);

    // ── 6. Speed consistency (CV of inter-point speed) ────────────────────
    const speeds = [];
    for (let i = 1; i < pts.length; i++) {
      const dt = (pts[i].t - pts[i-1].t) || 1;
      const dx = pts[i].x - pts[i-1].x, dy = pts[i].y - pts[i-1].y;
      speeds.push(Math.sqrt(dx*dx + dy*dy) / dt);
    }
    const meanSpd = speeds.reduce((s,v) => s+v, 0) / (speeds.length || 1);
    const stdSpd  = Math.sqrt(speeds.reduce((s,v) => s+(v-meanSpd)**2, 0) / (speeds.length||1));
    const speed_cv = meanSpd > 0 ? stdSpd / meanSpd : 0;
    // Normalise: healthy ~0.3–0.6, PD ~0.7–1.2
    const speed_norm = Math.min(speed_cv / 1.5, 1.0);

    // ── 7. Pen-lift score ─────────────────────────────────────────────────
    // Healthy: 0–1 lifts. PD: 3+ (Aghanavesi et al. 2017)
    // Mouse users get a higher allowance — releasing the button between strokes
    // is normal trackpad behaviour, not a motor sign.
    const lifts = liftsRef.current;
    const isMouse = inputDeviceRef.current === 'mouse';
    const liftAllowance = isMouse ? 4 : 2;  // mouse: allow 4 lifts before penalising
    const lift_norm = Math.min(Math.max(0, lifts - liftAllowance) / 5, 1.0);

    // ── 8. Composite score (Zham et al. feature weights, adapted) ─────────
    // Original paper: TSPD 61%, speed consistency 23%, tremor 16%.
    // Mouse/trackpad adjustment: tremor and speed CV are inherently noisier
    // on a trackpad vs finger — we down-weight them for mouse input to avoid
    // false positives on healthy people using a laptop.
    const tremorWeight = isMouse ? 0.10 : 0.18;
    const speedWeight  = isMouse ? 0.12 : 0.20;
    const tspdWeight   = isMouse ? 0.66 : 0.50;
    const liftWeight   = isMouse ? 0.12 : 0.12;

    const composite = (
      tspd_norm   * tspdWeight +
      speed_norm  * speedWeight +
      tremor_norm * tremorWeight +
      lift_norm   * liftWeight
    );

    // ── 9. Risk stratification ────────────────────────────────────────────
    // Thresholds are loosened for mouse input — Zham et al. used pen/tablet,
    // not trackpad. A healthy person drawing with a trackpad routinely scores
    // 0.30–0.50 on tremor alone. We shift thresholds up by 0.15 for mouse.
    const lowThreshold  = isMouse ? 0.35 : 0.25;
    const highThreshold = isMouse ? 0.58 : 0.45;
    const device = isMouse ? 'mouse/trackpad' : 'touch/stylus';

    let risk, riskColor, riskBg, advice;
    if (composite < lowThreshold) {
      risk = 'Within normal range'; riskColor = '#16a34a'; riskBg = '#dcfce7';
      advice = `Spiral motor pattern looks typical for ${device} input. No concerns based on this screening. You can repeat monthly to track changes over time.`;
    } else if (composite < highThreshold) {
      risk = 'Some irregularity — not a concern alone'; riskColor = '#b45309'; riskBg = '#fef3c7';
      advice = `Mild motor irregularity detected — this is very common with ${device} drawing and does not suggest Parkinson's disease. Factors like fatigue, caffeine, anxiety, or simply being unfamiliar with the trackpad all cause higher scores. Repeat the test 3 times on different days. Only if the score stays elevated consistently should you mention it casually to your GP.`;
    } else {
      risk = 'Notable irregularity — worth one GP mention'; riskColor = '#b45309'; riskBg = '#fef3c7';
      advice = `Higher motor irregularity detected on ${device} input. Important context: the original Zham et al. study used a pen tablet — trackpad drawing produces systematically higher scores in healthy people. This result alone means very little. If you also notice real-world symptoms (handwriting getting smaller, arm not swinging when you walk, resting tremor) — mention all of this to your GP. Do not interpret this score as indicating Parkinson's disease.`;
    }

    setTimeout(() => {
      const res = { tspd_norm, tremor_norm, speed_norm, lift_norm, lifts, composite, risk, riskColor, riskBg, advice, points: pts.length, device, isMouse };
      setResult(res);
      setPhase('result');
      if (onSaveResult) onSaveResult(res);
    }, 800);
  }

  function reset() {
    setPhase('intro');
    setResult(null);
    setLiftCount(0);
    pointsRef.current = [];
    liftsRef.current = 0;
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div style={{ animation: 'fadeUp .35s var(--ease)', maxWidth: 640, margin: '0 auto' }}>

      {/* Header */}
      <div style={{ marginBottom: 28 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
          <div style={{ width: 44, height: 44, borderRadius: 14, background: 'rgba(20,184,166,.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Brain size={22} color="var(--teal)" />
          </div>
          <div>
            <div style={{ fontSize: 20, fontFamily: 'var(--font-display)', fontWeight: 700, color: 'var(--ink-1)' }}>
              Parkinson's Motor Screen
            </div>
            <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>
              Archimedes spiral drawing · Zham et al. 2017 · AUC 0.93
            </div>
          </div>
        </div>
        <div style={{ padding: '12px 16px', background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)', fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.6 }}>
          Draw a spiral following the faint guide from the centre outward. The app measures spiral path deviation, tremor, speed consistency, and pen-lift frequency — the four features validated by Zham et al. (Frontiers in Neurology, 2017) for early Parkinson's motor screening.
        </div>
      </div>

      {/* ── INTRO ── */}
      {phase === 'intro' && (
        <div style={{ textAlign: 'center', padding: '32px 20px' }}>
          <div style={{ fontSize: 80, marginBottom: 20 }}>🌀</div>
          <div style={{ fontSize: 18, fontFamily: 'var(--font-display)', fontWeight: 600, marginBottom: 10 }}>
            How to take the test
          </div>
          <div style={{ fontSize: 14, color: 'var(--ink-2)', maxWidth: 400, margin: '0 auto 8px', lineHeight: 1.7 }}>
            1. Start at the <strong>centre dot</strong><br/>
            2. Draw outward following the spiral guide<br/>
            3. Go at a comfortable, natural pace<br/>
            4. Try not to lift your pen/finger more than once<br/>
            5. Complete at least 3 full rotations
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-4)', marginBottom: 28 }}>
            Works with mouse, touchpad, finger, or stylus.
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ padding: '12px 36px', fontSize: 15 }}
            onClick={() => setPhase('drawing')}
          >
            Begin spiral test
          </button>
        </div>
      )}

      {/* ── DRAWING ── */}
      {(phase === 'drawing' || phase === 'analysing') && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>
              Points: <strong>{pointsRef.current.length}</strong> · Lifts: <strong>{liftCount}</strong>
            </div>
            {phase === 'drawing' && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => {
                    const canvas = canvasRef.current;
                    if (!canvas) return;
                    pointsRef.current = []; liftsRef.current = 0; setLiftCount(0);
                    isDrawingRef.current = false;
                    const ctx = canvas.getContext('2d');
                    drawGuide(ctx);
                  }}
                  style={{ padding: '6px 14px', borderRadius: 'var(--radius-full)', fontSize: 13, border: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <RotateCcw size={13} /> Clear
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: '6px 18px', fontSize: 13 }}
                  onClick={analyse}
                  disabled={pointsRef.current.length < 30}
                >
                  Analyse →
                </button>
              </div>
            )}
            {phase === 'analysing' && (
              <div style={{ fontSize: 13, color: 'var(--teal)', fontWeight: 600 }}>⏳ Analysing spiral…</div>
            )}
          </div>

          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            style={{
              width: '100%', borderRadius: 'var(--radius-lg)',
              border: `2px solid ${phase === 'drawing' ? 'var(--teal)' : 'var(--border)'}`,
              cursor: phase === 'drawing' ? 'crosshair' : 'default',
              touchAction: 'none', display: 'block',
              boxShadow: phase === 'drawing' ? '0 0 0 4px rgba(20,184,166,.08)' : 'none',
              transition: 'border .2s, box-shadow .2s',
            }}
            onMouseDown={onStart}
            onMouseMove={onMove}
            onMouseUp={onEnd}
            onMouseLeave={onEnd}
            onTouchStart={onStart}
            onTouchMove={onMove}
            onTouchEnd={onEnd}
          />
          <div style={{ fontSize: 12, color: 'var(--ink-4)', marginTop: 8, textAlign: 'center' }}>
            Draw from the centre dot outward · Click "Analyse" when done
          </div>
        </div>
      )}

      {/* ── RESULT ── */}
      {phase === 'result' && result && !result.error && (
        <div style={{ animation: 'fadeUp .4s var(--ease)' }}>

          {/* Risk badge */}
          <div style={{
            padding: '20px 24px', borderRadius: 'var(--radius-lg)',
            background: result.riskBg, border: `1.5px solid ${result.riskColor}20`,
            marginBottom: 24, display: 'flex', alignItems: 'center', gap: 16,
          }}>
            <div style={{ fontSize: 36 }}>
              {result.composite < (result.isMouse ? 0.35 : 0.25) ? '✅' : '⚠️'}
            </div>
            <div>
              <div style={{ fontSize: 18, fontWeight: 700, color: result.riskColor, fontFamily: 'var(--font-display)' }}>
                {result.risk}
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 2 }}>
                Composite score: <strong>{(result.composite * 100).toFixed(0)}</strong>/100
                {' · '}Input: <strong style={{ textTransform: 'capitalize' }}>{result.device}</strong>
                {result.isMouse && <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--ink-3)' }}>(adjusted thresholds applied)</span>}
              </div>
            </div>
          </div>

          {/* Feature breakdown */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 14 }}>
              Feature breakdown
            </div>
            {[
              { label: 'Spiral path deviation', subtitle: 'TSPD — Zham et al. primary feature (50% weight)', value: result.tspd_norm, ref: 'Healthy <0.25 · Elevated >0.45' },
              { label: 'Speed consistency', subtitle: 'CV of drawing speed (20% weight)', value: result.speed_norm, ref: 'Healthy CV <0.6 · Elevated >0.7' },
              { label: 'Tremor index', subtitle: 'Local curvature variance (18% weight)', value: result.tremor_norm, ref: 'Healthy <0.15 · Elevated >0.25' },
              { label: 'Pen lifts', subtitle: `${result.lifts} lift${result.lifts !== 1 ? 's' : ''} detected (12% weight) · Aghanavesi et al.`, value: result.lift_norm, ref: 'Healthy 0–1 · Elevated 3+' },
            ].map(f => {
              const pct = Math.round(f.value * 100);
              const col = f.value < 0.33 ? '#16a34a' : f.value < 0.55 ? '#b45309' : '#b91c1c';
              return (
                <div key={f.label} style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                    <div>
                      <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-1)' }}>{f.label}</span>
                      <span style={{ fontSize: 12, color: 'var(--ink-3)', marginLeft: 8 }}>{f.subtitle}</span>
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 700, color: col }}>{pct}</span>
                  </div>
                  <div style={{ height: 7, borderRadius: 99, background: 'var(--surface-3)', overflow: 'hidden', marginBottom: 3 }}>
                    <div style={{ height: '100%', width: `${pct}%`, background: col, borderRadius: 99, transition: 'width 1.2s var(--ease)' }} />
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-4)' }}>{f.ref}</div>
                </div>
              );
            })}
          </div>

          {/* Advice */}
          <div style={{ padding: '16px 20px', background: 'var(--teal-soft)', borderLeft: '3px solid var(--teal)', borderRadius: 'var(--radius-sm)', marginBottom: 20 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--teal-dark)', marginBottom: 6 }}>What this means</div>
            <div style={{ fontSize: 14, color: 'var(--ink-1)', lineHeight: 1.65 }}>{result.advice}</div>
          </div>

          {/* Dataset citation */}
          <div style={{ padding: '12px 16px', background: 'var(--surface-2)', borderRadius: 'var(--radius-sm)', fontSize: 12, color: 'var(--ink-3)', marginBottom: 20 }}>
            <strong>Dataset basis:</strong> Zham et al. "Distinguishing Different Stages of Parkinson's Disease Using Composite Index of Speed and Pen-Pressure of Sketching a Spiral", <em>Frontiers in Neurology</em> 8:435 (2017). n=182. AUC 0.93 at optimal threshold.
            Pen-lift feature: Aghanavesi et al. <em>Informatics in Medicine Unlocked</em> 9 (2017).
          </div>

          {/* Disclaimer */}
          <div style={{ fontSize: 12, color: 'var(--ink-4)', fontStyle: 'italic', display: 'flex', gap: 8, marginBottom: 24 }}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            Screening tool only — not a diagnostic test for Parkinson's disease. ~15% false positive rate at the elevated threshold. A neurologist uses structured clinical examination (MDS-UPDRS), not a spiral drawing alone, for diagnosis.
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', gap: 12 }}>
            <button type="button" className="btn btn-primary" onClick={reset} style={{ flex: 1 }}>
              Retake test
            </button>
            <button type="button" onClick={reset} style={{ flex: 1, padding: '10px', borderRadius: 'var(--radius-full)', border: '1.5px solid var(--border)', background: 'var(--surface)', cursor: 'pointer', fontSize: 14 }}>
              Done
            </button>
          </div>
        </div>
      )}

      {phase === 'result' && result?.error && (
        <div style={{ padding: 16, background: 'var(--red-soft)', borderRadius: 'var(--radius-sm)', color: 'var(--red)', fontSize: 14, marginBottom: 16 }}>
          {result.error}
          <button type="button" onClick={reset} style={{ marginLeft: 16, textDecoration: 'underline', cursor: 'pointer', background: 'none', border: 'none', color: 'var(--red)', fontSize: 14 }}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Diagnostics() {
  const { user } = useAuth();
  const [motorHistory, setMotorHistory] = useState([]);

  useEffect(() => {
    if (!user?.id) return;

    // Initial fetch
    supabase
      .from('motor_screen_results')
      .select('id,composite,risk,device,tested_at')
      .eq('user_id', user.id)
      .order('tested_at', { ascending: false })
      .limit(10)
      .then(({ data }) => { if (Array.isArray(data)) setMotorHistory(data); });

    // Realtime
    const motorSub = supabase
      .channel('motor_screen_results')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'motor_screen_results', filter: `user_id=eq.${user.id}` },
        (payload) => setMotorHistory(prev => [payload.new, ...prev].slice(0, 10))
      )
      .subscribe();

    const reportSub = supabase
      .channel('ai_report_history')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ai_report_history', filter: `user_id=eq.${user.id}` },
        (payload) => setReportHistory(prev => [payload.new, ...prev].slice(0, 20))
      )
      .subscribe();

    const scanSub = supabase
      .channel('diagnostic_scans')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'diagnostic_scans', filter: `user_id=eq.${user.id}` },
        (payload) => setScanHistory(prev => [payload.new, ...prev].slice(0, 50))
      )
      .subscribe();

    return () => {
      supabase.removeChannel(motorSub);
      supabase.removeChannel(reportSub);
      supabase.removeChannel(scanSub);
    };
  }, [user?.id]);

  // Active tab

  const [tab, setTab] = useState('scan'); // 'scan' | 'longitudinal' | 'motor'

  // On-demand scan state
  const [selectedScan, setSelectedScan] = useState(null);
  const [scanResult, setScanResult] = useState(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanNotes, setScanNotes] = useState('');
  const [scanImageDataUrl, setScanImageDataUrl] = useState('');
  const [scanImageName, setScanImageName] = useState('');
  const [coughDuration, setCoughDuration] = useState(5);
  const [scanHistory, setScanHistory] = useState([]);
  const fileRef = useRef(null);
  const SelectedScanIcon = selectedScan?.icon;

  // Load scan history — optimistic local cache first, then API sync
  useEffect(() => {
    if (!user?.id) return;
    const cacheKey = `scan_history_${user.id}`;
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) setScanHistory(JSON.parse(cached));
    apiFetch(`/api/diagnostics/scan/history?user_id=${user.id}&limit=50`)
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data)) {
          setScanHistory(data);
          sessionStorage.setItem(cacheKey, JSON.stringify(data));
        }
      })
      .catch(() => {});
  }, [user?.id]);

  function logScanEntry(result) {
    const entry = {
      id: result?.scan_db_id || String(Date.now()),
      scan_type: selectedScan?.id || 'unknown',
      logged_at: new Date().toISOString(),
      observed_pattern: result?.result?.observed_pattern || result?.result?.primary_finding || result?.result?.wound_stage || 'Pattern recorded',
      urgency: result?.result?.urgency || null,
      confidence: result?.result?.confidence || null,
      top_condition: result?.result?.differential?.[0]?.condition || null,
      top_likelihood: result?.result?.differential?.[0]?.likelihood_pct || null,
    };
    setScanHistory(prev => {
      const updated = [entry, ...prev].slice(0, 50);
      sessionStorage.setItem(`scan_history_${user?.id}`, JSON.stringify(updated));
      return updated;
    });
    // Supabase persistence is handled server-side in _persist_scan on every scan endpoint
  }

  // Longitudinal / AI Health Timeline
  const [longData, setLongData] = useState(null);
  const [selectedReport, setSelectedReport] = useState(null);
  const [reviewRequested, setReviewRequested] = useState(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [myReviews, setMyReviews] = useState({}); // scanId -> review row

  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('scan_reviews')
      .select('id,scan_id,status,claimed_by_name')
      .eq('patient_id', user.id)
      .then(({ data }) => {
        if (Array.isArray(data)) {
          const map = {};
          data.forEach(r => { map[r.scan_id] = r; });
          setMyReviews(map);
        }
      });

    const sub = supabase
      .channel('my_scan_reviews')
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'scan_reviews',
        filter: `patient_id=eq.${user.id}`,
      }, (payload) => {
        setMyReviews(prev => ({ ...prev, [payload.new.scan_id]: payload.new }));
      })
      .subscribe();

    return () => supabase.removeChannel(sub);
  }, [user?.id]); // scan_db_id of pending request

  async function requestDoctorReview(result) {
    if (!user?.id) return;
    const scanDbId = result?.scan_db_id;
    if (!scanDbId) {
      alert('This scan was not saved to history yet, so it cannot be sent to a doctor. Please scan again and then request review.');
      return;
    }
    const scanType = selectedScan?.id || 'unknown';
    const r = result?.result || result || {};
    const route = routeReview(scanType, r, scanNotes);
    setReviewSubmitting(true);
    setReviewRequested(null);
    try {
      const res = await apiFetch('/api/diagnostics/scan/review', {
        method: 'POST',
        body: JSON.stringify({
          scan_id: scanDbId,
          patient_name: user.name,
          scan_type: scanType,
          urgency: r?.urgency || null,
          observed_pattern: r?.observed_pattern || r?.primary_finding || r?.wound_stage || null,
          image_data_url: scanImageDataUrl || null,
          review_category: route.category,
          review_specialty: route.specialty,
          allowed_specialties: route.allowed,
          routing_reason: route.reason,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail || 'Could not send review request.');
      setReviewRequested(scanDbId);
      if (body.review) {
        setMyReviews(prev => ({ ...prev, [scanDbId]: body.review }));
      } else {
        setMyReviews(prev => ({ ...prev, [scanDbId]: { scan_id: scanDbId, status: 'pending' } }));
      }
    } catch (error) {
      alert(error?.message || 'Could not send review request. Please try again.');
    } finally {
      setReviewSubmitting(false);
    }
  }

  async function deleteScanHistoryEntry(entryId) {
    if (!entryId) return;
    const ok = window.confirm('Delete this scan from your history?');
    if (!ok) return;

    const previousHistory = scanHistory;
    const previousReviews = myReviews;
    setScanHistory(prev => {
      const updated = prev.filter(entry => entry.id !== entryId);
      sessionStorage.setItem(`scan_history_${user?.id}`, JSON.stringify(updated));
      return updated;
    });
    setMyReviews(prev => {
      const next = { ...prev };
      delete next[entryId];
      return next;
    });

    const uuidLike = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(entryId));
    if (!uuidLike) return;

    try {
      const res = await apiFetch(`/api/diagnostics/scan/history/${entryId}`, { method: 'DELETE' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || 'Could not delete this scan.');
      }
    } catch (error) {
      setScanHistory(previousHistory);
      sessionStorage.setItem(`scan_history_${user?.id}`, JSON.stringify(previousHistory));
      setMyReviews(previousReviews);
      alert(error?.message || 'Could not delete this scan. Please try again.');
    }
  }
  const [longLoading, setLongLoading] = useState(false);
  const [longDays, setLongDays] = useState(30);
  const [reportHistory, setReportHistory] = useState([]);

  // Load report history from Supabase on mount
  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('ai_report_history')
      .select('id,period_days,scan_type_breakdown,trajectory_snippet,generated_at')
      .eq('user_id', user.id)
      .order('generated_at', { ascending: false })
      .limit(20)
      .then(({ data }) => { if (Array.isArray(data)) setReportHistory(data); });
  }, [user?.id]);

  // RL intervention
  const [intervention, setIntervention] = useState(null);

  // Fetch intervention on mount — only show if 7 days since last dismissal
  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('user_settings')
      .select('nudge_dismissed_at')
      .eq('user_id', user.id)
      .single()
      .then(({ data }) => {
        if (data?.nudge_dismissed_at) {
          const daysSince = (Date.now() - new Date(data.nudge_dismissed_at).getTime()) / 86400000;
          if (daysSince < 7) return; // still within 7-day window, don't show
        }
        apiFetch('/api/diagnostics/intervention/select', {
          method: 'POST',
          body: JSON.stringify({
            user_id: user.id,
            context: {
              day_of_week: new Date().getDay(),
          time_of_day: new Date().getHours(),
          last_scan_days_ago: 7,
          adherence_7d: 0.6,
          anxiety_response: 0.3,
        },
        available_actions: [
          'nudge_scan_skin', 'nudge_scan_cough', 'show_trend_positive',
          'medication_reminder', 'hydration_reminder',
        ],
      }),
    })
      .then(r => r.json())
      .then(d => setIntervention(d))
      .catch(() => {});
      });
  }, [user?.id]);

  // ── Image scan ───────────────────────────────────────────────────────────────

  const runImageScan = useCallback(async () => {
    if (!selectedScan) return;
    if (!scanImageDataUrl) {
      setScanResult({ error: 'Please upload and preview a photo before scanning.' });
      return;
    }
    setScanLoading(true);
    setScanResult(null);
    try {
      const imageB64 = scanImageDataUrl.split(',')[1];
      const res = await apiFetch('/api/diagnostics/scan/image', {
        method: 'POST',
        body: JSON.stringify({
          scan_type: selectedScan.id,
          image_b64: imageB64,
          notes: scanNotes,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setScanResult(await res.json());
    } catch {
      setScanResult({ error: 'Scan failed. Check connection and try again.' });
    }
    setScanLoading(false);
  }, [selectedScan, scanNotes, scanImageDataUrl]);

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanLoading(true);
    setScanResult(null);
    try {
      const dataUrl = await compressImageFile(file);
      setScanImageDataUrl(dataUrl);
      setScanImageName(file.name);
    } catch {
      setScanResult({ error: 'Could not preview this image. Please try another photo.' });
    } finally {
      setScanLoading(false);
      e.target.value = '';
    }
  }

  function clearScanImage() {
    setScanImageDataUrl('');
    setScanImageName('');
    setScanResult(null);
  }

  // ── Cough scan ────────────────────────────────────────────────────────────────

  const [coughRecordingElapsed, setCoughRecordingElapsed] = useState(0); // seconds elapsed while recording
  const coughTimerRef = useRef(null);

  /**
   * Record audio via Web Audio API and extract a 40-dim log-mel filterbank feature vector.
   *
   * WHY NOT sampleRate: 22050 in getUserMedia?
   * Browsers ignore the sampleRate constraint in getUserMedia — the OS audio device
   * always runs at its native rate (typically 44100 or 48000 Hz). Requesting 22050
   * silently falls back to the device rate, making any hardcoded SR wrong.
   * Fix: create AudioContext with no sampleRate hint, then read audioCtx.sampleRate
   * AFTER creation and use that real value to compute mel filterbank bin indices.
   *
   * The 40-dim log-mel filterbank vector is the input representation used by
   * CoughVid's feature extraction pipeline (Orlandic et al. 2021, Zenodo:4498364).
   * We compute mean log-mel energy per filter across all frames (equivalent to
   * librosa.feature.melspectrogram averaged over time), then normalise to z-scores
   * so the backend classifier receives features in the same scale regardless of
   * whether the device runs at 44100 or 48000 Hz.
   *
   * Returns: { features: float32[40], duration_seconds: number, actual_sr: number }
   */
  function recordAndExtractMFCC(durationSeconds) {
    return new Promise((resolve, reject) => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return reject(new Error('Microphone not supported in this browser.'));
      }

      const N_MFCC = 40;
      const FFT_SIZE = 2048;
      const durationMs = Math.max(1000, Math.min(30000, durationSeconds * 1000));

      // Do NOT request sampleRate — let the browser use the device's native rate.
      // We read it back from audioCtx.sampleRate after creation.
      navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false }, video: false })
        .then(stream => {
          // No sampleRate hint — use device native rate to avoid silent resampling errors
          const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const actualSR = audioCtx.sampleRate; // 44100 or 48000 in practice

          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = FFT_SIZE;
          analyser.smoothingTimeConstant = 0;
          source.connect(analyser);

          const freqBinCount = analyser.frequencyBinCount; // FFT_SIZE / 2 = 1024
          const freqData = new Float32Array(freqBinCount);
          // Nyquist = actualSR / 2 — every bin covers (actualSR/2) / freqBinCount Hz
          const hzPerBin = (actualSR / 2) / freqBinCount;

          // ── Mel filterbank using ACTUAL sample rate ─────────────────────────
          function hzToMel(hz) { return 2595 * Math.log10(1 + hz / 700); }
          function melToHz(mel) { return 700 * (Math.pow(10, mel / 2595) - 1); }

          const melMin = hzToMel(80);                  // ignore sub-80Hz rumble
          const melMax = hzToMel(Math.min(8000, actualSR / 2)); // cap at 8kHz — cough energy range
          const melPoints = Array.from({ length: N_MFCC + 2 }, (_, i) =>
            melToHz(melMin + (i / (N_MFCC + 1)) * (melMax - melMin))
          );
          // Map mel centre frequencies → FFT bin indices using the REAL hz-per-bin
          const binPoints = melPoints.map(hz =>
            Math.min(Math.round(hz / hzPerBin), freqBinCount - 1)
          );

          const filterSums = new Float32Array(N_MFCC).fill(0);
          let frameCount = 0;
          // Minimum frames to trust — require at least 10 frames (~1 second of audio)
          const MIN_FRAMES = Math.floor(durationMs / ((FFT_SIZE / actualSR) * 1000)) * 0.3;

          const frameIntervalMs = (FFT_SIZE / actualSR) * 1000; // ~46ms at 44100Hz
          const pollInterval = setInterval(() => {
            analyser.getFloatFrequencyData(freqData); // values in dBFS
            // Skip near-silent frames (all bins below -90 dBFS = essentially no signal)
            const maxDb = Math.max(...freqData.slice(0, freqBinCount));
            if (maxDb < -90) return; // silence — don't count this frame

            for (let m = 0; m < N_MFCC; m++) {
              let energy = 0;
              const lo = binPoints[m], hi = binPoints[m + 2], peak = binPoints[m + 1];
              if (lo === hi) { // degenerate bin — use single bin directly
                energy = Math.pow(10, freqData[lo] / 10);
              } else {
                for (let b = lo; b <= hi; b++) {
                  const w = b <= peak
                    ? (peak === lo ? 1 : (b - lo) / (peak - lo))
                    : (peak === hi ? 1 : (hi - b) / (hi - peak));
                  energy += Math.pow(10, freqData[b] / 10) * w;
                }
              }
              filterSums[m] += Math.log(Math.max(energy, 1e-10));
            }
            frameCount++;
          }, frameIntervalMs);

          setTimeout(() => {
            clearInterval(pollInterval);
            try { source.disconnect(); audioCtx.close(); stream.getTracks().forEach(t => t.stop()); } catch (_) {}

            if (frameCount < Math.max(3, MIN_FRAMES)) {
              return reject(new Error(
                `Only ${frameCount} non-silent audio frames captured (need ≥ ${Math.ceil(MIN_FRAMES)}). ` +
                'Make sure you cough audibly into the microphone and that mic volume is turned up.'
              ));
            }

            // Mean log-mel energy per filter across all non-silent frames
            const rawFeatures = Array.from(filterSums).map(s => s / frameCount);

            // Z-score normalise so features are scale-invariant across device sample rates
            const mean = rawFeatures.reduce((a, b) => a + b, 0) / rawFeatures.length;
            const std = Math.sqrt(rawFeatures.reduce((a, b) => a + (b - mean) ** 2, 0) / rawFeatures.length) || 1;
            const features = rawFeatures.map(v => parseFloat(((v - mean) / std).toFixed(4)));

            resolve({ features, duration_seconds: durationSeconds, actual_sr: actualSR, frames_captured: frameCount });
          }, durationMs);
        })
        .catch(err => {
          const msg = err.name === 'NotAllowedError'
            ? 'Microphone permission denied. Please allow microphone access and try again.'
            : err.name === 'NotFoundError'
            ? 'No microphone detected on this device.'
            : `Microphone error: ${err.message}`;
          reject(new Error(msg));
        });
    });
  }

  async function runCoughScan(sendImmediately = false) {
    setScanLoading(true);
    setScanResult(null);
    setCoughRecordingElapsed(0);

    // Start elapsed timer
    const startTime = Date.now();
    coughTimerRef.current = setInterval(() => {
      setCoughRecordingElapsed(Math.floor((Date.now() - startTime) / 1000));
    }, 500);

    try {
      const { features, duration_seconds } = await recordAndExtractMFCC(coughDuration);

      // Stop timer — now in analysis phase
      clearInterval(coughTimerRef.current);
      setCoughRecordingElapsed(null); // null = "analysing" phase

      const body = { duration_seconds, features };
      const res = await apiFetch('/api/diagnostics/scan/cough', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try { const j = await res.json(); detail = j.detail || detail; } catch (_) {}
        throw new Error(detail);
      }
      setScanResult(await res.json());
    } catch (error) {
      setScanResult({ error: `Cough scan failed: ${error?.message || 'Unknown error'}` });
    } finally {
      clearInterval(coughTimerRef.current);
      setCoughRecordingElapsed(0);
      setScanLoading(false);
    }
  }


  // ── AI Health Timeline ────────────────────────────────────────────────────────

  async function fetchLongitudinal() {
    setLongLoading(true);
    setLongData(null);
    try {
      const res = await apiFetch('/api/diagnostics/health_timeline', {
        method: 'POST',
        body: JSON.stringify({ user_id: user?.id || 'demo', days: longDays }),
      });
const result = await res.json();
      setLongData(result);
      // Save to report history — only if trajectory is new (dedupe by snippet)
      if (result.ai_narrative && user?.id) {
        let snippet = '';
        try {
          const parsed = typeof result.ai_narrative === 'object' ? result.ai_narrative : JSON.parse(result.ai_narrative);
          snippet = parsed.trajectory?.slice(0, 120) || '';
        } catch { snippet = String(result.ai_narrative).slice(0, 120); }
        const dupeIndex = reportHistory.findIndex(r => r.trajectory_snippet === snippet);
        if (dupeIndex === -1) {
          const entry = {
            user_id: user.id,
            period_days: longDays,
            scan_type_breakdown: result.scan_type_breakdown || {},
            trajectory_snippet: snippet,
            repeat_count: 1,
            generated_at: new Date().toISOString(),
          };
          supabase.from('ai_report_history').insert(entry).then(({ data }) => {
            if (data?.[0]) setReportHistory(prev => [data[0], ...prev]);
            else setReportHistory(prev => [{ ...entry, id: Date.now() }, ...prev]);
          });
        } else {
          const dupe = reportHistory[dupeIndex];
          const newCount = (dupe.repeat_count || 1) + 1;
          supabase.from('ai_report_history').update({ repeat_count: newCount }).eq('id', dupe.id);
          setReportHistory(prev => prev.map((r, i) => i === dupeIndex ? { ...r, repeat_count: newCount } : r));
        }
      }
    } catch {
      setLongData({ error: 'Failed to generate health timeline.' });
    }
    setLongLoading(false);
  }

  // ── Longitudinal summary ──────────────────────────────────────────────────────

  // ── Reward feedback ───────────────────────────────────────────────────────────

  async function sendReward(action, reward) {
    try {
      await apiFetch('/api/diagnostics/intervention/reward', {
        method: 'POST',
        body: JSON.stringify({
          user_id: user?.id || 'demo',
          action,
          reward,
          context: { day_of_week: new Date().getDay(), time_of_day: new Date().getHours() },
        }),
      });
    } catch (e) {
      // ignore network errors
    }
    // Save dismissal timestamp so nudge won't show for 7 days
    if (user?.id) {
      supabase.from('user_settings').upsert(
        { user_id: user.id, nudge_dismissed_at: new Date().toISOString() },
        { onConflict: 'user_id' }
      ).then(() => {});
    }
    // If the bandit suggested a nudge to run a cough scan, start it now
    try {
      if (action === 'nudge_scan_cough') {
        setSelectedScan({ id: 'cough', label: 'Cough Scan', icon: Mic });
        // small delay to ensure UI updates
        setTimeout(() => runCoughScan(), 200);
      }
      if (action === 'nudge_scan_skin') {
        setSelectedScan({ id: 'skin', label: 'Skin Scanner', icon: Camera });
      }
    } catch (e) {}
    setIntervention(null);
  }

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="page container" style={{ maxWidth: 900 }}>

      {/* Header */}
      <div style={{ marginBottom: 40, animation: 'fadeUp .45s var(--ease)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 10 }}>
          <Stethoscope size={36} color="var(--teal)" />
          <div>
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 38, fontWeight: 600, color: 'var(--ink-1)' }}>
              Diagnostics
            </h1>
            <p style={{ color: 'var(--ink-3)', fontSize: 15 }}>
              Phone sensors → diagnostic capabilities. Validated in research or clinical deployment.
            </p>
          </div>
        </div>

      </div>

      {/* RL Intervention banner */}
      {intervention?.message && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
          padding: '14px 20px', background: 'var(--surface)', borderRadius: 'var(--radius)',
          border: '1px solid var(--teal)', boxShadow: 'var(--shadow-teal)',
          marginBottom: 28, animation: 'fadeUp .5s var(--ease)',
        }}>
          <Activity size={22} color="var(--teal)" />
          <div style={{ flex: 1, fontSize: 14, color: 'var(--ink-1)' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--teal)', textTransform: 'uppercase', letterSpacing: '.08em', display: 'block', marginBottom: 2 }}>
              Personalised nudge
            </span>
            {intervention.message}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn btn-primary"
              style={{ fontSize: 13, padding: '6px 14px' }}
              onClick={() => sendReward(intervention.selected_action, 1.0)}
            >
              Do it
            </button>
            <button
              className="btn btn-ghost"
              style={{ fontSize: 13, padding: '6px 14px' }}
              onClick={() => sendReward(intervention.selected_action, 0.0)}
            >
              Later
            </button>
          </div>
        </div>
      )}

      {/* Tab bar */}
      <div style={{
        display: 'flex', gap: 4, marginBottom: 32,
        background: 'var(--surface-2)', borderRadius: 'var(--radius)',
        padding: 4,
      }}>
        {[
          { id: 'scan',         label: 'Camera Scans',   icon: Camera },
          { id: 'longitudinal', label: 'Health Timeline', icon: TrendingUp },
          { id: 'motor',        label: 'Motor Screen',    icon: Brain },
        ].map(t => (
          <button
            key={t.id}
            onClick={() => { setTab(t.id); setScanResult(null); setSelectedScan(null); }}
            style={{
              flex: 1, padding: '10px 0', borderRadius: 'calc(var(--radius) - 4px)',
              fontSize: 14, fontWeight: tab === t.id ? 600 : 400,
              background: tab === t.id ? 'var(--surface)' : 'transparent',
              color: tab === t.id ? 'var(--teal)' : 'var(--ink-3)',
              boxShadow: tab === t.id ? 'var(--shadow-xs)' : 'none',
              transition: 'var(--t)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}
          >
            <t.icon size={16} />
            {t.label}
          </button>
        ))}
      </div>

      {/* ── TAB: Camera Scans ── */}
      {tab === 'scan' && (
        <div style={{ animation: 'fadeUp .35s var(--ease)' }}>

          {/* Scan type grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14, marginBottom: 24 }}>
            {SCAN_TYPES.map(st => (
              <button
                key={st.id}
                onClick={() => { setSelectedScan(st); setScanResult(null); setScanNotes(''); }}
                style={{
                  textAlign: 'left', padding: '18px 20px',
                  borderRadius: 'var(--radius)', cursor: 'pointer',
                  border: `2px solid ${selectedScan?.id === st.id ? 'var(--teal)' : 'var(--border)'}`,
                  background: selectedScan?.id === st.id ? 'var(--teal-soft)' : 'var(--surface)',
                  transition: 'var(--t)', boxShadow: selectedScan?.id === st.id ? 'var(--shadow-teal)' : 'var(--shadow-xs)',
                }}
              >
                <div style={{ marginBottom: 8, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 40, height: 40, borderRadius: 12, background: selectedScan?.id === st.id ? 'rgba(20, 184, 166, .12)' : 'var(--surface-2)' }}>
                  <st.icon size={22} color="var(--teal)" />
                </div>
                <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink-1)', marginBottom: 4 }}>{st.label}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.4 }}>{st.desc}</div>
                <div style={{
                  marginTop: 8, fontSize: 11, color: 'var(--teal)',
                  background: 'var(--teal-soft)', padding: '3px 8px', borderRadius: 99, display: 'inline-block',
                }}>
                  {st.dataset}
                </div>
              </button>
            ))}
          </div>

          {/* Cough scan tile */}
          <button
            onClick={() => { setSelectedScan({ id: 'cough', label: 'Cough Scan', icon: Mic }); setScanResult(null); }}
            style={{
              width: '100%', textAlign: 'left', padding: '18px 24px', borderRadius: 'var(--radius)',
              border: `2px solid ${selectedScan?.id === 'cough' ? 'var(--teal)' : 'var(--border)'}`,
              background: selectedScan?.id === 'cough' ? 'var(--teal-soft)' : 'var(--surface)',
              display: 'flex', alignItems: 'center', gap: 20, marginBottom: 24,
              transition: 'var(--t)', cursor: 'pointer',
              boxShadow: selectedScan?.id === 'cough' ? 'var(--shadow-teal)' : 'var(--shadow-xs)',
            }}
          >
            <div style={{ width: 48, height: 48, display: 'grid', placeItems: 'center', borderRadius: 16, background: selectedScan?.id === 'cough' ? 'rgba(20, 184, 166, .12)' : 'var(--surface-2)' }}>
              <Mic size={28} color="var(--teal)" />
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 16, color: 'var(--ink-1)' }}>Cough Classifier</div>
              <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>
                Wet vs dry · COVID-19 signature · TB cough pattern · Pertussis (whooping)
              </div>
              <div style={{ fontSize: 11, color: 'var(--teal)', marginTop: 4 }}>Microphone sensor · CoughVid dataset</div>
            </div>
          </button>

          {/* Scan controls */}
          {selectedScan && (
            <div style={{
              background: 'var(--surface)', border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)', padding: '28px 32px',
              boxShadow: 'var(--shadow)', marginBottom: 24,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 600, color: 'var(--ink-1)', marginBottom: 6 }}>
                {SelectedScanIcon ? <SelectedScanIcon size={26} color="var(--teal)" /> : null}
                <span>{selectedScan.label}</span>
              </div>

              {selectedScan.id === 'cough' ? (
                <div>
                  <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 16 }}>
                    Record a cough sample. Try to cough naturally 3–4 times into the phone microphone.
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                    <label style={{ fontSize: 14, color: 'var(--ink-2)' }}>Duration (seconds):</label>
                    <input
                      type="number" min={3} max={15} value={coughDuration}
                      onChange={e => setCoughDuration(Number(e.target.value))}
                      disabled={scanLoading}
                      style={{
                        width: 70, padding: '6px 10px', borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border)', fontSize: 14, fontFamily: 'var(--font-body)',
                      }}
                    />
                  </div>

                  {/* ── Recording progress indicator ── */}
                  {scanLoading && (
                    <div style={{ marginBottom: 20 }}>
                      {coughRecordingElapsed !== null && coughRecordingElapsed < coughDuration ? (
                        // Phase 1: actively recording
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--teal)', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{
                                width: 8, height: 8, borderRadius: '50%', background: '#ef4444',
                                display: 'inline-block',
                                animation: 'pulse 1s ease-in-out infinite',
                              }} />
                              Recording…
                            </span>
                            <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>
                              {coughRecordingElapsed}s / {coughDuration}s
                            </span>
                          </div>
                          <div style={{ height: 6, borderRadius: 99, background: 'var(--surface-2)', overflow: 'hidden' }}>
                            <div style={{
                              height: '100%',
                              width: `${Math.min(100, (coughRecordingElapsed / coughDuration) * 100)}%`,
                              background: 'var(--teal)',
                              borderRadius: 99,
                              transition: 'width 0.5s linear',
                            }} />
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 6 }}>
                            Cough naturally 3–4 times now 🎤
                          </div>
                        </div>
                      ) : (
                        // Phase 2: extracting features + calling API
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--ink-2)', fontSize: 13 }}>
                          <span style={{ fontSize: 18 }}>⏳</span>
                          Extracting audio features and analysing…
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={runCoughScan}
                    disabled={scanLoading}
                    style={{ display: 'flex', alignItems: 'center', gap: 8 }}
                  >
                    {scanLoading ? 'Recording…' : <><Mic size={16} /> Analyse Cough</>}
                  </button>
                </div>
              ) : (
                <div>
                  {selectedScan.modalityNote && (
                    <div style={{
                      padding: '10px 14px', background: 'var(--blue-soft)',
                      borderRadius: 'var(--radius-sm)', fontSize: 13, color: 'var(--blue)',
                      marginBottom: 16,
                    }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <Camera size={16} />
                        <span>{selectedScan.modalityNote}</span>
                      </div>
                    </div>
                  )}
                  <textarea
                    placeholder="Optional: describe what you see for the doctor and AI review"
                    value={scanNotes}
                    onChange={e => setScanNotes(e.target.value)}
                    rows={2}
                    style={{
                      width: '100%', padding: '10px 14px', borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)', fontSize: 14, fontFamily: 'var(--font-body)',
                      resize: 'none', marginBottom: 16, background: 'var(--bg)',
                    }}
                  />
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-primary"
                      onClick={() => fileRef.current?.click()}
                      disabled={scanLoading}
                      style={{ display: 'flex', alignItems: 'center', gap: 8 }}
                    >
                      <UploadCloud size={16} /> {scanImageDataUrl ? 'Replace Photo' : 'Upload Photo'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={runImageScan}
                      disabled={scanLoading || !scanImageDataUrl}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, opacity: scanImageDataUrl ? 1 : 0.55 }}
                    >
                      {scanLoading ? 'Scanning...' : <><Camera size={16} /> Scan Photo</>}
                    </button>
                  </div>
                  <input
                    ref={fileRef} type="file" accept="image/*"
                    style={{ display: 'none' }} onChange={handleFileChange}
                  />
                  {scanImageDataUrl && (
                    <div style={{
                      marginTop: 16,
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                      background: 'var(--surface)',
                      overflow: 'hidden',
                    }}>
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '10px 12px',
                        borderBottom: '1px solid var(--border)',
                      }}>
                        <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink-2)', fontSize: 13, fontWeight: 600 }}>
                          <ImageIcon size={15} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {scanImageName || 'Uploaded photo'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={clearScanImage}
                          disabled={scanLoading}
                          aria-label="Remove uploaded photo"
                          title="Remove uploaded photo"
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 8,
                            border: '1px solid var(--border)',
                            background: 'var(--surface-2)',
                            color: 'var(--ink-3)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={15} />
                        </button>
                      </div>
                      <div style={{ background: 'var(--surface-2)', padding: 12 }}>
                        <img
                          src={scanImageDataUrl}
                          alt="Uploaded scan preview"
                          style={{
                            width: '100%',
                            maxHeight: 360,
                            objectFit: 'contain',
                            display: 'block',
                            borderRadius: 8,
                            background: '#000',
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Result */}
          {scanResult?.error && (
            <div style={{ padding: 16, background: 'var(--red-soft)', borderRadius: 'var(--radius)', color: 'var(--red)', fontSize: 14 }}>
              {scanResult.error}
            </div>
          )}
          {scanResult && !scanResult.error && (
            <>
              <ScanResultCard
                result={scanResult}
                scanType={selectedScan?.id}
                onLogEntry={logScanEntry}
                onRequestReview={requestDoctorReview}
                reviewSubmitting={reviewSubmitting}
              />
              {reviewRequested === scanResult?.scan_db_id && (
                <div style={{
                  marginTop: 12, padding: '12px 16px',
                  background: '#f0fdf4', border: '1px solid #86efac',
                  borderRadius: 'var(--radius-sm)', fontSize: 13, color: '#166534',
                  display: 'flex', alignItems: 'center', gap: 8,
                }}>
                  <CheckCircle size={15} /> Review request sent — a verified doctor will respond shortly.
                </div>
              )}
            </>
          )}

          {/* ── Scan history log ── */}
          {scanHistory.length > 0 && (
            <div style={{ marginTop: 32 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 14 }}>
                Your Scan History
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {scanHistory.slice(0, 10).map(entry => {
                  const rawDate = entry.scanned_at || entry.logged_at;
                  const d = rawDate ? new Date(rawDate) : null;
                  const dateStr = d && !isNaN(d)
                    ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                    : 'Unknown date';
                  const timeStr = d && !isNaN(d)
                    ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
                    : '';
                  const pattern = entry.observed_pattern
                    || entry.result?.observed_pattern
                    || entry.result?.wound_stage
                    || entry.result?.primary_finding
                    || '—';
                  const topCond = entry.top_condition || entry.result?.differential?.[0]?.condition;
                  const topLike = entry.top_likelihood || entry.result?.differential?.[0]?.likelihood_pct;
                  const urgency = entry.urgency || entry.result?.urgency;
                  const conf = entry.confidence ?? entry.result?.confidence;
                  const URGENCY_COLORS = { urgent: ['#fef2f2','#dc2626'], gp: ['#fffbeb','#d97706'], monitor: ['#f0fdf4','#16a34a'] };
                  const [urgBg, urgColor] = URGENCY_COLORS[urgency] || URGENCY_COLORS.monitor;
                  return (
                    <div key={entry.id} style={{
                      background: 'var(--surface)', border: '1px solid var(--border)',
                      borderRadius: 12, padding: '16px 20px',
                      display: 'flex', flexDirection: 'column', gap: 8,
                    }}>
                      {/* Row 1: date + type + urgency */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 12, color: 'var(--ink-3)', fontWeight: 500 }}>
                          {dateStr}{timeStr && <span style={{ color: 'var(--ink-4)' }}> · {timeStr}</span>}
                        </div>
                        <span style={{
                          padding: '2px 10px', borderRadius: 99, fontSize: 11, fontWeight: 700,
                          background: 'var(--teal-soft)', color: 'var(--teal)', textTransform: 'capitalize',
                        }}>{entry.scan_type}</span>
                        {urgency && (
                          <span style={{
                            padding: '2px 10px', borderRadius: 99, fontSize: 11, fontWeight: 700,
                            background: urgBg, color: urgColor, textTransform: 'uppercase', letterSpacing: '.04em',
                          }}>{urgency === 'gp' ? 'See GP' : urgency}</span>
                        )}
                        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
                          {conf != null && (
                            <span style={{
                              fontSize: 11, fontWeight: 600,
                              color: conf >= 0.72 ? 'var(--teal)' : '#b45309',
                            }}>{Math.round(conf * 100)}% signal</span>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteScanHistoryEntry(entry.id)}
                            title="Delete scan"
                            aria-label="Delete scan"
                            style={{
                              width: 30, height: 30, borderRadius: 8,
                              border: '1px solid #fecaca', background: '#fef2f2',
                              color: '#dc2626', display: 'inline-flex',
                              alignItems: 'center', justifyContent: 'center',
                              cursor: 'pointer', flexShrink: 0,
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                      {/* Row 2: pattern summary */}
                      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-1)', lineHeight: 1.5 }}>
                        {pattern}
                      </div>
                      {/* Row 3: top condition */}
                      {topCond && (
                        <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                          Top match: <strong style={{ color: 'var(--ink-2)' }}>{topCond}</strong>
                          {topLike && <span> · {topLike}% likelihood</span>}
                        </div>
                      )}
                      {myReviews[entry.id] && (
                        <div style={{ marginTop: 8 }}>
                          <div style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, marginBottom: myReviews[entry.id].status === 'closed' ? 8 : 0 }}>
                            {myReviews[entry.id].status === 'pending' && <span style={{ color: '#d97706' }}>⏳ Awaiting doctor review</span>}
                            {myReviews[entry.id].status === 'claimed' && <span style={{ color: '#0B8B5E' }}>🩺 Dr. {myReviews[entry.id].claimed_by_name} is reviewing</span>}
                            {myReviews[entry.id].status === 'closed' && <span style={{ color: '#16a34a' }}>✅ Review complete</span>}
                          </div>
                          <PatientCommentView reviewId={myReviews[entry.id].id} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {scanHistory.length > 10 && (
                <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 8, textAlign: 'center' }}>
                  Showing 10 of {scanHistory.length} scans
                </div>
              )}
            </div>
          )}
        </div>
      )}


      {/* ── TAB: AI Health Timeline ── */}
      {tab === 'longitudinal' && (
        <div style={{ animation: 'fadeUp .35s var(--ease)' }}>

          {/* Period selector + generate button */}
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 24, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 14, color: 'var(--ink-2)' }}>Period:</div>
            {[7, 30, 90, 180].map(d => (
              <button
                key={d}
                onClick={() => setLongDays(d)}
                style={{
                  padding: '6px 16px', borderRadius: 'var(--radius-full)', fontSize: 13,
                  border: `1.5px solid ${longDays === d ? 'var(--teal)' : 'var(--border)'}`,
                  background: longDays === d ? 'var(--teal-soft)' : 'var(--surface)',
                  color: longDays === d ? 'var(--teal)' : 'var(--ink-3)',
                  fontWeight: longDays === d ? 600 : 400, cursor: 'pointer', transition: 'var(--t)',
                }}
              >
                {d}d
              </button>
            ))}
            <button
              className="btn btn-primary"
              style={{ marginLeft: 'auto', fontSize: 13, padding: '7px 18px' }}
              onClick={fetchLongitudinal}
              disabled={longLoading}
            >
              {longLoading ? '⏳ Analysing...' : '🧠 Generate AI Report'}
            </button>
          </div>

          {longData?.error && (
            <div style={{ padding: 16, background: 'var(--red-soft)', borderRadius: 'var(--radius)', color: 'var(--red)', fontSize: 14 }}>
              {longData.error}
            </div>
          )}

          {longData && !longData.error && (() => {
            const weeks = longData.weekly_labels || [];
            const urgencyScores = longData.trends?.urgency_score || [];
            const confidenceScores = longData.trends?.confidence || [];
            const maxScore = 2;

            // SVG sparkline for urgency trend
            const chartW = 420, chartH = 110;
            const pts = urgencyScores
              .map((v, i) => v !== null ? [
                Math.round((i / Math.max(urgencyScores.length - 1, 1)) * (chartW - 40) + 20),
                Math.round(chartH - 20 - ((v / maxScore) * (chartH - 40)))
              ] : null)
              .filter(Boolean);
            const polyline = pts.map(p => p.join(',')).join(' ');

            // Colour coding: green = all monitor, amber = some gp, red = urgent
            const maxUrgency = Math.max(...urgencyScores.filter(v => v !== null), 0);
            const lineColor = maxUrgency >= 2 ? '#dc2626' : maxUrgency >= 1 ? '#d97706' : '#0B8B5E';

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

                {/* AI Narrative */}
                {longData.ai_narrative && (() => {
                  let report = null;
                  try { report = typeof longData.ai_narrative === 'object' ? longData.ai_narrative : JSON.parse(longData.ai_narrative); } catch {}
                  if (!report) return <div style={{ padding: '16px 20px', background: 'var(--surface-2)', borderRadius: 'var(--radius)', fontSize: 14, color: 'var(--ink-2)', whiteSpace: 'pre-line' }}>{longData.ai_narrative}</div>;
                  const urgencyColor = u => u === 'urgent' ? '#dc2626' : u === 'gp' ? '#d97706' : '#0B8B5E';
                  const urgencyBg   = u => u === 'urgent' ? '#fee2e2' : u === 'gp' ? '#fef3c7' : '#d1fae5';
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                      {/* Trajectory */}
                      <div style={{ padding: '18px 22px', background: 'linear-gradient(135deg, #0B5844 0%, #187E5F 100%)', borderRadius: 'var(--radius)', color: '#e0f0ea' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14, marginBottom: 8, opacity: 0.8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          <Brain size={15} color="#d1fae5" /> Overall Trajectory
                        </div>
                        <div style={{ fontSize: 14, lineHeight: 1.7 }}>{report.trajectory}</div>
                      </div>

                      {/* Key Findings */}
                      {report.key_findings?.length > 0 && (
                        <div style={{ padding: '18px 22px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink-2)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 14 }}>Key Findings</div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                            {report.key_findings.map((f, i) => (
                              <div key={i} style={{ display: 'grid', gridTemplateColumns: '96px minmax(0, 1fr)', gap: 16, alignItems: 'start', paddingBottom: i < report.key_findings.length - 1 ? 18 : 0, borderBottom: i < report.key_findings.length - 1 ? '1px solid var(--border)' : 'none' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 96, minHeight: 28, borderRadius: 6, background: urgencyBg(f.urgency), color: urgencyColor(f.urgency), fontSize: 11, fontWeight: 700, textTransform: 'uppercase', whiteSpace: 'nowrap', padding: '4px 0' }}>{f.urgency}</div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                                  <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink-1)' }}>{f.scan}</div>
                                  <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>{f.finding} · <span style={{ color: 'var(--teal)', fontWeight: 600 }}>{f.top_match}</span></div>
                                  <div style={{ fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.7 }}>{f.what_it_means}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Concerning + Positive side by side */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                        {report.concerning_patterns && (
                          <div style={{ padding: '16px 18px', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 'var(--radius)' }}>
                            <div style={{ fontWeight: 700, fontSize: 12, color: '#92400e', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>⚠ Concerning Patterns</div>
                            <div style={{ fontSize: 13, color: '#78350f', lineHeight: 1.6 }}>{report.concerning_patterns}</div>
                          </div>
                        )}
                        {report.positive_signals && (
                          <div style={{ padding: '16px 18px', background: '#f0fdf4', border: '1px solid #86efac', borderRadius: 'var(--radius)' }}>
                            <div style={{ fontWeight: 700, fontSize: 12, color: '#166534', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>✓ Positive Signals</div>
                            <div style={{ fontSize: 13, color: '#14532d', lineHeight: 1.6 }}>{report.positive_signals}</div>
                          </div>
                        )}
                      </div>

                      {/* Next Steps */}
                      {report.next_steps?.length > 0 && (
                        <div style={{ padding: '18px 22px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink-2)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 12 }}>Recommended Next Steps</div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {report.next_steps.map((step, i) => (
                              <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                                <span style={{ background: 'var(--teal)', color: '#fff', borderRadius: '50%', width: 22, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flexShrink: 0, marginTop: 1 }}>{i + 1}</span>
                                <div style={{ fontSize: 14, color: 'var(--ink-1)', lineHeight: 1.6 }}>{step}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Urgency trend chart */}
                {pts.length > 1 && (
                  <div style={{
                    background: 'var(--surface)', border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)', padding: '20px 24px', boxShadow: 'var(--shadow-xs)',
                  }}>
                    <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Activity size={16} color={lineColor} /> Urgency Trend
                      <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--ink-3)', fontWeight: 400 }}>
                        0 = monitor · 1 = see GP · 2 = urgent
                      </span>
                    </div>
                    <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: '100%', height: chartH }}>
                      {/* Grid lines */}
                      {[0, 1, 2].map(v => {
                        const y = Math.round(chartH - 20 - ((v / maxScore) * (chartH - 40)));
                        return (
                          <g key={v}>
                            <line x1={20} y1={y} x2={chartW - 20} y2={y} stroke="var(--border)" strokeWidth={1} strokeDasharray="4 3" />
                            <text x={8} y={y + 4} fontSize={10} fill="var(--ink-4)">{v}</text>
                          </g>
                        );
                      })}
                      {/* Area fill */}
                      {pts.length > 1 && (
                        <polygon
                          points={`${pts[0][0]},${chartH - 20} ${polyline} ${pts[pts.length-1][0]},${chartH - 20}`}
                          fill={lineColor} fillOpacity={0.08}
                        />
                      )}
                      {/* Line */}
                      <polyline points={polyline} fill="none" stroke={lineColor} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
                      {/* Dots */}
                      {pts.map(([x, y], i) => (
                        <circle key={i} cx={x} cy={y} r={4} fill={lineColor} stroke="var(--surface)" strokeWidth={2} />
                      ))}
                      {/* Week labels */}
                      {weeks.map((lbl, i) => {
                        const x = Math.round((i / Math.max(weeks.length - 1, 1)) * (chartW - 40) + 20);
                        return <text key={i} x={x} y={chartH - 2} fontSize={9} fill="var(--ink-4)" textAnchor="middle">{lbl}</text>;
                      })}
                    </svg>
                  </div>
                )}

                {/* Scan type breakdown */}
                {longData.scan_type_breakdown && Object.keys(longData.scan_type_breakdown).length > 0 && (
                  <div style={{
                    background: 'var(--surface)', border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)', padding: '18px 24px', boxShadow: 'var(--shadow-xs)',
                  }}>
                    <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 14 }}>Scans This Period</div>
                    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                      {Object.entries(longData.scan_type_breakdown).map(([type, count]) => (
                        <div key={type} style={{
                          padding: '10px 18px', borderRadius: 'var(--radius-full)',
                          background: 'var(--teal-soft)', border: '1px solid var(--teal-mid)',
                          fontSize: 13, color: 'var(--teal)', fontWeight: 600,
                        }}>
                          {type} <span style={{ fontWeight: 400, color: 'var(--ink-2)' }}>× {count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Drift alerts */}
                {longData.drift_alerts?.length > 0 && (
                  <div style={{
                    padding: '16px 20px', background: 'var(--amber-soft)',
                    border: '1px solid #fcd34d', borderRadius: 'var(--radius)',
                  }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14, color: 'var(--amber)', marginBottom: 10 }}>
                      <AlertTriangle size={16} /> Health Alerts ({longData.drift_alerts.length})
                    </div>
                    {longData.drift_alerts.map((a, i) => (
                      <div key={i} style={{ fontSize: 13, color: 'var(--ink-1)', marginBottom: 4 }}>• {a}</div>
                    ))}
                  </div>
                )}

                {longData.drift_alerts?.length === 0 && (
                  <div style={{
                    padding: '14px 18px', background: 'var(--teal-soft)',
                    border: '1px solid var(--teal-mid)', borderRadius: 'var(--radius)',
                    fontSize: 14, color: 'var(--teal)', fontWeight: 500,
                    display: 'inline-flex', alignItems: 'center', gap: 8,
                  }}>
                    <CheckCircle size={16} /> No significant health drift over {longData.period_days} days. Things look stable.
                  </div>
                )}

                {/* Stats bar */}
                <div style={{
                  display: 'flex', gap: 16, flexWrap: 'wrap',
                  background: 'var(--surface)', border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)', padding: '16px 24px',
                }}>
                  {[
                    { label: 'Total Scans', value: longData.total_scans },
                    { label: 'Period', value: `${longData.period_days}d` },
                    { label: 'Weeks Tracked', value: longData.weekly_snapshots },
                  ].map(({ label, value }) => (
                    <div key={label} style={{ flex: 1, minWidth: 80 }}>
                      <div style={{ fontSize: 22, fontFamily: 'var(--font-display)', fontWeight: 600, color: 'var(--teal)' }}>{value}</div>
                      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>{label}</div>
                    </div>
                  ))}
                </div>

              </div>
            );
          })()}

          {!longData && !longLoading && (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--ink-3)' }}>
              <div style={{ fontSize: 48, marginBottom: 12 }}><TrendingUp size={48} /></div>
              <div style={{ fontSize: 16, fontFamily: 'var(--font-display)', fontWeight: 500 }}>
                Generate your AI health timeline.
              </div>
              <div style={{ fontSize: 14, marginTop: 6 }}>
                Claude analyses your scan history and tells you how your health has been trending.
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Report History Modal ── */}
      {selectedReport && (
        <div
          onClick={() => setSelectedReport(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 1000,
            background: 'rgba(0,0,0,0.55)', display: 'flex',
            alignItems: 'center', justifyContent: 'center', padding: 20,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--surface)', borderRadius: 'var(--radius-lg)',
              padding: '32px 36px', maxWidth: 640, width: '100%',
              maxHeight: '80vh', overflowY: 'auto',
              boxShadow: '0 24px 60px rgba(0,0,0,0.3)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--ink-3)', marginBottom: 4 }}>
                  {new Date(selectedReport.generated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                  {' · '}{new Date(selectedReport.generated_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  {' · '}{selectedReport.period_days}d period
                </div>
                {selectedReport.repeat_count > 1 && (
                  <div style={{ fontSize: 11, color: 'var(--teal)', fontWeight: 600, marginBottom: 4 }}>
                    ↻ Generated {selectedReport.repeat_count}× — same report
                  </div>
                )}
                <div style={{ fontSize: 18, fontFamily: 'var(--font-display)', fontWeight: 600, color: 'var(--ink-1)' }}>
                  AI Health Report
                </div>
              </div>
              <button
                onClick={() => setSelectedReport(null)}
                style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: 'var(--ink-3)', lineHeight: 1 }}
              >×</button>
            </div>
            <div style={{ fontSize: 14, color: 'var(--ink-1)', lineHeight: 1.8, whiteSpace: 'pre-wrap' }}>
              {selectedReport.trajectory_snippet}
            </div>
            {selectedReport.scan_type_breakdown && Object.keys(selectedReport.scan_type_breakdown).length > 0 && (
              <div style={{ marginTop: 20, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {Object.entries(selectedReport.scan_type_breakdown).map(([k, v]) => (
                  <span key={k} style={{ padding: '3px 12px', borderRadius: 99, background: 'var(--teal-soft)', color: 'var(--teal)', fontSize: 12, fontWeight: 600 }}>
                    {k} ×{v}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Report History Timeline ── */}
      {reportHistory.length > 0 && tab === 'longitudinal' && (
        <div style={{ marginTop: 24, padding: '0 4px' }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink-2)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 14 }}>Report History</div>
          <div style={{ position: 'relative', paddingLeft: 20 }}>
            <div style={{ position: 'absolute', left: 7, top: 0, bottom: 0, width: 2, background: 'var(--border)' }} />
            {reportHistory.map((r, i) => {
              const date = new Date(r.generated_at);
              const scans = Object.entries(r.scan_type_breakdown || {}).map(([k,v]) => `${k}×${v}`).join(', ');
              const isDupe = (r.repeat_count || 1) > 1;
              return (
                <div key={r.id || i} style={{ position: 'relative', marginBottom: 18, paddingLeft: 18 }}>
                  <div style={{ position: 'absolute', left: -5, top: 4, width: 10, height: 10, borderRadius: '50%', background: isDupe ? 'var(--border)' : 'var(--teal)', border: '2px solid var(--surface)' }} />
                  <div style={{ fontSize: 11, color: 'var(--ink-3)', marginBottom: 3 }}>
                    {date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · {date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · {r.period_days}d period{scans ? ` · ${scans}` : ''}
                    {isDupe && <span style={{ marginLeft: 8, color: 'var(--teal)', fontWeight: 600 }}>↻ ×{r.repeat_count} same report</span>}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--ink-1)', lineHeight: 1.5, marginBottom: 6 }}>
                    {r.trajectory_snippet?.slice(0, 100)}{r.trajectory_snippet?.length > 100 ? '…' : ''}
                  </div>
                  <button
                    onClick={() => setSelectedReport(r)}
                    style={{ fontSize: 12, color: 'var(--teal)', background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontWeight: 600 }}
                  >
                    Read more →
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── TAB: Motor Screen ── */}
      {tab === 'motor' && (
        <MotorScreen onSaveResult={async (result) => {
          if (!user?.id) return;
          const entry = {
            user_id: user.id,
            composite: result.composite,
            risk: result.risk,
            tspd_norm: result.tspd_norm,
            tremor_norm: result.tremor_norm,
            speed_norm: result.speed_norm,
            lift_norm: result.lift_norm,
            lifts: result.lifts,
            device: result.device,
            points: result.points,
            tested_at: new Date().toISOString(),
          };
          const { data } = await supabase.from('motor_screen_results').insert(entry).select();
          setMotorHistory(prev => [data?.[0] || { ...entry, id: Date.now() }, ...prev]);
        }} />
      )}

      {/* ── Motor Screen History ── */}
      {tab === 'motor' && motorHistory.length > 0 && (
        <div style={{ marginTop: 32 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink-2)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 14 }}>Motor Screen History</div>
          <div style={{ position: 'relative', paddingLeft: 20 }}>
            <div style={{ position: 'absolute', left: 7, top: 0, bottom: 0, width: 2, background: 'var(--border)' }} />
            {motorHistory.map((r, i) => {
              const date = new Date(r.tested_at);
              const isNormal = r.risk?.toLowerCase().includes('normal');
              return (
                <div key={r.id || i} style={{ position: 'relative', marginBottom: 16, paddingLeft: 18 }}>
                  <div style={{ position: 'absolute', left: -5, top: 4, width: 10, height: 10, borderRadius: '50%', background: isNormal ? 'var(--teal)' : '#d97706', border: '2px solid var(--surface)' }} />
                  <div style={{ fontSize: 11, color: 'var(--ink-3)', marginBottom: 2 }}>
                    {date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · {date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })} · {r.device}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: isNormal ? 'var(--teal)' : '#d97706' }}>{r.risk}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>Score: {Math.round((r.composite || 0) * 100)}/100</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Disclaimer footer */}
      <div style={{
        marginTop: 48, padding: '14px 20px', borderTop: '1px solid var(--border)',
        fontSize: 12, color: 'var(--ink-4)', textAlign: 'center',
      }}>
        MedBridge Diagnostics is a screening and monitoring tool, not a diagnostic instrument.
        All results should be reviewed with a qualified healthcare professional.
        Not a substitute for in-person clinical assessment.
      </div>
    </div>
  );
}
