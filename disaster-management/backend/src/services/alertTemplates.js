'use strict';
/**
 * English + Tamil alert text used for push notifications and on-device
 * text-to-speech. ASSUMPTION: the Tamil strings were written for this POC and
 * should be reviewed by a native speaker before any real deployment.
 */
const { tamilLevel } = require('./severity');

const km = (n) => (Math.round(n * 10) / 10).toString();

function earthquakeAlert({ magnitude, severity, label }) {
  const ta = tamilLevel(severity);
  return {
    title: `Earthquake ${severity}: M${magnitude.toFixed(1)}`,
    body: `${label}. Move to the nearest safe zone and keep your phone location on.`,
    voice: {
      en: `Earthquake alert. Magnitude ${magnitude.toFixed(1)}. Severity ${severity}. Move to the nearest safe zone and stay away from buildings.`,
      ta: `நிலநடுக்க எச்சரிக்கை. ரிக்டர் அளவு ${magnitude.toFixed(1)}. தீவிரம் ${ta}. அருகிலுள்ள பாதுகாப்பான இடத்திற்குச் செல்லுங்கள். கட்டடங்களிலிருந்து விலகி இருங்கள்.`,
    },
  };
}

function customAlert({ message, severity }) {
  return {
    title: `Authority alert (${severity})`,
    body: message,
    voice: {
      en: `Message from the disaster authority. ${message}`,
      // Free-text messages are not machine translated; Tamil voice gives a fixed instruction.
      ta: 'பேரிடர் மேலாண்மை அதிகாரிகளிடமிருந்து அவசர செய்தி. உங்கள் தொலைபேசியில் அறிவிப்பைப் பாருங்கள்.',
    },
  };
}

function insideDanger({ safeZone }) {
  const en = safeZone
    ? `Warning. You are inside a danger zone. Move to ${safeZone.name}, ${km(safeZone.distanceKm)} kilometres away.`
    : 'Warning. You are inside a danger zone. Move to open ground away from buildings.';
  const ta = safeZone
    ? `எச்சரிக்கை. நீங்கள் ஆபத்தான பகுதியில் இருக்கிறீர்கள். ${km(safeZone.distanceKm)} கிலோமீட்டர் தொலைவில் உள்ள ${safeZone.name} பாதுகாப்பு மையத்திற்குச் செல்லுங்கள்.`
    : 'எச்சரிக்கை. நீங்கள் ஆபத்தான பகுதியில் இருக்கிறீர்கள். கட்டடங்களிலிருந்து விலகி திறந்த வெளிக்குச் செல்லுங்கள்.';
  return { en, ta };
}

function approachingDanger({ distanceKm }) {
  return {
    en: `Caution. You are approaching a danger zone, ${km(distanceKm)} kilometres away. Do not travel further towards it.`,
    ta: `கவனம். நீங்கள் ஆபத்தான பகுதியை நெருங்குகிறீர்கள். அது ${km(distanceKm)} கிலோமீட்டர் தொலைவில் உள்ளது. அந்தத் திசையில் மேலும் பயணிக்க வேண்டாம்.`,
  };
}

function safeZoneNotice({ zoneName, distanceKm }) {
  return {
    en: `You are in ${zoneName}. A danger zone is ${km(distanceKm)} kilometres away. Stay inside the safe zone.`,
    ta: `நீங்கள் ${zoneName} பாதுகாப்பு மையத்தில் இருக்கிறீர்கள். ஆபத்தான பகுதி ${km(distanceKm)} கிலோமீட்டர் தொலைவில் உள்ளது. பாதுகாப்பு மையத்திலேயே இருங்கள்.`,
  };
}

function sosReceived() {
  return {
    en: 'Your SOS has been received. A rescue team is being sent to your location.',
    ta: 'உங்கள் அவசர உதவி கோரிக்கை பெறப்பட்டது. மீட்புக் குழு உங்கள் இடத்திற்கு அனுப்பப்படுகிறது.',
  };
}

function callScript({ label, severity, magnitude }) {
  return {
    en: `This is an automated emergency call from the disaster management authority. ${label ? `${label}. ` : ''}Earthquake magnitude ${magnitude.toFixed(1)}, severity ${severity}. Please open the disaster dashboard immediately.`,
    ta: `இது பேரிடர் மேலாண்மை அதிகாரத்தின் தானியங்கி அவசர அழைப்பு. நிலநடுக்கம் ரிக்டர் அளவு ${magnitude.toFixed(1)}, தீவிரம் ${tamilLevel(severity)}. உடனடியாக கண்காணிப்பு தளத்தைத் திறக்கவும்.`,
  };
}

module.exports = { earthquakeAlert, customAlert, insideDanger, approachingDanger, safeZoneNotice, sosReceived, callScript };
