/**
 * VoiceCaptureBar — Core 5-state accessible voice input widget.
 * Supports:
 *   1. Live Browser Speech Recognition + 16kHz WAV capture (for Wispr Flow API / Groq Whisper)
 *   2. Wispr Flow OS Dictation Mode (zero-click pause-to-submit focus box for system-wide Wispr Flow hotkey)
 *   3. Editable confirmation of captured speech + clear error recovery
 */
import { useState, useRef, useEffect } from 'react';
import { Mic, Square, Keyboard, Sparkles, Check, RotateCcw, AlertCircle } from 'lucide-react';
import { useVoice } from '../context/VoiceContext';
import { VOICE_LANGUAGES, getUiStrings } from '../utils/languages';
import {
  WavAudioRecorder,
  classifySpeechError,
  isWebSpeechSupported,
  transcribeAudio,
} from '../services/voiceService';

export default function VoiceCaptureBar({
  contextMode = 'general',
  placeholder = 'Speak naturally or dictate with Wispr Flow…',
  submitLabel,
  onSubmit,
  disabled = false,
  autoFocusDictation = false,
  compact = false,
  customTerms = [],
  value,
  onChange,
}) {
  const { language, setLanguage, voiceStatus } = useVoice();
  const ui = getUiStrings(language);

  const [internalText, setInternalText] = useState('');
  const text = value !== undefined ? value : internalText;
  const setText = val => {
    if (onChange) onChange(val);
    else setInternalText(val);
  };

  const [mode, setMode] = useState('voice'); // 'voice' | 'wispr_os'
  const [status, setStatus] = useState('idle'); // 'idle' | 'listening' | 'processing' | 'error'
  const [interim, setInterim] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [providerBadge, setProviderBadge] = useState('');
  const [autoSubmitOnPause, setAutoSubmitOnPause] = useState(false);

  const recorderRef = useRef(null);
  const recogRef = useRef(null);
  const dictationInputRef = useRef(null);
  const pauseTimerRef = useRef(null);
  const finalSpeechRef = useRef('');

  useEffect(() => {
    if (mode === 'wispr_os' || autoFocusDictation) {
      dictationInputRef.current?.focus();
    }
  }, [mode, autoFocusDictation]);

  useEffect(() => {
    return () => {
      clearTimeout(pauseTimerRef.current);
      try { recogRef.current?.stop(); } catch {}
    };
  }, []);

  // Auto-submit after 1.8s pause when Wispr Flow OS Dictation auto-submit is enabled
  function handleDictationChange(nextVal) {
    setText(nextVal);
    setProviderBadge('Wispr Flow OS / Text');
    if (mode === 'wispr_os' && autoSubmitOnPause && nextVal.trim().length > 3) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = setTimeout(() => {
        onSubmit?.(nextVal.trim(), { provider: 'wispr_flow_os', language });
      }, 1800);
    }
  }

  async function startListening() {
    if (disabled || status === 'listening') return;
    setErrorMsg('');
    setInterim('');
    finalSpeechRef.current = '';
    setStatus('listening');

    // Start Web Speech API for live interim captions
    if (isWebSpeechSupported()) {
      try {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        const recog = new SR();
        recog.lang = language;
        recog.interimResults = true;
        recog.continuous = true;

        recog.onresult = event => {
          let interimText = '';
          let finalChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            if (res.isFinal) finalChunk += res[0].transcript + ' ';
            else interimText += res[0].transcript;
          }
          if (finalChunk.trim()) {
            finalSpeechRef.current = `${finalSpeechRef.current} ${finalChunk}`.trim();
            setText(prev => {
              const base = typeof prev === 'string' ? prev : text;
              return `${base ? base + ' ' : ''}${finalChunk.trim()}`.trim();
            });
            setProviderBadge('Live Browser Speech');
          }
          setInterim(interimText);
        };

        recog.onerror = e => {
          if (e.error !== 'aborted') {
            // Only show error if server STT also isn't recording
            if (!recorderRef.current) {
              setErrorMsg(classifySpeechError(e.error));
              setStatus('error');
            }
          }
        };

        recog.onend = () => {
          setInterim('');
        };

        recogRef.current = recog;
        recog.start();
      } catch {}
    }

    // Start 16kHz WAV recording when server STT (Wispr Flow API or Groq Whisper) is available,
    // or for live mic audio level visualization
    try {
      const rec = new WavAudioRecorder();
      await rec.start(lvl => setAudioLevel(lvl));
      recorderRef.current = rec;
    } catch (err) {
      if (!isWebSpeechSupported()) {
        setErrorMsg(err.message || 'Microphone access failed. Switch to Wispr Flow OS Dictation.');
        setStatus('error');
      }
    }
  }

  async function stopListening() {
    if (status !== 'listening') return;
    setStatus('processing');
    setAudioLevel(0);
    setInterim('');

    try { recogRef.current?.stop(); } catch {}

    let wavB64 = null;
    if (recorderRef.current) {
      wavB64 = await recorderRef.current.stop();
      recorderRef.current = null;
    }

    const hasServerStt = voiceStatus?.active_server_stt && voiceStatus.active_server_stt !== 'none';
    if (wavB64 && hasServerStt) {
      try {
        const res = await transcribeAudio({
          audioBase64: wavB64,
          language,
          contextMode,
          customTerms,
        });
        if (res?.text) {
          setText(res.text);
          setProviderBadge(res.provider === 'wispr_flow_api' ? 'Wispr Flow API' : 'Groq Whisper');
          setStatus('idle');
          return;
        }
      } catch (err) {
        // If Web Speech already captured usable text, keep it silently; otherwise surface honest recovery message
        if (!finalSpeechRef.current && !text.trim()) {
          setErrorMsg(err.message || 'Transcription failed. Please try again or dictate/type directly.');
          setStatus('error');
          return;
        }
      }
    }

    if (!finalSpeechRef.current && !text.trim() && !isWebSpeechSupported()) {
      setErrorMsg('Live browser speech is unsupported here. Use Wispr Flow OS Dictation or type below.');
      setStatus('error');
      return;
    }

    setStatus('idle');
  }

  function handleConfirmSubmit(e) {
    e?.preventDefault?.();
    clearTimeout(pauseTimerRef.current);
    const cleaned = text.trim();
    if (!cleaned || disabled) return;
    onSubmit?.(cleaned, { provider: providerBadge || 'voice', language });
  }

  const bars = [0.35, 0.7, 1.0, 0.65, 0.4];

  return (
    <div style={{
      background: 'var(--surface)',
      border: status === 'listening' ? '2px solid var(--teal)' : '1.5px solid var(--border)',
      borderRadius: 18,
      padding: compact ? 14 : 20,
      boxShadow: status === 'listening' ? '0 0 0 5px rgba(24,126,95,0.12)' : 'var(--shadow-xs)',
      transition: 'all .2s var(--ease)',
    }}>
      {/* Top Bar: Language + Input Mode */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.8px', color: 'var(--teal)' }}>
            Active Language
          </span>
          <select
            aria-label="Voice input language"
            value={language}
            onChange={e => setLanguage(e.target.value)}
            style={{
              padding: '5px 10px',
              borderRadius: 99,
              border: '1px solid var(--border)',
              background: 'var(--surface-2)',
              color: 'var(--ink-1)',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {VOICE_LANGUAGES.map(l => (
              <option key={l.code} value={l.code}>{l.nativeLabel} ({l.label})</option>
            ))}
          </select>
          {providerBadge && (
            <span className="badge badge-teal" style={{ fontSize: 11 }}>
              {providerBadge}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            onClick={() => setMode('voice')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '5px 11px', borderRadius: 99, fontSize: 12, fontWeight: 600,
              border: mode === 'voice' ? '1.5px solid var(--teal)' : '1px solid var(--border)',
              background: mode === 'voice' ? 'var(--teal-soft)' : 'var(--surface-2)',
              color: mode === 'voice' ? 'var(--teal-dark)' : 'var(--ink-3)',
            }}
          >
            <Mic size={13} /> Mic
          </button>
          <button
            type="button"
            onClick={() => setMode('wispr_os')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '5px 11px', borderRadius: 99, fontSize: 12, fontWeight: 600,
              border: mode === 'wispr_os' ? '1.5px solid var(--teal)' : '1px solid var(--border)',
              background: mode === 'wispr_os' ? 'var(--teal-soft)' : 'var(--surface-2)',
              color: mode === 'wispr_os' ? 'var(--teal-dark)' : 'var(--ink-3)',
            }}
          >
            <Sparkles size={13} /> Wispr Flow OS
          </button>
        </div>
      </div>

      {/* Primary Mic Interaction Area */}
      {mode === 'voice' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={disabled || status === 'processing'}
            onClick={status === 'listening' ? stopListening : startListening}
            aria-label={status === 'listening' ? 'Stop listening' : 'Start speaking'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: compact ? '11px 18px' : '14px 24px',
              borderRadius: 999,
              fontWeight: 700,
              fontSize: compact ? 14 : 15,
              background: status === 'listening' ? '#dc2626' : 'var(--teal)',
              color: '#fff',
              boxShadow: status === 'listening'
                ? '0 0 0 6px rgba(220,38,38,0.18)'
                : '0 6px 20px rgba(24,126,95,0.28)',
              transition: 'all .2s',
              cursor: 'pointer',
            }}
          >
            {status === 'listening' ? <Square size={17} fill="white" /> : <Mic size={18} />}
            {status === 'listening'
              ? 'Stop & Process'
              : status === 'processing'
              ? ui.processing
              : ui.tapToSpeak}
          </button>

          {/* Meaningful Waveform Level Meter */}
          {status === 'listening' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 160 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 28 }}>
                {bars.map((mult, idx) => (
                  <div
                    key={idx}
                    style={{
                      width: 4,
                      height: `${Math.max(6, Math.round((0.25 + audioLevel * mult) * 26))}px`,
                      borderRadius: 4,
                      background: 'var(--teal)',
                      transition: 'height 90ms linear',
                    }}
                  />
                ))}
              </div>
              <span style={{ fontSize: 13, color: 'var(--teal)', fontWeight: 600 }}>
                {interim ? `"${interim}"` : ui.listening}
              </span>
            </div>
          )}

          {status === 'processing' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--ink-2)' }}>
              <div className="spinner" style={{ width: 18, height: 18 }} />
              <span>{ui.processing}</span>
            </div>
          )}

          {status === 'idle' && (
            <div style={{ fontSize: 12.5, color: 'var(--ink-3)', flex: 1 }}>
              {voiceStatus?.wispr_flow_api_configured
                ? 'Wispr Flow API + Live Speech active'
                : voiceStatus?.groq_whisper_configured
                ? 'Groq Whisper + Live Speech active (Wispr Flow OS ready)'
                : 'Live Browser Speech + Wispr Flow OS Dictation ready'}
            </div>
          )}
        </div>
      )}

      {/* Wispr Flow OS Dictation Banner */}
      {mode === 'wispr_os' && (
        <div style={{
          padding: '10px 14px',
          borderRadius: 10,
          background: 'var(--teal-soft)',
          border: '1px solid var(--teal-mid)',
          marginBottom: 12,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}>
          <div style={{ fontSize: 12.5, color: 'var(--teal-dark)', fontWeight: 500 }}>
            <Keyboard size={14} style={{ display: 'inline', marginRight: 6, verticalAlign: 'text-bottom' }} />
            {ui.wisprOsHint}
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--teal-dark)', cursor: 'pointer', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={autoSubmitOnPause}
              onChange={e => setAutoSubmitOnPause(e.target.checked)}
            />
            Auto-submit on pause (1.8s)
          </label>
        </div>
      )}

      {/* Error Recovery Banner */}
      {status === 'error' && errorMsg && (
        <div style={{
          padding: '10px 14px',
          borderRadius: 10,
          background: 'var(--amber-soft)',
          border: '1px solid #fde68a',
          color: '#92400e',
          fontSize: 13,
          marginBottom: 12,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={startListening}>
              <RotateCcw size={13} /> Retry
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setStatus('idle'); setMode('wispr_os'); }}>
              Use Wispr OS / Type
            </button>
          </div>
        </div>
      )}

      {/* Editable Transcript Confirmation Box */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-3)' }}>
            {ui.heardLabel}
          </label>
          {text && (
            <button
              type="button"
              onClick={() => setText('')}
              style={{ fontSize: 12, color: 'var(--ink-3)', textDecoration: 'underline' }}
            >
              Clear
            </button>
          )}
        </div>
        <textarea
          ref={dictationInputRef}
          className="form-input"
          rows={compact ? 2 : 3}
          value={text}
          disabled={disabled}
          onChange={e => handleDictationChange(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && onSubmit) {
              e.preventDefault();
              handleConfirmSubmit(e);
            }
          }}
          placeholder={placeholder}
          style={{ width: '100%', resize: 'vertical', marginBottom: onSubmit ? 10 : 0 }}
        />
        {onSubmit && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={disabled || status === 'listening' || status === 'processing' || !text.trim()}
              onClick={handleConfirmSubmit}
            >
              <Check size={15} /> {submitLabel || ui.confirmBtn}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
