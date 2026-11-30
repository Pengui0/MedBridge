/**
 * MedicalIntakeModal
 * ──────────────────
 * Shown once after a new signup, and on every subsequent sign-in
 * if the profile is not yet marked complete.
 *
 * Saves to Supabase table `user_medical_profile` (upsert on user_id).
 * Marks `users.profile_complete = true` via AuthContext.updateUser() on finish.
 *
 * SQL (run once in Supabase SQL editor — see bottom of file):
 *   create table if not exists user_medical_profile ( … );
 */

import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useVoice } from '../context/VoiceContext';
import VoiceCaptureBar from './VoiceCaptureBar';
import { extractVoiceOnboarding } from '../services/voiceService';
import { getLanguageMeta } from '../utils/languages';

/* ─── constants ──────────────────────────────────────────────────────────── */

const BLOOD_GROUPS = ['A+', 'A−', 'B+', 'B−', 'AB+', 'AB−', 'O+', 'O−', 'Unknown / Not tested'];

const CHRONIC_CONDITIONS = [
  'Type 1 Diabetes', 'Type 2 Diabetes', 'Hypertension (High BP)',
  'Asthma', 'COPD', 'Heart Disease / CAD', 'Thyroid Disorder (Hypo/Hyper)',
  'PCOS / PCOD', 'Chronic Kidney Disease', 'Liver Disease',
  'Epilepsy / Seizure Disorder', 'Cancer (active or in remission)',
  'Autoimmune Disorder (Lupus, RA, etc.)', 'HIV / AIDS',
  'Depression / Anxiety Disorder', 'None of the above',
];

const COMMON_ALLERGIES = [
  'Penicillin / Amoxicillin', 'Sulfa drugs', 'NSAIDs (Ibuprofen, Aspirin)',
  'Paracetamol / Acetaminophen', 'Codeine / Opioids', 'Latex',
  'Pollen / Dust mites', 'Pet dander', 'Mould',
  'Shellfish', 'Peanuts / Tree nuts', 'Milk / Dairy (Lactose)',
  'Eggs', 'Wheat / Gluten', 'No known allergies',
];

const CURRENT_MEDICATIONS_CLASSES = [
  'Antihypertensives (BP meds)', 'Antidiabetics / Insulin',
  'Thyroid medication (Levothyroxine etc.)', 'Statins (Cholesterol)',
  'Antidepressants / Antianxiety', 'Anticoagulants (Blood thinners)',
  'Bronchodilators / Inhalers', 'Hormonal therapy / OCP',
  'Immunosuppressants', 'Chemotherapy / Targeted therapy',
  'Antiretrovirals (HIV meds)', 'Iron / B12 / Vitamin D supplements',
  'None currently',
];

const SMOKING_OPTIONS = ['Never smoked', 'Ex-smoker (quit)', 'Occasional smoker', 'Daily smoker'];
const ALCOHOL_OPTIONS = ['Never', 'Rarely (social, < once/month)', 'Moderate (1–3 times/week)', 'Frequent (daily or near-daily)'];
const ACTIVITY_OPTIONS = ['Sedentary (desk job, no exercise)', 'Light (walks, casual movement)', 'Moderate (gym 2–3×/week)', 'Active (gym 4+/week or physical job)'];
const DIET_OPTIONS = ['Vegetarian', 'Vegan', 'Non-vegetarian', 'Eggetarian', 'Mixed / No restriction'];

const STEPS = [
  { id: 'basics',      label: 'Basic Details' },
  { id: 'conditions',  label: 'Medical Conditions' },
  { id: 'allergies',   label: 'Allergies' },
  { id: 'medications', label: 'Current Medications' },
  { id: 'lifestyle',   label: 'Lifestyle' },
  { id: 'family',      label: 'Family History' },
  { id: 'emergency',   label: 'Emergency Contact' },
];

/* ─── helper ─────────────────────────────────────────────────────────────── */

function toggleItem(arr, item) {
  return arr.includes(item) ? arr.filter(x => x !== item) : [...arr, item];
}

function CheckPill({ label, checked, onToggle }) {
  return (
    <button
      onClick={onToggle}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6,
        padding: '7px 14px', borderRadius: 99, fontSize: 13, fontWeight: 500,
        border: checked ? '1.5px solid var(--teal)' : '1.5px solid var(--border)',
        background: checked ? 'var(--teal-soft)' : 'var(--surface-2)',
        color: checked ? 'var(--teal)' : 'var(--ink-2)',
        cursor: 'pointer', transition: 'all .15s', userSelect: 'none',
      }}
    >
      {checked && <span style={{ fontSize: 11 }}>✓</span>}
      {label}
    </button>
  );
}

/* ─── main component ─────────────────────────────────────────────────────── */

export default function MedicalIntakeModal({ onComplete }) {
  const { user, updateUser } = useAuth();
  const { language, setLanguage, speak } = useVoice() || { language: 'en-IN', setLanguage: () => {}, speak: () => {} };
  const [intakeMode, setIntakeMode] = useState('voice'); // 'voice' | 'manual'
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voicePreview, setVoicePreview] = useState(null);
  const [step, setStep]       = useState(0);
  const [saving, setSaving]   = useState(false);
  const [saveError, setSaveError] = useState('');

  /* form state */
  const [form, setForm] = useState({
    /* basics */
    dob: '',
    gender: '',
    blood_group: '',
    height_cm: '',
    weight_kg: '',
    /* conditions */
    conditions: [],
    conditions_other: '',
    /* allergies */
    allergies: [],
    allergy_other: '',
    /* medications */
    medication_classes: [],
    medication_names: '',
    /* lifestyle */
    smoking: '',
    alcohol: '',
    activity: '',
    diet: '',
    /* family */
    family_diabetes: false,
    family_hypertension: false,
    family_heart: false,
    family_cancer: false,
    family_mental: false,
    family_other: '',
    /* emergency */
    emergency_name: '',
    emergency_relation: '',
    emergency_phone: '',
  });

  function set(field, value) {
    setForm(f => ({ ...f, [field]: value }));
  }

  /* ── save ── */
  async function handleSave() {
    setSaving(true);
    setSaveError('');
    try {
      const bmi = form.height_cm && form.weight_kg
        ? (parseFloat(form.weight_kg) / Math.pow(parseFloat(form.height_cm) / 100, 2)).toFixed(1)
        : null;

      await supabase.from('user_medical_profile').upsert({
        user_id:              user.id,
        dob:                  form.dob || null,
        gender:               form.gender || null,
        blood_group:          form.blood_group || null,
        height_cm:            form.height_cm ? parseFloat(form.height_cm) : null,
        weight_kg:            form.weight_kg ? parseFloat(form.weight_kg) : null,
        bmi:                  bmi ? parseFloat(bmi) : null,
        conditions:           form.conditions,
        conditions_other:     form.conditions_other || null,
        allergies:            form.allergies,
        allergy_other:        form.allergy_other || null,
        medication_classes:   form.medication_classes,
        medication_names:     form.medication_names || null,
        smoking:              form.smoking || null,
        alcohol:              form.alcohol || null,
        activity_level:       form.activity || null,
        diet:                 form.diet || null,
        family_diabetes:      form.family_diabetes,
        family_hypertension:  form.family_hypertension,
        family_heart:         form.family_heart,
        family_cancer:        form.family_cancer,
        family_mental:        form.family_mental,
        family_other:         form.family_other || null,
        emergency_name:       form.emergency_name || null,
        emergency_relation:   form.emergency_relation || null,
        emergency_phone:      form.emergency_phone || null,
        updated_at:           new Date().toISOString(),
      }, { onConflict: 'user_id' });

      await updateUser({
        profileComplete: true,
        ...(voicePreview?.extracted?.name ? { name: voicePreview.extracted.name } : {}),
      });
      await setLanguage?.(language);
      window.location.replace('/voice');
    } catch (e) {
      setSaveError('Could not save your profile. Please try again.');
      console.error(e);
    } finally {
      setSaving(false);
    }
  }

  async function handleVoiceExtract(spokenText) {
    if (!spokenText.trim()) return;
    setVoiceBusy(true);
    setSaveError('');
    try {
      const res = await extractVoiceOnboarding({
        transcript: spokenText.trim(),
        language,
        existingProfile: form,
      });
      setVoicePreview(res);
      if (res.confirmation_prompt) speak?.(res.confirmation_prompt);
    } catch (err) {
      setSaveError(err.message || 'Could not parse voice details. You can fill the manual steps anytime.');
    } finally {
      setVoiceBusy(false);
    }
  }

  function applyVoicePreview() {
    const ext = voicePreview?.extracted || {};
    setForm(prev => ({
      ...prev,
      dob: ext.dob || prev.dob,
      gender: ext.gender || prev.gender,
      blood_group: ext.blood_group || prev.blood_group,
      conditions: Array.isArray(ext.conditions) && ext.conditions.length ? ext.conditions : prev.conditions,
      conditions_other: ext.conditions_other || prev.conditions_other,
      allergies: Array.isArray(ext.allergies) && ext.allergies.length ? ext.allergies : prev.allergies,
      allergy_other: ext.allergy_other || prev.allergy_other,
      medication_names: ext.medication_names || prev.medication_names,
      diet: ext.diet || prev.diet,
      emergency_name: ext.emergency_name || prev.emergency_name,
      emergency_relation: ext.emergency_relation || prev.emergency_relation,
      emergency_phone: ext.emergency_phone || prev.emergency_phone,
    }));
    setIntakeMode('manual');
    setStep(0);
  }

  /* ── skip (still marks complete so we don't re-show endlessly) ── */
  async function handleSkip() {
    try {
      await updateUser({ profileComplete: true });
    } catch {}
    onComplete?.();
  }

  const isLast = step === STEPS.length - 1;

  /* ── step panels ── */
  function renderStep() {
    switch (STEPS[step].id) {

      /* ── BASICS ── */
      case 'basics':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <Row>
              <Field label="Date of Birth">
                <input type="date" className="form-input" value={form.dob}
                  onChange={e => set('dob', e.target.value)}
                  max={new Date().toISOString().split('T')[0]} />
              </Field>
              <Field label="Biological Sex / Gender Identity">
                <select className="form-input" value={form.gender} onChange={e => set('gender', e.target.value)}>
                  <option value="">Select</option>
                  {['Male', 'Female', 'Non-binary', 'Prefer not to say'].map(g => <option key={g}>{g}</option>)}
                </select>
              </Field>
            </Row>
            <Row>
              <Field label="Blood Group">
                <select className="form-input" value={form.blood_group} onChange={e => set('blood_group', e.target.value)}>
                  <option value="">Select</option>
                  {BLOOD_GROUPS.map(g => <option key={g}>{g}</option>)}
                </select>
              </Field>
              <Field label="Height (cm)">
                <input type="number" className="form-input" placeholder="e.g. 168"
                  value={form.height_cm} onChange={e => set('height_cm', e.target.value)} min={50} max={250} />
              </Field>
              <Field label="Weight (kg)">
                <input type="number" className="form-input" placeholder="e.g. 65"
                  value={form.weight_kg} onChange={e => set('weight_kg', e.target.value)} min={5} max={400} />
              </Field>
            </Row>
            {form.height_cm && form.weight_kg && (
              <div style={{ padding: '12px 16px', borderRadius: 10, background: 'var(--teal-soft)', fontSize: 13, color: 'var(--teal)', fontWeight: 500 }}>
                Your BMI: <strong>
                  {(parseFloat(form.weight_kg) / Math.pow(parseFloat(form.height_cm) / 100, 2)).toFixed(1)}
                </strong>
                {' '}—{' '}
                {(() => {
                  const b = parseFloat(form.weight_kg) / Math.pow(parseFloat(form.height_cm) / 100, 2);
                  if (b < 18.5) return 'Underweight';
                  if (b < 23) return 'Normal weight';
                  if (b < 27.5) return 'Overweight';
                  return 'Obese';
                })()}
                <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}> (using South-Asian thresholds)</span>
              </div>
            )}
          </div>
        );

      /* ── CONDITIONS ── */
      case 'conditions':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-2)' }}>
              Select all that apply. This helps the AI Companion personalise its responses and flag relevant medication interactions.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {CHRONIC_CONDITIONS.map(c => (
                <CheckPill key={c} label={c} checked={form.conditions.includes(c)}
                  onToggle={() => set('conditions', toggleItem(form.conditions, c))} />
              ))}
            </div>
            <Field label="Other conditions not listed above (optional)">
              <input className="form-input" placeholder="e.g. Thalassemia trait, Vitiligo…"
                value={form.conditions_other} onChange={e => set('conditions_other', e.target.value)} />
            </Field>
          </div>
        );

      /* ── ALLERGIES ── */
      case 'allergies':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-2)' }}>
              Known allergies are critical for safe medication recommendations. Please be thorough.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {COMMON_ALLERGIES.map(a => (
                <CheckPill key={a} label={a} checked={form.allergies.includes(a)}
                  onToggle={() => set('allergies', toggleItem(form.allergies, a))} />
              ))}
            </div>
            <Field label="Other allergies / reactions (optional)">
              <input className="form-input" placeholder="e.g. Contrast dye, Bee stings, specific foods…"
                value={form.allergy_other} onChange={e => set('allergy_other', e.target.value)} />
            </Field>
          </div>
        );

      /* ── MEDICATIONS ── */
      case 'medications':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-2)' }}>
              Tell us what medication classes you're currently on. You can list specific names in the text field below.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {CURRENT_MEDICATIONS_CLASSES.map(m => (
                <CheckPill key={m} label={m} checked={form.medication_classes.includes(m)}
                  onToggle={() => set('medication_classes', toggleItem(form.medication_classes, m))} />
              ))}
            </div>
            <Field label="Specific medication names and doses (optional but helpful)">
              <textarea className="form-input" rows={3}
                placeholder="e.g. Metformin 500mg twice daily, Telmisartan 40mg once daily, Levothyroxine 50mcg in the morning…"
                value={form.medication_names} onChange={e => set('medication_names', e.target.value)} />
            </Field>
          </div>
        );

      /* ── LIFESTYLE ── */
      case 'lifestyle':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-2)' }}>
              Lifestyle factors significantly impact health risk calculations and personalised guidance.
            </p>
            <Row>
              <Field label="Smoking status">
                <select className="form-input" value={form.smoking} onChange={e => set('smoking', e.target.value)}>
                  <option value="">Select</option>
                  {SMOKING_OPTIONS.map(o => <option key={o}>{o}</option>)}
                </select>
              </Field>
              <Field label="Alcohol consumption">
                <select className="form-input" value={form.alcohol} onChange={e => set('alcohol', e.target.value)}>
                  <option value="">Select</option>
                  {ALCOHOL_OPTIONS.map(o => <option key={o}>{o}</option>)}
                </select>
              </Field>
            </Row>
            <Row>
              <Field label="Physical activity level">
                <select className="form-input" value={form.activity} onChange={e => set('activity', e.target.value)}>
                  <option value="">Select</option>
                  {ACTIVITY_OPTIONS.map(o => <option key={o}>{o}</option>)}
                </select>
              </Field>
              <Field label="Diet preference">
                <select className="form-input" value={form.diet} onChange={e => set('diet', e.target.value)}>
                  <option value="">Select</option>
                  {DIET_OPTIONS.map(o => <option key={o}>{o}</option>)}
                </select>
              </Field>
            </Row>
          </div>
        );

      /* ── FAMILY HISTORY ── */
      case 'family':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-2)' }}>
              Family history of certain conditions increases your personal risk and guides screening recommendations.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {[
                ['family_diabetes',     'Diabetes (Type 1 or 2)'],
                ['family_hypertension', 'Hypertension / Stroke'],
                ['family_heart',        'Heart Disease'],
                ['family_cancer',       'Cancer (any type)'],
                ['family_mental',       'Mental Health Disorder'],
              ].map(([key, label]) => (
                <CheckPill key={key} label={label} checked={form[key]}
                  onToggle={() => set(key, !form[key])} />
              ))}
            </div>
            <Field label="Other family history notes (optional)">
              <input className="form-input" placeholder="e.g. Grandfather had kidney failure, Mother has rheumatoid arthritis…"
                value={form.family_other} onChange={e => set('family_other', e.target.value)} />
            </Field>
          </div>
        );

      /* ── EMERGENCY CONTACT ── */
      case 'emergency':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-2)' }}>
              In case of a medical emergency or teleconsult, who should be contacted on your behalf?
            </p>
            <Row>
              <Field label="Contact full name">
                <input className="form-input" placeholder="e.g. Ravi Sharma"
                  value={form.emergency_name} onChange={e => set('emergency_name', e.target.value)} />
              </Field>
              <Field label="Relationship to you">
                <select className="form-input" value={form.emergency_relation} onChange={e => set('emergency_relation', e.target.value)}>
                  <option value="">Select</option>
                  {['Spouse / Partner', 'Parent', 'Sibling', 'Child', 'Friend', 'Colleague', 'Other'].map(r => <option key={r}>{r}</option>)}
                </select>
              </Field>
            </Row>
            <Field label="Mobile number">
              <input className="form-input" type="tel" placeholder="+91 98765 43210"
                value={form.emergency_phone} onChange={e => set('emergency_phone', e.target.value)} />
            </Field>
          </div>
        );

      default: return null;
    }
  }

  const progress = ((step + 1) / STEPS.length) * 100;

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 16,
    }}>
      <div style={{
        background: 'var(--surface)',
        borderRadius: 20,
        boxShadow: '0 32px 80px rgba(0,0,0,0.35)',
        width: '100%', maxWidth: 680,
        maxHeight: '90vh',
        display: 'flex', flexDirection: 'column',
        overflow: 'hidden',
      }}>

        {/* ── header ── */}
        <div style={{ padding: '24px 32px 0', flexShrink: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.8px', color: 'var(--teal)', textTransform: 'uppercase', marginBottom: 4 }}>
                {intakeMode === 'voice' ? 'Voice-First Onboarding · Confirm Before Saving' : `Medical Profile Setup · Step ${step + 1} of ${STEPS.length}`}
              </div>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--ink-1)' }}>
                {intakeMode === 'voice' ? 'Introduce Yourself by Voice' : STEPS[step].label}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setIntakeMode(m => m === 'voice' ? 'manual' : 'voice')}
              >
                {intakeMode === 'voice' ? 'Manual 7-Step Form' : 'Use Voice Onboarding'}
              </button>
              <button onClick={handleSkip} style={{
                background: 'none', border: 'none', cursor: 'pointer',
                fontSize: 13, color: 'var(--ink-3)', padding: '4px 8px',
              }}>
                Skip for now
              </button>
            </div>
          </div>

          {intakeMode === 'manual' && (
            <>
              {/* progress bar */}
              <div style={{ height: 4, borderRadius: 4, background: 'var(--border)', overflow: 'hidden', marginBottom: 20 }}>
                <div style={{
                  height: '100%', width: `${progress}%`, borderRadius: 4,
                  background: 'var(--teal)', transition: 'width .4s ease',
                }} />
              </div>

              {/* step pills */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 20 }}>
                {STEPS.map((s, i) => (
                  <div key={s.id} style={{
                    fontSize: 12, padding: '4px 12px', borderRadius: 99,
                    background: i < step ? 'var(--teal-soft)' : i === step ? 'var(--teal)' : 'var(--surface-2)',
                    color: i < step ? 'var(--teal)' : i === step ? 'white' : 'var(--ink-3)',
                    fontWeight: i === step ? 600 : 400,
                    transition: 'all .2s',
                  }}>
                    {i < step ? '✓ ' : ''}{s.label}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* ── body ── */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '8px 32px 16px' }}>
          {intakeMode === 'voice' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-2)', lineHeight: 1.6 }}>
                Speak naturally in your preferred language — share your name, age, conditions, allergies, current medicines, and an emergency contact. You will review and confirm every detail before saving.
              </p>

              <VoiceCaptureBar
                contextMode="onboarding"
                value={voiceTranscript}
                onChange={setVoiceTranscript}
                disabled={voiceBusy}
                submitLabel={voiceBusy ? 'Extracting…' : 'Extract Details for Review'}
                onSubmit={handleVoiceExtract}
                placeholder={`Example: "${getLanguageMeta(language).onboardingSample}"`}
              />

              {voicePreview && (
                <div style={{ padding: 16, borderRadius: 14, background: 'var(--teal-soft)', border: '1.5px solid var(--teal)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', color: 'var(--teal-dark)', marginBottom: 6 }}>
                    Please Verify Extracted Medical Details
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--ink-2)', marginBottom: 12 }}>
                    {voicePreview.confirmation_prompt}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, fontSize: 13, marginBottom: 12 }}>
                    {Object.entries(voicePreview.extracted || {}).map(([k, v]) => (
                      <div key={k} style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: 11, color: 'var(--ink-3)', textTransform: 'uppercase' }}>
                          {k.replace(/_/g, ' ')}
                          {(voicePreview.uncertain_fields || []).includes(k) && ' (estimated — verify)'}
                        </div>
                        <div style={{ fontWeight: 600, color: 'var(--ink-1)' }}>
                          {Array.isArray(v) ? v.join(', ') : String(v)}
                        </div>
                      </div>
                    ))}
                  </div>
                  {(voicePreview.missing_recommended_fields || []).length > 0 && (
                    <div style={{ fontSize: 12, color: 'var(--amber)', marginBottom: 10 }}>
                      Still recommended to review/add: {voicePreview.missing_recommended_fields.join(', ')}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={applyVoicePreview}>
                      Review & Confirm in Profile →
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : renderStep()}
        </div>

        {/* ── footer ── */}
        {intakeMode === 'manual' && (
        <div style={{
          padding: '20px 32px 28px',
          borderTop: '1px solid var(--border)',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          flexShrink: 0,
        }}>
          <button
            onClick={() => setStep(s => Math.max(0, s - 1))}
            disabled={step === 0}
            style={{
              background: 'none', border: '1.5px solid var(--border)',
              borderRadius: 10, padding: '10px 24px', cursor: step === 0 ? 'not-allowed' : 'pointer',
              fontSize: 14, fontWeight: 500, color: 'var(--ink-2)', opacity: step === 0 ? 0.4 : 1,
            }}
          >
            ← Back
          </button>

          <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>
            Your data is encrypted and never sold.
          </div>

          {isLast ? (
            <button
              onClick={handleSave}
              disabled={saving}
              className="btn btn-primary"
              style={{ padding: '10px 28px', borderRadius: 10 }}
            >
              {saving ? 'Saving…' : 'Save Medical Profile →'}
            </button>
          ) : (
            <button
              onClick={() => setStep(s => Math.min(STEPS.length - 1, s + 1))}
              className="btn btn-primary"
              style={{ padding: '10px 28px', borderRadius: 10 }}
            >
              Next →
            </button>
          )}
        </div>
        )}

        {saveError && (
          <div style={{ padding: '0 32px 16px', color: 'var(--red)', fontSize: 13 }}>
            ⚠️ {saveError}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── layout helpers ── */
function Row({ children }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
      {children}
    </div>
  );
}
function Field({ label, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-2)', letterSpacing: '.2px' }}>{label}</label>
      {children}
    </div>
  );
}

