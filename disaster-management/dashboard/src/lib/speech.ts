/** Browser text-to-speech for English and Tamil alerts (Web Speech API). */
export type VoiceLang = 'en' | 'ta' | 'both';

function speakOne(text: string, lang: string): Promise<void> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    if (voice) u.voice = voice;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

export async function speakAlert(voice: { en: string; ta: string }, lang: VoiceLang) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  if (lang !== 'ta') await speakOne(voice.en, 'en-IN');
  if (lang !== 'en') await speakOne(voice.ta, 'ta-IN');
}

export const hasTamilVoice = () => 'speechSynthesis' in window && speechSynthesis.getVoices().some((v) => v.lang.toLowerCase().startsWith('ta'));
