/**
 * MedicalProfilePanel
 * ───────────────────
 * Shown when user clicks the account/avatar logo in Navbar.
 * Fetches from `user_medical_profile` and renders a read-only summary
 * with an "Edit" button that re-opens MedicalIntakeModal.
 *
 * Props:
 *   onClose   () => void
 *   onEdit    () => void   — opens MedicalIntakeModal
 */

import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

/* ── helpers ── */
function bmiCategory(bmi) {
  if (!bmi) return null;
  if (bmi < 18.5) return { label: 'Underweight', color: 'var(--blue)' };
  if (bmi < 23)   return { label: 'Normal weight', color: 'var(--green)' };
  if (bmi < 27.5) return { label: 'Overweight', color: 'var(--yellow)' };
  return { label: 'Obese', color: 'var(--red)' };
}

function age(dob) {
  if (!dob) return null;
  const diff = Date.now() - new Date(dob).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24 * 365.25));
}

/* ── sub-components ── */
function Section({ title, children }) {
  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{
        fontSize: 11, fontWeight: 700, letterSpacing: '.7px',
        color: 'var(--teal)', textTransform: 'uppercase', marginBottom: 12,
      }}>
        {title}
      </div>
      {children}
    </div>
  );
}

function InfoRow({ label, value }) {
  if (!value) return null;
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
      padding: '8px 0', borderBottom: '1px solid var(--border)',
      gap: 12,
    }}>
      <span style={{ fontSize: 13, color: 'var(--ink-3)', flexShrink: 0 }}>{label}</span>
      <span style={{ fontSize: 13, color: 'var(--ink-1)', fontWeight: 500, textAlign: 'right' }}>{value}</span>
    </div>
  );
}

function TagCloud({ items, color }) {
  if (!items || items.length === 0) return (
    <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>None recorded</span>
  );
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {items.map(item => (
        <span key={item} style={{
          fontSize: 12, padding: '4px 10px', borderRadius: 99,
          background: color || 'var(--surface-2)',
          color: 'var(--ink-2)',
          border: '1px solid var(--border)',
        }}>
          {item}
        </span>
      ))}
    </div>
  );
}

/* ── main component ── */
export default function MedicalProfilePanel({ onClose, onEdit }) {
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const { data } = await supabase
        .from('user_medical_profile')
        .select('*')
        .eq('user_id', user.id)
        .single();
      setProfile(data);
      setLoading(false);
    })();
  }, [user]);

  const bmi = profile?.bmi;
  const bmiInfo = bmiCategory(bmi);
  const userAge = age(profile?.dob);

  const familyFlags = profile ? [
    profile.family_diabetes    && 'Diabetes',
    profile.family_hypertension && 'Hypertension / Stroke',
    profile.family_heart       && 'Heart Disease',
    profile.family_cancer      && 'Cancer',
    profile.family_mental      && 'Mental Health Disorder',
  ].filter(Boolean) : [];

  return (
    /* overlay */
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 9990,
        background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(3px)',
        display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end',
        padding: '70px 16px 16px',
      }}
    >
      {/* panel */}
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: 'var(--surface)',
          borderRadius: 18,
          boxShadow: '0 24px 64px rgba(0,0,0,0.3)',
          width: '100%', maxWidth: 460,
          maxHeight: 'calc(100vh - 90px)',
          display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* header */}
        <div style={{
          padding: '24px 28px 20px',
          borderBottom: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexShrink: 0,
        }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.7px', color: 'var(--teal)', textTransform: 'uppercase', marginBottom: 2 }}>
              Medical Profile
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink-1)' }}>
              {user?.email?.split('@')[0] || 'Your'} Health Summary
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button
              onClick={onEdit}
              style={{
                background: 'var(--teal)', color: 'white',
                border: 'none', borderRadius: 9, padding: '9px 18px',
                fontSize: 13, fontWeight: 600, cursor: 'pointer',
                lineHeight: 1,
              }}
            >
              Edit profile
            </button>
            <button
              onClick={onClose}
              style={{
                background: 'var(--surface-2)', border: '1px solid var(--border)',
                borderRadius: 9, padding: '9px 18px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', fontSize: 13, fontWeight: 600,
                color: 'var(--ink-2)', lineHeight: 1,
              }}
            >
              Close
            </button>
          </div>
        </div>

        {/* body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '24px 28px' }}>

          {loading && (
            <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--ink-3)', fontSize: 14 }}>
              Loading your profile…
            </div>
          )}

          {!loading && !profile && (
            <div style={{ textAlign: 'center', padding: '40px 0' }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--ink-1)', marginBottom: 8 }}>
                No medical profile yet
              </div>
              <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 24 }}>
                Set up your profile so the AI Companion can give personalised guidance.
              </div>
              <button
                onClick={onEdit}
                className="btn btn-primary"
                style={{ padding: '10px 28px', borderRadius: 10 }}
              >
                Set up profile
              </button>
            </div>
          )}

          {!loading && profile && (
            <>
              {/* BMI card */}
              {bmi && bmiInfo && (
                <div style={{
                  borderRadius: 14, padding: '16px 20px',
                  background: 'var(--teal-soft)',
                  border: '1px solid var(--teal)',
                  marginBottom: 24,
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                }}>
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--teal)', letterSpacing: '.5px', textTransform: 'uppercase', marginBottom: 4 }}>
                      Body Mass Index
                    </div>
                    <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--ink-1)' }}>{parseFloat(bmi).toFixed(1)}</div>
                    <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 2 }}>
                      {bmiInfo.label}
                      <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}> · South-Asian thresholds</span>
                    </div>
                  </div>
                </div>
              )}

              {/* basics */}
              <Section title="Basic Details">
                <InfoRow label="Age" value={userAge ? `${userAge} years old` : null} />
                <InfoRow label="Date of Birth" value={profile.dob ? new Date(profile.dob).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) : null} />
                <InfoRow label="Gender" value={profile.gender} />
                <InfoRow label="Blood Group" value={profile.blood_group} />
                <InfoRow label="Height" value={profile.height_cm ? `${profile.height_cm} cm` : null} />
                <InfoRow label="Weight" value={profile.weight_kg ? `${profile.weight_kg} kg` : null} />
              </Section>

              {/* conditions */}
              <Section title="Medical Conditions">
                <TagCloud items={profile.conditions} />
                {profile.conditions_other && (
                  <div style={{ marginTop: 8, fontSize: 13, color: 'var(--ink-2)', fontStyle: 'italic' }}>
                    Other: {profile.conditions_other}
                  </div>
                )}
              </Section>

              {/* allergies */}
              <Section title="Allergies">
                <TagCloud items={profile.allergies} color="var(--red-soft, #fff0f0)" />
                {profile.allergy_other && (
                  <div style={{ marginTop: 8, fontSize: 13, color: 'var(--ink-2)', fontStyle: 'italic' }}>
                    Other: {profile.allergy_other}
                  </div>
                )}
              </Section>

              {/* medications */}
              <Section title="Current Medications">
                <TagCloud items={profile.medication_classes} color="var(--blue-soft, #f0f4ff)" />
                {profile.medication_names && (
                  <div style={{
                    marginTop: 10, padding: '10px 14px',
                    borderRadius: 10, background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.6,
                  }}>
                    <span style={{ fontWeight: 600 }}>Specific medications: </span>
                    {profile.medication_names}
                  </div>
                )}
              </Section>

              {/* lifestyle */}
              <Section title="Lifestyle">
                <InfoRow label="Smoking" value={profile.smoking} />
                <InfoRow label="Alcohol" value={profile.alcohol} />
                <InfoRow label="Activity level" value={profile.activity_level} />
                <InfoRow label="Diet" value={profile.diet} />
              </Section>

              {/* family */}
              <Section title="Family History">
                {familyFlags.length > 0
                  ? <TagCloud items={familyFlags} color="var(--yellow-soft, #fffbf0)" />
                  : <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>None reported</span>
                }
                {profile.family_other && (
                  <div style={{ marginTop: 8, fontSize: 13, color: 'var(--ink-2)', fontStyle: 'italic' }}>
                    Notes: {profile.family_other}
                  </div>
                )}
              </Section>

              {/* emergency */}
              {profile.emergency_name && (
                <Section title="Emergency Contact">
                  <InfoRow label="Name" value={profile.emergency_name} />
                  <InfoRow label="Relationship" value={profile.emergency_relation} />
                  <InfoRow label="Phone" value={profile.emergency_phone} />
                </Section>
              )}

              {/* last updated */}
              {profile.updated_at && (
                <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 8, textAlign: 'right' }}>
                  Last updated {new Date(profile.updated_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}