/**
 * VoiceHubDock — Global voice-first command drawer accessible from any screen (Alt+V).
 * Handles voice navigation, real doctor availability lookup, appointment booking confirmation,
 * rescheduling confirmation, cancellation confirmation, and symptom intake handoff.
 */
import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Mic, X, Volume2, VolumeX, Calendar, CheckCircle, ArrowRight, RefreshCw, AlertTriangle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVoice } from '../context/VoiceContext';
import { supabase } from '../lib/supabase';
import VoiceCaptureBar from './VoiceCaptureBar';
import { parseVoiceIntent, rescheduleBooking } from '../services/voiceService';
import { getLanguageMeta } from '../utils/languages';

const SAMPLE_COMMANDS = [
  'I need to consult a dermatologist tomorrow',
  'Show my upcoming appointments',
  'Show my prescriptions',
  'I have had a headache for two days',
  'Reschedule my appointment to 4 PM',
];

export default function VoiceHubDock() {
  const { user } = useAuth();
  const {
    language,
    ttsEnabled,
    setTtsEnabled,
    dockOpen,
    setDockOpen,
    setPendingSymptomText,
    setPendingCompanionQuery,
    speak,
  } = useVoice();
  const navigate = useNavigate();
  const location = useLocation();

  const [transcript, setTranscript] = useState('');
  const [processing, setProcessing] = useState(false);
  const [intentResult, setIntentResult] = useState(null);
  const [actionMsg, setActionMsg] = useState('');
  const [actionErr, setActionErr] = useState('');
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const [selectedSlot, setSelectedSlot] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);

  useEffect(() => {
    if (!intentResult?.proposed_booking) return;
    setSelectedDoctorId(intentResult.proposed_booking.doctor_id || '');
    setSelectedSlot(intentResult.proposed_booking.slot || '');
    setSelectedDate(intentResult.proposed_booking.date || '');
  }, [intentResult]);

  useEffect(() => {
    if (!intentResult?.proposed_reschedule) return;
    setSelectedDate(intentResult.proposed_reschedule.new_date || intentResult.proposed_reschedule.current_date || '');
    setSelectedSlot(intentResult.proposed_reschedule.new_time || '');
  }, [intentResult]);

  if (!user) return null;

  async function fetchLiveSnapshot() {
    try {
      const [docsRes, bkRes] = await Promise.all([
        supabase.from('doctors').select('id,name,specialty,category,experience,fee,languages,available_slots,online,busy'),
        supabase.from('bookings').select('id,doctor_id,doctor_name,date,time,status')
          .eq('patient_id', user.id)
          .in('status', ['confirmed', 'pending', 'live-call'])
          .order('created_at', { ascending: false })
          .limit(10),
      ]);
      const doctors = (docsRes.data || []).filter(d => Array.isArray(d.available_slots) && d.available_slots.length > 0);
      const bookings = bkRes.data || [];
      return { doctors, bookings };
    } catch {
      return { doctors: undefined, bookings: undefined };
    }
  }

  async function runIntent(text) {
    if (!text.trim()) return;
    setProcessing(true);
    setActionMsg('');
    setActionErr('');
    setIntentResult(null);

    try {
      const { doctors, bookings } = await fetchLiveSnapshot();
      const res = await parseVoiceIntent({
        transcript: text.trim(),
        language,
        currentRoute: location.pathname,
        doctorsSnapshot: doctors,
        bookingsSnapshot: bookings,
      });
      setIntentResult(res);
      if (res.spoken_reply) speak(res.spoken_reply);

      // Immediate execution only for non-destructive read/navigation intents
      if (res.intent === 'NAVIGATE' && res.target_route) {
        navigate(res.target_route);
      } else if (res.intent === 'SYMPTOM_INTAKE') {
        setPendingSymptomText(res.initial_symptoms || text.trim());
        navigate('/symptoms');
        setDockOpen(false);
      } else if (res.intent === 'MEDICAL_QUESTION') {
        setPendingCompanionQuery(res.query || text.trim());
        navigate('/companion');
        setDockOpen(false);
      }
    } catch (err) {
      setActionErr(err.message || 'Could not understand that command. Try again or pick an option below.');
    } finally {
      setProcessing(false);
    }
  }

  async function confirmBookAppointment() {
    if (!selectedDoctorId || !selectedDate || !selectedSlot) {
      setActionErr('Please choose a doctor, date, and time slot.');
      return;
    }
    setBookingBusy(true);
    setActionErr('');
    try {
      const doc = (intentResult?.matched_doctors || []).find(d => d.id === selectedDoctorId) || intentResult?.proposed_booking;

      // Check existing active booking with this doctor
      const { data: myExisting } = await supabase
        .from('bookings')
        .select('id,date,time')
        .eq('patient_id', user.id)
        .eq('doctor_id', selectedDoctorId)
        .in('status', ['confirmed', 'live-call'])
        .limit(1);
      if (myExisting?.length) {
        setActionErr(`You already have an active booking with ${doc?.doctor_name || doc?.name} on ${myExisting[0].date} at ${myExisting[0].time}.`);
        setBookingBusy(false);
        return;
      }

      // Check slot conflict
      const { data: conflict } = await supabase
        .from('bookings')
        .select('id')
        .eq('doctor_id', selectedDoctorId)
        .eq('date', selectedDate)
        .eq('time', selectedSlot)
        .in('status', ['confirmed', 'live-call'])
        .limit(1);
      if (conflict?.length) {
        setActionErr(`The ${selectedSlot} slot on ${selectedDate} is already taken. Please select another slot.`);
        setBookingBusy(false);
        return;
      }

      const doctorName = doc?.name || doc?.doctor_name || 'Doctor';
      const { error } = await supabase.from('bookings').insert({
        doctor_id: selectedDoctorId,
        patient_id: user.id,
        doctor_name: doctorName,
        patient_name: user.name || 'Patient',
        date: selectedDate,
        time: selectedSlot,
        reason: transcript || 'Booked via Voice Assistant',
        report: '',
        status: 'confirmed',
      });
      if (error) throw error;

      await supabase.from('health_timeline').insert({
        patient_id: user.id,
        event: `Appointment booked with ${doctorName}`,
        description: `Doctor: ${doctorName} (${doc?.specialty || ''})\nSlot: ${selectedDate} at ${selectedSlot}\nBooked via Voice Hub`,
        highlight: false,
        date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }),
      });

      const msg = `Appointment confirmed with ${doctorName} on ${selectedDate} at ${selectedSlot}.`;
      setActionMsg(msg);
      speak(msg);
    } catch (err) {
      setActionErr(err.message || 'Booking failed.');
    } finally {
      setBookingBusy(false);
    }
  }

  async function confirmReschedule() {
    const bkId = intentResult?.proposed_reschedule?.booking_id;
    if (!bkId || !selectedDate || !selectedSlot) {
      setActionErr('Please select a new date and time slot.');
      return;
    }
    setBookingBusy(true);
    setActionErr('');
    try {
      const updated = await rescheduleBooking({ bookingId: bkId, newDate: selectedDate, newTime: selectedSlot });
      const msg = `Rescheduled your appointment with ${updated.doctor_name} to ${updated.date} at ${updated.time}.`;
      setActionMsg(msg);
      speak(msg);
    } catch (err) {
      setActionErr(err.message || 'Rescheduling failed.');
    } finally {
      setBookingBusy(false);
    }
  }

  async function confirmCancel() {
    const bk = intentResult?.active_booking;
    if (!bk?.id) return;
    setBookingBusy(true);
    setActionErr('');
    try {
      if (bk.status === 'live-call') {
        throw new Error('This consultation is already live and cannot be cancelled.');
      }
      await supabase.from('chat_messages').delete().eq('booking_id', bk.id);
      const { error } = await supabase.from('bookings').delete().eq('id', bk.id);
      if (error) throw error;
      const msg = `Cancelled your appointment with ${bk.doctor_name} on ${bk.date} at ${bk.time}.`;
      setActionMsg(msg);
      speak(msg);
    } catch (err) {
      setActionErr(err.message || 'Could not cancel booking.');
    } finally {
      setBookingBusy(false);
    }
  }

  const chosenDocObj = (intentResult?.matched_doctors || []).find(d => d.id === selectedDoctorId);
  const slotOptions = chosenDocObj?.available_slots || intentResult?.proposed_booking?.available_slots || intentResult?.proposed_reschedule?.available_slots || [];
  const langMeta = getLanguageMeta(language);

  return (
    <>
      {/* Persistent Accessible Voice Orb */}
      {!dockOpen && (
        <button
          type="button"
          onClick={() => setDockOpen(true)}
          aria-label="Open MedBridge Voice Assistant (Alt+V)"
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            zIndex: 1100,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '13px 20px',
            borderRadius: 999,
            background: 'linear-gradient(135deg, #00381F, #187E5F)',
            color: '#fff',
            fontWeight: 700,
            fontSize: 14,
            boxShadow: '0 10px 30px rgba(24,126,95,0.38)',
            border: '2px solid rgba(255,255,255,0.22)',
            cursor: 'pointer',
          }}
        >
          <Mic size={18} />
          <span>Speak · {langMeta.nativeLabel}</span>
        </button>
      )}

      {/* Expandable Voice Command Drawer */}
      {dockOpen && (
        <div
          role="dialog"
          aria-label="MedBridge Voice Assistant"
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            width: 'min(480px, calc(100vw - 24px))',
            maxHeight: 'calc(100vh - 90px)',
            background: 'var(--surface)',
            border: '1.5px solid var(--border)',
            borderRadius: 22,
            boxShadow: '0 24px 64px rgba(12,18,32,0.28)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div style={{
            padding: '16px 20px',
            background: 'linear-gradient(135deg, #00381F, #187E5F)',
            color: '#fff',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>MedBridge Voice Hub</div>
              <div style={{ fontSize: 12, opacity: 0.85 }}>Speak naturally to navigate, triage, book, or reschedule</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={() => setTtsEnabled(!ttsEnabled)}
                title={ttsEnabled ? 'Mute voice readback' : 'Enable voice readback'}
                style={{ color: '#fff', padding: 6, borderRadius: 8, background: 'rgba(255,255,255,0.14)' }}
              >
                {ttsEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
              </button>
              <button
                type="button"
                onClick={() => setDockOpen(false)}
                aria-label="Close voice assistant"
                style={{ color: '#fff', padding: 6, borderRadius: 8, background: 'rgba(255,255,255,0.14)' }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Body */}
          <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <VoiceCaptureBar
              compact
              contextMode="navigation"
              value={transcript}
              onChange={setTranscript}
              disabled={processing}
              submitLabel={processing ? 'Routing…' : 'Understand & Act'}
              onSubmit={runIntent}
              placeholder="Say e.g. 'Book a dermatologist tomorrow' or 'Show my prescriptions'…"
            />

            {/* Quick Voice Command Chips */}
            {!intentResult && !processing && (
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.6px', color: 'var(--ink-3)', marginBottom: 8 }}>
                  Try saying or tapping
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {SAMPLE_COMMANDS.map(cmd => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => { setTranscript(cmd); runIntent(cmd); }}
                      style={{
                        fontSize: 12,
                        padding: '6px 11px',
                        borderRadius: 99,
                        border: '1px solid var(--border)',
                        background: 'var(--surface-2)',
                        color: 'var(--ink-2)',
                      }}
                    >
                      “{cmd}”
                    </button>
                  ))}
                </div>
              </div>
            )}

            {actionErr && (
              <div style={{ padding: 12, borderRadius: 10, background: 'var(--red-soft)', color: 'var(--red)', fontSize: 13, display: 'flex', gap: 8, alignItems: 'center' }}>
                <AlertTriangle size={16} />
                <span>{actionErr}</span>
              </div>
            )}

            {actionMsg && (
              <div style={{ padding: 14, borderRadius: 12, background: 'var(--emerald-soft)', border: '1px solid #a7f3d0', color: 'var(--emerald)', fontSize: 13.5, fontWeight: 600 }}>
                <CheckCircle size={16} style={{ display: 'inline', marginRight: 6, verticalAlign: 'text-bottom' }} />
                {actionMsg}
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => { navigate('/telemedicine'); setDockOpen(false); }}
                  >
                    Open Appointments <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Booking Confirmation Card */}
            {intentResult?.intent === 'BOOK_APPOINTMENT' && !actionMsg && (
              <div style={{ padding: 14, borderRadius: 14, background: 'var(--surface-2)', border: '1.5px solid var(--teal)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--teal)', marginBottom: 4 }}>
                  Confirm Appointment Booking
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--ink-2)', marginBottom: 12 }}>
                  {intentResult.spoken_reply}
                </div>

                {(intentResult.matched_doctors || []).length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label style={{ fontSize: 12, fontWeight: 600 }}>Select Available Doctor (Real Registry)</label>
                    <select
                      className="form-input"
                      value={selectedDoctorId}
                      onChange={e => {
                        const nextId = e.target.value;
                        setSelectedDoctorId(nextId);
                        const d = intentResult.matched_doctors.find(x => x.id === nextId);
                        if (d?.available_slots?.length) setSelectedSlot(d.available_slots[0]);
                      }}
                    >
                      {intentResult.matched_doctors.map(d => (
                        <option key={d.id} value={d.id}>
                          {d.name} · {d.specialty} ({d.fee || 'Free'}) {d.online ? '• Online' : ''}
                        </option>
                      ))}
                    </select>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>Date</label>
                        <input
                          className="form-input"
                          value={selectedDate}
                          onChange={e => setSelectedDate(e.target.value)}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: 12, fontWeight: 600 }}>Open Slot</label>
                        <select
                          className="form-input"
                          value={selectedSlot}
                          onChange={e => setSelectedSlot(e.target.value)}
                        >
                          {slotOptions.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={bookingBusy}
                        onClick={confirmBookAppointment}
                        style={{ flex: 1 }}
                      >
                        <Calendar size={14} /> {bookingBusy ? 'Booking…' : 'Confirm & Book'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => { navigate('/telemedicine'); setDockOpen(false); }}
                      >
                        Browse All
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => { navigate('/telemedicine'); setDockOpen(false); }}>
                      Check All Doctors
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => { navigate('/care-chain'); setDockOpen(false); }}>
                      Nearby Hospitals
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Reschedule Confirmation Card */}
            {intentResult?.intent === 'RESCHEDULE_APPOINTMENT' && !actionMsg && (
              <div style={{ padding: 14, borderRadius: 14, background: 'var(--surface-2)', border: '1.5px solid var(--teal)' }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--teal)', marginBottom: 4 }}>
                  Confirm Appointment Reschedule
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--ink-2)', marginBottom: 10 }}>{intentResult.spoken_reply}</div>
                {intentResult.proposed_reschedule ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>
                      Current: <strong>{intentResult.proposed_reschedule.current_date}</strong> at <strong>{intentResult.proposed_reschedule.current_time}</strong>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <input className="form-input" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} placeholder="New date" />
                      <input className="form-input" value={selectedSlot} onChange={e => setSelectedSlot(e.target.value)} placeholder="e.g. 4:00 PM" />
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" disabled={bookingBusy} onClick={confirmReschedule}>
                      <RefreshCw size={14} /> {bookingBusy ? 'Updating…' : 'Confirm Reschedule'}
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => { navigate('/telemedicine'); setDockOpen(false); }}>
                    Book an Appointment
                  </button>
                )}
              </div>
            )}

            {/* Cancel Confirmation Card */}
            {intentResult?.intent === 'CANCEL_APPOINTMENT' && !actionMsg && (
              <div style={{ padding: 14, borderRadius: 14, background: 'var(--red-soft)', border: '1.5px solid #fecaca' }}>
                <div style={{ fontSize: 13.5, color: 'var(--red)', fontWeight: 600, marginBottom: 10 }}>
                  {intentResult.spoken_reply}
                </div>
                {intentResult.active_booking && (
                  <button type="button" className="btn btn-primary btn-sm" style={{ background: '#dc2626' }} disabled={bookingBusy} onClick={confirmCancel}>
                    {bookingBusy ? 'Cancelling…' : 'Confirm Cancellation'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
