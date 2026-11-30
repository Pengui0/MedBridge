/**
 * MedBridge Voice Service
 * - Captures 16kHz mono 16-bit PCM WAV audio for Wispr Flow REST API / Groq Whisper
 * - Provides Web Speech API streaming recognition wrapper with error classification
 * - Calls MedBridge backend /api/voice/* endpoints cleanly
 */
import { apiFetch } from '../config/api.js';

export function isWebSpeechSupported() {
  return typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
}

/**
 * Downsample Float32 PCM buffer to 16kHz mono 16-bit PCM WAV and return base64.
 */
export function encodeWav16kBase64(samples, inputSampleRate) {
  const targetRate = 16000;
  let resampled = samples;
  if (inputSampleRate !== targetRate && inputSampleRate > 0) {
    const ratio = inputSampleRate / targetRate;
    const newLength = Math.max(1, Math.round(samples.length / ratio));
    resampled = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const idx = Math.min(samples.length - 1, Math.floor(i * ratio));
      resampled[i] = samples[idx];
    }
  }

  const buffer = new ArrayBuffer(44 + resampled.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + resampled.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format
  view.setUint16(22, 1, true);  // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);  // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, resampled.length * 2, true);

  let offset = 44;
  for (let i = 0; i < resampled.length; i++) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Lightweight microphone recorder that produces 16kHz mono PCM WAV base64.
 */
export class WavAudioRecorder {
  constructor() {
    this.stream = null;
    this.audioCtx = null;
    this.processor = null;
    this.source = null;
    this.chunks = [];
    this.sampleRate = 48000;
  }

  async start(onLevel) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture is not supported in this browser.');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new AudioCtx();
    this.sampleRate = this.audioCtx.sampleRate || 48000;
    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    this.chunks = [];

    this.processor.onaudioprocess = e => {
      const data = e.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(data));
      if (onLevel) {
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
        onLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
      }
    };

    this.source.connect(this.processor);
    this.processor.connect(this.audioCtx.destination);
  }

  async stop() {
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
      this.stream?.getTracks().forEach(t => t.stop());
      await this.audioCtx?.close();
    } catch {}

    const totalLen = this.chunks.reduce((acc, c) => acc + c.length, 0);
    if (totalLen === 0) return null;
    const merged = new Float32Array(totalLen);
    let offset = 0;
    for (const chunk of this.chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    return encodeWav16kBase64(merged, this.sampleRate);
  }
}

export function classifySpeechError(errCode) {
  switch (errCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was blocked. Allow mic access or switch to Wispr Flow OS Dictation / typing.';
    case 'no-speech':
      return 'No speech was detected. Please speak closer to the mic or type/dictate directly.';
    case 'audio-capture':
      return 'No microphone was found on this device. You can still type or use Wispr Flow OS Dictation.';
    case 'network':
      return 'Speech recognition network error. Check your connection or try again.';
    default:
      return 'Could not clearly capture speech. You can retry or edit the text below.';
  }
}

export async function getVoiceStatus() {
  const res = await apiFetch('/api/voice/status');
  if (!res.ok) throw new Error('Failed to fetch voice engine status');
  return res.json();
}

export async function transcribeAudio({ audioBase64, language, contextMode, customTerms = [] }) {
  const res = await apiFetch('/api/voice/transcribe', {
    method: 'POST',
    body: JSON.stringify({
      audio_base64: audioBase64,
      language,
      context_mode: contextMode,
      custom_terms: customTerms,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data.detail === 'object' ? data.detail.message : data.detail;
    const err = new Error(msg || 'Server transcription unavailable');
    err.code = typeof data.detail === 'object' ? data.detail.code : 'STT_ERROR';
    throw err;
  }
  return data;
}

export async function parseVoiceIntent({ transcript, language, currentRoute, doctorsSnapshot, bookingsSnapshot }) {
  const res = await apiFetch('/api/voice/intent', {
    method: 'POST',
    body: JSON.stringify({
      transcript,
      language,
      current_route: currentRoute,
      doctors_snapshot: doctorsSnapshot,
      bookings_snapshot: bookingsSnapshot,
    }),
  });
  if (!res.ok) throw new Error('Intent parsing failed');
  return res.json();
}

export async function extractVoiceOnboarding({ transcript, language, existingProfile = {} }) {
  const res = await apiFetch('/api/voice/extract-onboarding', {
    method: 'POST',
    body: JSON.stringify({ transcript, language, existing_profile: existingProfile }),
  });
  if (!res.ok) throw new Error('Could not extract profile details');
  return res.json();
}

export async function submitVoiceSymptomIntake({
  transcript,
  language,
  conversationHistory = [],
  currentStructuredIntake = {},
  patientProfile = {},
}) {
  const res = await apiFetch('/api/voice/symptom-intake', {
    method: 'POST',
    body: JSON.stringify({
      transcript,
      language,
      conversation_history: conversationHistory,
      current_structured_intake: currentStructuredIntake,
      patient_profile: patientProfile,
    }),
  });
  if (!res.ok) throw new Error('Symptom intake extraction failed');
  return res.json();
}

export async function draftConsultationNotes({ dictation, language, patientName, chiefComplaint = '' }) {
  const res = await apiFetch('/api/voice/consult-notes', {
    method: 'POST',
    body: JSON.stringify({
      dictation,
      language,
      patient_name: patientName,
      chief_complaint: chiefComplaint,
    }),
  });
  if (!res.ok) throw new Error('Could not draft consultation notes');
  return res.json();
}

export async function rescheduleBooking({ bookingId, newDate, newTime }) {
  const res = await apiFetch('/api/voice/reschedule', {
    method: 'POST',
    body: JSON.stringify({ booking_id: bookingId, new_date: newDate, new_time: newTime }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || 'Could not reschedule appointment');
  return data;
}
