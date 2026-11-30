/**
 * Multilingual India-First Configuration & Speech Synthesis Helpers.
 * Supports English (India), Hindi, Kannada, Tamil, and Telugu.
 */

export const VOICE_LANGUAGES = [
  {
    code: 'en-IN',
    iso: 'en',
    label: 'English (India)',
    nativeLabel: 'English',
    samplePrompt: 'I need to consult a dermatologist tomorrow',
    symptomSample: 'I have had a throbbing headache and mild fever for two days',
    onboardingSample: 'My name is Asha, 54 years old female, I have high BP and take Amlodipine 5mg, allergic to penicillin',
  },
  {
    code: 'hi-IN',
    iso: 'hi',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    samplePrompt: 'मुझे कल त्वचा के डॉक्टर से मिलना है',
    symptomSample: 'मुझे दो दिन से सिर दर्द और हल्का बुखार है',
    onboardingSample: 'मेरा नाम रमेश है, उम्र 62 साल, मुझे डायबिटीज है और मैं मेटफॉर्मिन लेता हूं',
  },
  {
    code: 'kn-IN',
    iso: 'kn',
    label: 'Kannada',
    nativeLabel: 'ಕನ್ನಡ',
    samplePrompt: 'ನಾಳೆ ಚರ್ಮರೋಗ ತಜ್ಞರನ್ನು ಭೇಟಿ ಮಾಡಬೇಕು',
    symptomSample: 'ನನಗೆ ಎರಡು ದಿನದಿಂದ ತಲೆನೋವು ಮತ್ತು ಸಣ್ಣ ಜ್ವರ ಇದೆ',
    onboardingSample: 'ನನ್ನ ಹೆಸರು ಸುರೇಶ್, ವಯಸ್ಸು 58, ನನಗೆ ಬಿಪಿ ಇದೆ',
  },
  {
    code: 'ta-IN',
    iso: 'ta',
    label: 'Tamil',
    nativeLabel: 'தமிழ்',
    samplePrompt: 'நாளை தோல் மருத்துவரை பார்க்க வேண்டும்',
    symptomSample: 'எனக்கு இரண்டு நாட்களாக தலைவலி மற்றும் லேசான காய்ச்சல் உள்ளது',
    onboardingSample: 'என் பெயர் கவிதா, வயது 45, எனக்கு சர்க்கரை நோய் உள்ளது',
  },
  {
    code: 'te-IN',
    iso: 'te',
    label: 'Telugu',
    nativeLabel: 'తెలుగు',
    samplePrompt: 'రేపు చర్మ వైద్యుడిని కలవాలి',
    symptomSample: 'నాకు రెండు రోజులుగా తలనొప్పి మరియు జ్వరం ఉంది',
    onboardingSample: 'నా పేరు రాజు, వయస్సు 50, నాకు బీపీ ఉంది',
  },
];

export const UI_STRINGS = {
  'en-IN': {
    tapToSpeak: 'Tap to speak',
    listening: 'Listening… speak naturally',
    processing: 'Understanding what you said…',
    heardLabel: 'What MedBridge heard (tap to edit if needed)',
    wisprOsHint: 'Using Wispr Flow app? Click below & press your Wispr Flow hotkey to dictate.',
    confirmBtn: 'Confirm & Continue',
    emergencyTitle: 'Immediate Medical Attention Recommended',
    notDiagnosis: 'Information collection for your doctor — NOT a medical diagnosis.',
    readAloud: 'Voice Readback',
  },
  'hi-IN': {
    tapToSpeak: 'बोलने के लिए टैप करें',
    listening: 'सुन रहे हैं… आराम से बोलें',
    processing: 'आपकी बात समझ रहे हैं…',
    heardLabel: 'MedBridge ने यह सुना (जरूरत हो तो सुधारें)',
    wisprOsHint: 'Wispr Flow ऐप इस्तेमाल कर रहे हैं? नीचे क्लिक करके बोलें।',
    confirmBtn: 'पुष्टि करें और आगे बढ़ें',
    emergencyTitle: 'तुरंत डॉक्टर या आपातकालीन सेवा से संपर्क करें',
    notDiagnosis: 'यह केवल डॉक्टर के लिए जानकारी संग्रह है — यह चिकित्सा निदान नहीं है।',
    readAloud: 'आवाज़ में सुनें',
  },
  'kn-IN': {
    tapToSpeak: 'ಮಾತನಾಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ',
    listening: 'ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದ್ದೇವೆ… ಸಹಜವಾಗಿ ಮಾತನಾಡಿ',
    processing: 'ನಿಮ್ಮ ಮಾತನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತಿದ್ದೇವೆ…',
    heardLabel: 'MedBridge ಕೇಳಿಸಿಕೊಂಡಿದ್ದು (ಬೇಕಾದರೆ ತಿದ್ದುಪಡಿ ಮಾಡಿ)',
    wisprOsHint: 'Wispr Flow ಆ್ಯಪ್ ಬಳಸುತ್ತಿದ್ದೀರಾ? ಕೆಳಗೆ ಕ್ಲಿಕ್ ಮಾಡಿ ಮಾತನಾಡಿ.',
    confirmBtn: 'ದೃಢೀಕರಿಸಿ ಮುಂದುವರಿಸಿ',
    emergencyTitle: 'ತಕ್ಷಣ ವೈದ್ಯಕೀಯ ಸಹಾಯ ಪಡೆಯಿರಿ',
    notDiagnosis: 'ಇದು ವೈದ್ಯರಿಗಾಗಿ ಮಾಹಿತಿ ಸಂಗ್ರಹಣೆ ಮಾತ್ರ — ವೈದ್ಯಕೀಯ ರೋಗನಿರ್ಣಯವಲ್ಲ.',
    readAloud: 'ಧ್ವನಿ ಓದುವಿಕೆ',
  },
  'ta-IN': {
    tapToSpeak: 'பேச தட்டவும்',
    listening: 'கேட்கிறது… இயல்பாக பேசுங்கள்',
    processing: 'நீங்கள் சொன்னதை புரிந்துகொள்கிறது…',
    heardLabel: 'MedBridge கேட்டது (தேவையெனில் திருத்தவும்)',
    wisprOsHint: 'Wispr Flow செயலியைப் பயன்படுத்துகிறீர்களா? கீழே கிளிக் செய்து பேசவும்.',
    confirmBtn: 'உறுதிசெய்து தொடரவும்',
    emergencyTitle: 'உடனடி மருத்துவ உதவி தேவை',
    notDiagnosis: 'மருத்துவருக்கான தகவல் சேகரிப்பு மட்டுமே — இது நோயறிதல் அல்ல.',
    readAloud: 'குரல் வாசிப்பு',
  },
  'te-IN': {
    tapToSpeak: 'మాట్లాడటానికి ట్యాప్ చేయండి',
    listening: 'వింటున్నాము… సహజంగా మాట్లాడండి',
    processing: 'మీ మాటను అర్థం చేసుకుంటున్నాము…',
    heardLabel: 'MedBridge విన్నది (అవసరమైతే సరిదిద్దండి)',
    wisprOsHint: 'Wispr Flow యాప్ వాడుతున్నారా? క్రింద క్లిక్ చేసి మాట్లాడండి.',
    confirmBtn: 'నిర్ధారించి కొనసాగండి',
    emergencyTitle: 'తక్షణ వైద్య సహాయం అవసరం',
    notDiagnosis: 'వైద్యుని కోసం సమాచార సేకరణ మాత్రమే — ఇది రోగనిర్ధారణ కాదు.',
    readAloud: 'వాయిస్ రీడ్‌బ్యాక్',
  },
};

export function getLanguageMeta(code) {
  return VOICE_LANGUAGES.find(l => l.code === code) || VOICE_LANGUAGES[0];
}

export function getUiStrings(code) {
  return UI_STRINGS[code] || UI_STRINGS['en-IN'];
}

export function speakText(text, langCode = 'en-IN', enabled = true) {
  if (!enabled || !text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 600));
    utterance.lang = langCode;
    utterance.rate = 0.96;
    const voices = window.speechSynthesis.getVoices() || [];
    const iso = langCode.split('-')[0].toLowerCase();
    const exact = voices.find(v => v.lang.toLowerCase() === langCode.toLowerCase());
    const partial = voices.find(v => v.lang.toLowerCase().startsWith(iso));
    if (exact || partial) {
      utterance.voice = exact || partial;
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    // Non-fatal if browser TTS is unavailable
  }
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
}
