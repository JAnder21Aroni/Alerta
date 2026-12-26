import Constants from 'expo-constants';

export const API_URL = String(Constants.expoConfig?.extra?.apiUrl ?? 'http://localhost:4000').replace(/\/$/, '');

export async function apiRequest<T>(path: string, token?: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new Error('No se pudo conectar con el servidor. Revisa la red e inténtalo de nuevo.');
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'No se pudo completar la operación.');
  return body as T;
}
