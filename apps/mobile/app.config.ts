import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'Alerta153',
  slug: 'alerta153',
  scheme: 'alerta153',
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'dark',
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-audio', { enableBackgroundPlayback: true }],
    ['expo-notifications', { color: '#c5ed62', defaultChannel: 'emergencias' }],
    ['expo-location', { locationWhenInUsePermission: 'Usamos tu ubicación para despachar emergencias.' }],
    ['expo-local-authentication', { faceIDPermission: 'Usamos Face ID para facilitar el acceso seguro.' }],
  ],
  android: {
    package: 'org.bomberosandahuaylas.alerta153',
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'VIBRATE', 'USE_BIOMETRIC', 'USE_FINGERPRINT'],
  },
  ios: {
    bundleIdentifier: 'org.bomberosandahuaylas.alerta153',
    infoPlist: { NSFaceIDUsageDescription: 'Usamos Face ID para facilitar el acceso seguro.' },
  },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000',
    useLocalPushToken: process.env.EXPO_PUBLIC_USE_LOCAL_PUSH_TOKEN === 'true',
    eas: {
      projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? '937ee7b4-caea-4c45-a98d-f1f6ca1e5796',
    },
  },
};

export default config;
