import 'dotenv/config';
import { Expo, type ExpoPushMessage } from 'expo-server-sdk';

const expo = new Expo({ accessToken: process.env.EXPO_ACCESS_TOKEN });

export async function sendEmergencyPush(tokens: string[], alert: {
  id: string;
  type: string;
  reference: string;
  location: { latitude: number; longitude: number };
}): Promise<void> {
  const messages: ExpoPushMessage[] = tokens
    .filter((token) => Expo.isExpoPushToken(token) && !(process.env.NODE_ENV !== 'production' && token.includes('[local-')))
    .map((to) => ({
      to,
      title: 'ALERTA DE EMERGENCIA',
      body: `${alert.type.replaceAll('_', ' ')} · ${alert.reference}`,
      data: { alertId: alert.id, latitude: alert.location.latitude, longitude: alert.location.longitude },
      sound: 'default',
      priority: 'high',
      channelId: 'emergencias',
    }));
  for (const batch of expo.chunkPushNotifications(messages)) {
    try {
      await expo.sendPushNotificationsAsync(batch);
    } catch (error) {
      console.error('No se pudo completar el lote de notificaciones push:', error);
    }
  }
}
