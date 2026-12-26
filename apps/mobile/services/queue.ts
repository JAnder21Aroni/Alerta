import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CreateAlertInput, EmergencyAlert } from '../../../packages/shared/types/index';
import { apiRequest } from './api';

const QUEUE_KEY = 'alerta153.offline-alerts';
interface QueuedAlert { localId: string; payload: CreateAlertInput; queuedAt: string }

export async function queuedAlertCount(): Promise<number> {
  const queue = await AsyncStorage.getItem(QUEUE_KEY);
  return queue ? (JSON.parse(queue) as QueuedAlert[]).length : 0;
}

export async function enqueueAlert(payload: CreateAlertInput): Promise<void> {
  const current = await AsyncStorage.getItem(QUEUE_KEY);
  const queue = current ? JSON.parse(current) as QueuedAlert[] : [];
  const localId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  queue.push({ localId, payload: { ...payload, clientId: payload.clientId ?? localId }, queuedAt: new Date().toISOString() });
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export async function flushAlertQueue(token: string): Promise<EmergencyAlert[]> {
  const current = await AsyncStorage.getItem(QUEUE_KEY);
  const queue = current ? JSON.parse(current) as QueuedAlert[] : [];
  const sent: EmergencyAlert[] = [];
  const remaining = [...queue];
  for (const queued of queue) {
    try {
      const alert = await apiRequest<EmergencyAlert>('/api/alerts', token, {
        method: 'POST', body: JSON.stringify(queued.payload),
      });
      sent.push(alert);
      remaining.shift();
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
    } catch {
      break;
    }
  }
  return sent;
}
