export type AudioEncoding = "MP3" | "LINEAR16" | "OGG_OPUS";

export const GOOGLE_TTS_CONFIG = {
  DEMO_URL: "https://cloud.google.com/text-to-speech",
  CLOUD_TTS_PAGE: "https://cloud.google.com/text-to-speech",
  DEMO_PAGE: "https://cloud.google.com/text-to-speech",
  SYNTHESIZE_ENDPOINT: "https://texttospeech.googleapis.com/v1beta1/text:synthesize",
  SYNTHESIZE_URL: "https://texttospeech.googleapis.com/v1beta1/text:synthesize",
  DEFAULT_MODEL: "gemini-3.1-flash-tts-preview",
  GEMINI_TTS_MODEL: "gemini-3.1-flash-tts-preview",
  DEFAULT_VOICE: "Achernar",
  DEFAULT_LANGUAGE: "ar-EG",
  TIMEOUT_MS: 60000,
  PAGE_LOAD_TIMEOUT_MS: 45000,
  IDLE_SESSION_TIMEOUT_MS: 300000,
};
