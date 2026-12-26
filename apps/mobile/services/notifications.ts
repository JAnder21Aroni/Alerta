import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
export async function registerForEmergencyNotifications(): Promise<string> {
  const current = await Notifications.getPermissionsAsync();
  const permission = current.granted ? current : await Notifications.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Activa las notificaciones para recibir alertas críticas.');
  try {
    await Notifications.setNotificationChannelAsync('emergencias', {
      name: 'Emergencias', importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 500, 200, 500, 200, 700], sound: 'default', enableVibrate: true,
    });
  } catch (error) {
    console.warn('No se pudo configurar el canal Android; se continuará con el canal predeterminado.', error);
  }
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  const useLocalToken = __DEV__ || Constants.expoConfig?.extra?.useLocalPushToken === true;
  if (useLocalToken) {
    const key = 'alerta153.localPushToken';
    const existing = await AsyncStorage.getItem(key);
    if (existing) return existing;
    const localToken = `ExponentPushToken[local-${Date.now()}-${Math.random().toString(36).slice(2)}]`;
    await AsyncStorage.setItem(key, localToken);
    return localToken;
  }
  const result = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  return result.data;
}

function writeText(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
}

function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

async function buildSiren(): Promise<string> {
  const uri = `${FileSystem.cacheDirectory}alerta153-siren.wav`;
  if ((await FileSystem.getInfoAsync(uri)).exists) return uri;
  const sampleRate = 16000;
  const frameCount = sampleRate * 2;
  const bytes = new Uint8Array(44 + frameCount * 2);
  const view = new DataView(bytes.buffer);
  writeText(view, 0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  writeText(view, 8, 'WAVE');
  writeText(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(view, 36, 'data');
  view.setUint32(40, frameCount * 2, true);
  for (let frame = 0; frame < frameCount; frame += 1) {
    const seconds = frame / sampleRate;
    const frequency = 680 + 460 * (0.5 + 0.5 * Math.sin((Math.PI * 2 * seconds) / 1.7));
    view.setInt16(44 + frame * 2, Math.sin(2 * Math.PI * frequency * seconds) * 22937, true);
  }
  await FileSystem.writeAsStringAsync(uri, toBase64(bytes), { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}

export async function startCriticalAlarm(): Promise<() => void> {
  await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
  const player = createAudioPlayer({ uri: await buildSiren() });
  player.loop = true;
  player.volume = 0.8;
  player.play();
  const vibration = setInterval(() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); }, 900);
  return () => {
    clearInterval(vibration);
    player.pause();
    player.remove();
  };
}
