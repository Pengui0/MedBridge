/**
 * DoctorDashboard.jsx — MedBridge
 * Only rendered for verified doctors (role === 'doctor' && verified === true).
 * Shows pending scan review queue, claim flow, and live comment thread per review.
 */

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { Activity, Check, CheckCircle, Circle, Image as ImageIcon, LockKeyhole, MessageCircle, Stethoscope, Trash2 } from 'lucide-react';

const URGENCY_COLOR = {
  urgent:  { bg: '#fee2e2', color: '#dc2626' },
  gp:      { bg: '#fef3c7', color: '#d97706' },
  monitor: { bg: '#dcfce7', color: '#16a34a' },
};

const GENERALIST_SPECIALTIES = new Set([
  'general medicine',
  'general physician',
  'family medicine',
  'internal medicine',
  'gp',
]);

function normalizeSpecialty(value = '') {
  const normalized = String(value).trim().toLowerCase();
  const aliases = {
    dermatologist: 'dermatology',
    ophthalmologist: 'ophthalmology',
    pulmonologist: 'pulmonology',
    respiratory: 'respiratory medicine',
    surgeon: 'general surgery',
    gp: 'general physician',
  };
  return aliases[normalized] || normalized;
}

function doctorCanReview(review, doctorSpecialty = '') {
  const specialty = normalizeSpecialty(doctorSpecialty);
  if (!specialty) return false;

  const allowed = Array.isArray(review.allowed_specialties)
    ? review.allowed_specialties
    : [];
  if (allowed.length > 0) {
    return allowed.some(s => normalizeSpecialty(s) === specialty);
  }

  const routed = normalizeSpecialty(review.review_specialty || review.review_category);
  if (!routed) return GENERALIST_SPECIALTIES.has(specialty);
  return routed === specialty;
}

function CommentThread({ reviewId, currentUser }) {
  const [comments, setComments] = useState([]);
  const [body, setBody]         = useState('');
  const [posting, setPosting]   = useState(false);
  const bottomRef               = useRef(null);

  useEffect(() => {
    if (!reviewId) return;
    supabase
      .from('scan_review_comments')
      .select('*')
      .eq('review_id', reviewId)
      .order('created_at', { ascending: true })
      .then(({ data }) => { if (Array.isArray(data)) setComments(data); });

    const sub = supabase
      .channel(`review_comments:${reviewId}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public',
        table: 'scan_review_comments',
        filter: `review_id=eq.${reviewId}`,
      }, (payload) => {
        setComments(prev => [...prev, payload.new]);
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      })
      .subscribe();

    return () => supabase.removeChannel(sub);
  }, [reviewId]);

  async function post() {
    if (!body.trim()) return;
    setPosting(true);
    await supabase.from('scan_review_comments').insert({
      review_id:   reviewId,
      author_id:   currentUser.id,
      author_name: currentUser.name,
      author_role: currentUser.role,
      body:        body.trim(),
    });
    setBody('');
    setPosting(false);
  }

  return (
    <div style={{ marginTop: 16 }}>
      {comments.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12, maxHeight: 240, overflowY: 'auto' }}>
          {comments.map((c, i) => (
            <div key={c.id || i} style={{
              padding: '8px 12px', borderRadius: 8,
              background: c.author_role === 'doctor' ? 'rgba(11,139,94,0.07)' : 'var(--surface-2)',
              border: c.author_role === 'doctor' ? '1px solid rgba(11,139,94,0.2)' : '1px solid var(--border)',
            }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 3 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: c.author_role === 'doctor' ? '#0B8B5E' : 'var(--ink-2)' }}>
                  {c.author_name}
                </span>
                <span style={{ fontSize: 10, color: c.author_role === 'doctor' ? '#0B8B5E' : 'var(--ink-4)', background: c.author_role === 'doctor' ? 'rgba(11,139,94,0.1)' : 'var(--surface-3)', padding: '1px 6px', borderRadius: 99, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {c.author_role === 'doctor' && <Stethoscope size={10} />}
                  {c.author_role === 'doctor' ? 'Doctor' : 'Patient'}
                </span>
                <span style={{ fontSize: 10, color: 'var(--ink-4)', marginLeft: 'auto' }}>
                  {new Date(c.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-1)', lineHeight: 1.5 }}>{c.body}</div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          value={body}
          onChange={e => setBody(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && post()}
          placeholder="Add clinical note or reply…"
          style={{
            flex: 1, padding: '8px 12px', borderRadius: 8,
            border: '1px solid var(--border)', fontSize: 13,
            fontFamily: 'var(--font-body)', background: 'var(--bg)',
          }}
        />
        <button
          onClick={post}
          disabled={posting || !body.trim()}
          style={{
            padding: '8px 16px', borderRadius: 8,
            background: 'var(--teal)', color: '#fff', border: 'none',
            fontSize: 13, fontWeight: 600, cursor: 'pointer',
            opacity: posting || !body.trim() ? 0.5 : 1,
          }}
        >
          {posting ? '…' : 'Send'}
        </button>
      </div>
    </div>
  );
}

export default function DoctorDashboard() {
  const { user, loading: authLoading } = useAuth();
  const [reviews, setReviews]       = useState([]);
  const [activeId, setActiveId]     = useState(null);
  const [filter, setFilter]         = useState('pending'); // pending | claimed | closed
  const [loading, setLoading]       = useState(true);
  const [doctorProfile, setDoctorProfile] = useState(null);

  const doctorSpecialty = doctorProfile?.specialty || user?.specialty || '';

  function keepRoutedReviews(rows = []) {
    return rows.filter(r => {
      if (r.claimed_by === user?.id) return true;
      return doctorCanReview(r, doctorSpecialty);
    });
  }

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'doctor') {
      setLoading(false);
      return;
    }

    supabase
      .from('doctors')
      .select('specialty')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        setDoctorProfile(data || { specialty: 'General Physician' });
      });
  }, [user, authLoading]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'doctor') {
      setLoading(false);
      return;
    }

    setLoading(true);
    supabase
      .from('scan_reviews')
      .select('id,patient_id,patient_name,scan_type,status,urgency,observed_pattern,review_category,review_specialty,allowed_specialties,routing_reason,claimed_by,claimed_by_name,created_at,image_data_url')
      .eq('status', filter)
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        if (Array.isArray(data)) setReviews(keepRoutedReviews(data));
        setLoading(false);
      });

    // Realtime — new review requests
    const sub = supabase
      .channel('scan_reviews_feed')
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'scan_reviews',
      }, (payload) => {
        if (filter === 'pending' && doctorCanReview(payload.new, doctorSpecialty)) {
          setReviews(prev => [payload.new, ...prev]);
        }
      })
      .on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'scan_reviews',
      }, (payload) => {
        setReviews(prev => keepRoutedReviews(prev.map(r => r.id === payload.new.id ? payload.new : r)));
      })
      .subscribe();

    return () => supabase.removeChannel(sub);
  }, [filter, user, authLoading, doctorSpecialty]);

  async function claimReview(reviewId) {
    const review = reviews.find(r => r.id === reviewId);
    if (review && !doctorCanReview(review, doctorSpecialty)) return;
    await supabase
      .from('scan_reviews')
      .update({ status: 'claimed', claimed_by: user.id, claimed_by_name: user.name })
      .eq('id', reviewId);
    setReviews(prev => prev.map(r => r.id === reviewId
      ? { ...r, status: 'claimed', claimed_by: user.id, claimed_by_name: user.name }
      : r
    ));
    setActiveId(reviewId);
  }

  async function closeReview(reviewId) {
    await supabase.from('scan_reviews').update({ status: 'closed' }).eq('id', reviewId);
    setReviews(prev => prev.filter(r => r.id !== reviewId));
    setActiveId(null);
  }

  async function deleteReview(reviewId) {
    if (!window.confirm('Delete this review from your queue? This cannot be undone.')) return;
    await supabase.from('scan_reviews').delete().eq('id', reviewId);
    setReviews(prev => prev.filter(r => r.id !== reviewId));
    if (activeId === reviewId) setActiveId(null);
  }

  const active = reviews.find(r => r.id === activeId);
  const urgencyMeta = u => URGENCY_COLOR[u] || URGENCY_COLOR.monitor;

  // Guard must come AFTER all hooks
  if (authLoading) {
    return <div className="loading-screen"><div className="spinner"></div></div>;
  }

  if (!user || user.role !== 'doctor') {
    return (
      <div className="page container" style={{ maxWidth: 600, textAlign: 'center', paddingTop: 80 }}>
        <LockKeyhole size={42} color="var(--ink-3)" style={{ marginBottom: 16 }} />
        <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--ink-1)' }}>Doctor access only</div>
        <div style={{ fontSize: 14, color: 'var(--ink-3)', marginTop: 8 }}>This page is restricted to verified MedBridge doctors.</div>
      </div>
    );
  }

  return (
    <div className="page container" style={{ maxWidth: 960 }}>

      {/* Header */}
      <div style={{ marginBottom: 32 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
          <div style={{ width: 42, height: 42, borderRadius: 12, background: 'var(--teal-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Stethoscope size={23} color="var(--teal)" />
          </div>
          <div>
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 34, fontWeight: 600, color: 'var(--ink-1)' }}>
              Doctor Dashboard
            </h1>
            <p style={{ color: 'var(--ink-3)', fontSize: 14 }}>
              Review patient scan requests · Add clinical notes · Live updates
            </p>
          </div>
        </div>
      </div>

      {/* Filter tabs */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 24, background: 'var(--surface-2)', borderRadius: 'var(--radius)', padding: 4 }}>
        {['pending', 'claimed', 'closed'].map(f => (
          <button
            key={f}
            onClick={() => { setFilter(f); setActiveId(prev => { const stillVisible = reviews.some(r => r.id === prev && r.status === f); return stillVisible ? prev : null; }); }}
            style={{
              flex: 1, padding: '8px 0', borderRadius: 'calc(var(--radius) - 4px)',
              fontSize: 13, fontWeight: filter === f ? 600 : 400, cursor: 'pointer', border: 'none',
              background: filter === f ? 'var(--surface)' : 'transparent',
              color: filter === f ? 'var(--teal)' : 'var(--ink-3)',
              boxShadow: filter === f ? 'var(--shadow-xs)' : 'none',
              textTransform: 'capitalize',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              {f === 'pending' && <Circle size={12} fill="#e11d48" color="#e11d48" />}
              {f === 'claimed' && <Circle size={12} fill="#f59e0b" color="#f59e0b" />}
              {f === 'closed' && <CheckCircle size={14} color="#16a34a" />}
              {f === 'pending' ? 'Pending' : f === 'claimed' ? 'In Review' : 'Closed'}
            </span>
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: active ? '1fr 1.4fr' : '1fr', gap: 20 }}>

        {/* ── Review list ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loading && (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--ink-3)', fontSize: 13 }}>Loading…</div>
          )}
          {!loading && reviews.length === 0 && (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--ink-3)', fontSize: 13 }}>
              No {filter} reviews.
            </div>
          )}
          {reviews.map(r => {
            const um = urgencyMeta(r.urgency);
            const isActive = activeId === r.id;
            return (
              <div
                key={r.id}
                onClick={() => setActiveId(isActive ? null : r.id)}
                style={{
                  padding: '16px 18px', borderRadius: 'var(--radius)',
                  background: 'var(--surface)',
                  border: `1.5px solid ${isActive ? 'var(--teal)' : 'var(--border)'}`,
                  cursor: 'pointer', transition: 'var(--t)',
                  boxShadow: isActive ? 'var(--shadow-teal)' : 'var(--shadow-xs)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-1)' }}>{r.patient_name}</span>
                  <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 99, background: 'var(--teal-soft)', color: 'var(--teal)', fontWeight: 600, textTransform: 'capitalize' }}>
                    {r.scan_type}
                  </span>
                  {r.review_category && (
                    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 99, background: 'var(--surface-2)', color: 'var(--ink-2)', fontWeight: 600 }}>
                      {r.review_category}
                    </span>
                  )}
                  {r.urgency && (
                    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 99, background: um.bg, color: um.color, fontWeight: 700, textTransform: 'uppercase' }}>
                      {r.urgency}
                    </span>
                  )}
                  <span style={{ fontSize: 11, color: 'var(--ink-4)', marginLeft: 'auto' }}>
                    {new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </span>
                </div>
                {r.observed_pattern && (
                  <div style={{ fontSize: 13, color: 'var(--ink-2)', marginBottom: 8 }}>{r.observed_pattern}</div>
                )}
                {r.review_specialty && (
                  <div style={{ fontSize: 12, color: 'var(--ink-4)', marginBottom: 8 }}>
                    Routed to {r.review_specialty}
                  </div>
                )}
                {r.status === 'pending' && (
                  <button
                    onClick={e => { e.stopPropagation(); claimReview(r.id); }}
                    style={{
                      padding: '6px 14px', borderRadius: 'var(--radius-full)',
                      background: 'var(--teal)', color: '#fff', border: 'none',
                      fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    }}
                  >
                    Claim Review
                  </button>
                )}
                {r.status === 'claimed' && (
                  <div style={{ fontSize: 12, color: 'var(--ink-3)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    Claimed by <strong>{r.claimed_by_name}</strong>
                    {r.claimed_by === user.id && (
                      <>
                        <button
                          onClick={e => { e.stopPropagation(); closeReview(r.id); }}
                          style={{ marginLeft: 4, fontSize: 12, color: '#16a34a', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Check size={13} /> Mark closed
                          </span>
                        </button>
                        <button
                          onClick={e => { e.stopPropagation(); deleteReview(r.id); }}
                          title="Delete this review"
                          style={{ fontSize: 12, color: '#dc2626', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* ── Active review detail + comments ── */}
        {active && (
          <div style={{
            background: 'var(--surface)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)', padding: '24px 28px',
            boxShadow: 'var(--shadow)', position: 'sticky', top: 24,
            maxHeight: '80vh', overflowY: 'auto',
          }}>
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11, color: 'var(--ink-3)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: '.06em' }}>
                Patient · {active.scan_type} scan
              </div>
              <div style={{ fontSize: 20, fontFamily: 'var(--font-display)', fontWeight: 600, color: 'var(--ink-1)', marginBottom: 4 }}>
                {active.patient_name}
              </div>
              {active.observed_pattern && (
                <div style={{ fontSize: 14, color: 'var(--ink-2)', marginBottom: 8 }}>{active.observed_pattern}</div>
              )}
              {active.urgency && (
                <span style={{ fontSize: 12, padding: '3px 10px', borderRadius: 99, background: urgencyMeta(active.urgency).bg, color: urgencyMeta(active.urgency).color, fontWeight: 700, textTransform: 'uppercase' }}>
                  {active.urgency}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
              {active.review_category && (
                <span style={{ fontSize: 12, padding: '3px 10px', borderRadius: 99, background: 'var(--teal-soft)', color: 'var(--teal)', fontWeight: 700 }}>
                  {active.review_category}
                </span>
              )}
              {active.review_specialty && (
                <span style={{ fontSize: 12, padding: '3px 10px', borderRadius: 99, background: 'var(--surface-2)', color: 'var(--ink-2)', fontWeight: 600 }}>
                  Routed to {active.review_specialty}
                </span>
              )}
            </div>

            {active.routing_reason && (
              <div style={{
                padding: '10px 12px',
                marginBottom: 16,
                borderRadius: 8,
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                fontSize: 13,
                color: 'var(--ink-2)',
                lineHeight: 1.5,
              }}>
                {active.routing_reason}
              </div>
            )}

            {active.image_data_url && (
              <div style={{
                marginBottom: 16,
                border: '1px solid var(--border)',
                borderRadius: 8,
                background: 'var(--surface-2)',
                overflow: 'hidden',
              }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 12px',
                  borderBottom: '1px solid var(--border)',
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--ink-3)',
                  textTransform: 'uppercase',
                  letterSpacing: '.06em',
                }}>
                  <ImageIcon size={14} /> Patient Upload
                </div>
                <div style={{ padding: 12 }}>
                  <img
                    src={active.image_data_url}
                    alt={`${active.scan_type} scan uploaded by patient`}
                    style={{
                      width: '100%',
                      maxHeight: 420,
                      objectFit: 'contain',
                      display: 'block',
                      borderRadius: 6,
                      background: '#000',
                    }}
                  />
                </div>
              </div>
            )}

            {active.status === 'closed' && active.claimed_by === user.id && (
              <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  onClick={() => deleteReview(active.id)}
                  style={{ fontSize: 12, color: '#dc2626', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '6px 14px', cursor: 'pointer', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <Trash2 size={13} /> Delete from history
                </button>
              </div>
            )}
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                <MessageCircle size={13} /> Live Comments
                <span style={{ marginLeft: 4, width: 7, height: 7, borderRadius: '50%', background: '#22c55e', display: 'inline-block', boxShadow: '0 0 0 2px #dcfce7' }} />
              </div>
              <CommentThread reviewId={active.id} currentUser={user} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
