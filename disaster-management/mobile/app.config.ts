import type { ExpoConfig } from 'expo/config';

/**
 * Secrets/keys come from the environment (see .env.example), never from git.
 * FCM needs a development build (Expo Go cannot receive FCM pushes): set
 * GOOGLE_SERVICES_JSON to the path of google-services.json from Firebase.
 */
const config: ExpoConfig = {
  name: 'Disaster Response',
  slug: 'disaster-response-poc',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  ios: {
    supportsTablet: false,
    bundleIdentifier: 'com.hackathon.disasterresponse',
    infoPlist: {
      NSLocationWhenInUseUsageDescription: 'Your location is shared with the disaster authority and rescue teams during an emergency.',
      NSLocationAlwaysAndWhenInUseUsageDescription: 'Background location lets rescue teams find you during an emergency.',
      UIBackgroundModes: ['location'],
    },
  },
  android: {
    package: 'com.hackathon.disasterresponse',
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION', 'POST_NOTIFICATIONS', 'VIBRATE'],
    ...(process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}),
  },
  plugins: [
    ['expo-location', {
      locationAlwaysAndWhenInUsePermission: 'Background location lets rescue teams find you during an emergency.',
      isAndroidBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
    }],
    ['expo-notifications', { defaultChannel: 'alerts' }],
    ['react-native-maps', {
      androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY || '',
      iosGoogleMapsApiKey: process.env.GOOGLE_MAPS_IOS_API_KEY || '',
    }],
  ],
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL || 'http://192.168.1.10:4000',
  },
};

export default config;
