import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';
import { getVoiceStatus } from '../services/voiceService';
import { speakText, stopSpeaking } from '../utils/languages';

const VoiceContext = createContext(null);

export function VoiceProvider({ children }) {
  const { user } = useAuth();
  const [language, setLanguageState] = useState(() => {
    try {
      return window.localStorage.getItem('medbridge_voice_lang') || 'en-IN';
    } catch {
      return 'en-IN';
    }
  });
  const [ttsEnabled, setTtsEnabledState] = useState(true);
  const [voiceStatus, setVoiceStatus] = useState({
    wispr_flow_api_configured: false,
    groq_whisper_configured: false,
    llm_configured: false,
    active_server_stt: 'none',
    wispr_flow_os_dictation_ready: true,
  });
  const [dockOpen, setDockOpen] = useState(false);
  const [pendingSymptomText, setPendingSymptomText] = useState('');
  const [pendingCompanionQuery, setPendingCompanionQuery] = useState('');

  // Load user's saved preferred language & TTS setting from Supabase
  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('user_settings')
      .select('preferred_language, voice_tts_enabled')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.preferred_language) setLanguageState(data.preferred_language);
        if (typeof data?.voice_tts_enabled === 'boolean') setTtsEnabledState(data.voice_tts_enabled);
      })
      .catch(() => {});

    getVoiceStatus()
      .then(status => setVoiceStatus(status))
      .catch(() => {});
  }, [user?.id]);

  // Global keyboard shortcut: Alt+V opens the Voice Command Hub
  useEffect(() => {
    if (!user) return;
    const onKey = e => {
      if (e.altKey && (e.key === 'v' || e.key === 'V')) {
        e.preventDefault();
        setDockOpen(open => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [user]);

  const setLanguage = useCallback(async (nextLang) => {
    setLanguageState(nextLang);
    try { window.localStorage.setItem('medbridge_voice_lang', nextLang); } catch {}
    if (user?.id) {
      await supabase.from('user_settings').upsert(
        { user_id: user.id, preferred_language: nextLang, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' }
      ).catch(() => {});
    }
  }, [user?.id]);

  const setTtsEnabled = useCallback(async (enabled) => {
    setTtsEnabledState(enabled);
    if (!enabled) stopSpeaking();
    if (user?.id) {
      await supabase.from('user_settings').upsert(
        { user_id: user.id, voice_tts_enabled: enabled, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' }
      ).catch(() => {});
    }
  }, [user?.id]);

  const speak = useCallback((text) => {
    speakText(text, language, ttsEnabled);
  }, [language, ttsEnabled]);

  return (
    <VoiceContext.Provider
      value={{
        language,
        setLanguage,
        ttsEnabled,
        setTtsEnabled,
        voiceStatus,
        dockOpen,
        setDockOpen,
        pendingSymptomText,
        setPendingSymptomText,
        pendingCompanionQuery,
        setPendingCompanionQuery,
        speak,
        stopSpeaking,
      }}
    >
      {children}
    </VoiceContext.Provider>
  );
}

export function useVoice() {
  return useContext(VoiceContext);
}
