/** Platform text-to-speech for English and Tamil alerts. */
import * as Speech from 'expo-speech';

export type VoiceLang = 'en' | 'ta' | 'both';
const spoken = new Set<string>();

function say(text: string, language: string) {
  return new Promise<void>((resolve) => {
    Speech.speak(text, { language, rate: 0.95, onDone: () => resolve(), onError: () => resolve(), onStopped: () => resolve() });
  });
}

export async function speakAlert(voice: { en: string; ta: string }, lang: VoiceLang) {
  Speech.stop();
  if (lang !== 'ta') await say(voice.en, 'en-IN');
  if (lang !== 'en') await say(voice.ta, 'ta-IN');
}

/** Speak a given alert only once even if it arrives via both socket and FCM. */
export function speakOnce(id: string, voice: { en: string; ta: string }, lang: VoiceLang) {
  if (spoken.has(id)) return;
  spoken.add(id);
  void speakAlert(voice, lang);
}
