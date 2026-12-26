import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { AuthSession } from '../../../packages/shared/types/index';
import { apiRequest } from './api';
import { registerForEmergencyNotifications } from './notifications';

const SESSION_KEY = 'alerta153.session';
const BIOMETRIC_KEY = 'alerta153.biometric';
const PUSH_TOKEN_KEY = 'alerta153.pushToken';

interface AuthContextValue {
  session: AuthSession | null;
  login: (phone: string, password: string) => Promise<void>;
  verifyActivation: (phone: string, code: string) => Promise<string>;
  activate: (activationToken: string, password: string, pushToken: string) => Promise<void>;
  enableBiometric: () => Promise<boolean>;
  canUseBiometric: () => Promise<boolean>;
  quickLogin: () => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const saveSession = async (next: AuthSession) => {
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(next));
    setSession(next);
  };

  const login = async (phone: string, password: string) => {
    const pushToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY) ?? await registerForEmergencyNotifications();
    const result = await apiRequest<AuthSession>('/api/auth/login', undefined, {
      method: 'POST', body: JSON.stringify({ phone, password, pushToken }),
    });
    if (result.user.role === 'ADMIN') throw new Error('El acceso ADMIN solo está disponible en el panel web.');
    await saveSession(result);
  };

  const verifyActivation = async (phone: string, code: string) => {
    const result = await apiRequest<{ activationToken: string }>('/api/auth/activation/verify', undefined, {
      method: 'POST', body: JSON.stringify({ phone, code }),
    });
    return result.activationToken;
  };

  const activate = async (activationToken: string, password: string, pushToken: string) => {
    const result = await apiRequest<AuthSession>('/api/auth/activate', undefined, {
      method: 'POST', body: JSON.stringify({ activationToken, password, pushToken }),
    });
    await SecureStore.setItemAsync(PUSH_TOKEN_KEY, pushToken);
    await saveSession(result);
  };

  const canUseBiometric = async () => {
    const enabled = await SecureStore.getItemAsync(BIOMETRIC_KEY);
    const [hardware, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync(),
    ]);
    return enabled === 'true' && hardware && enrolled;
  };

  const enableBiometric = async () => {
    const [hardware, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync(),
    ]);
    if (!hardware || !enrolled) return false;
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Confirmar acceso rápido' });
    if (!result.success) return false;
    await SecureStore.setItemAsync(BIOMETRIC_KEY, 'true');
    return true;
  };

  const quickLogin = async () => {
    if (!(await canUseBiometric())) throw new Error('Configura Huella o Face ID en este dispositivo.');
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Acceder a Alerta153' });
    if (!result.success) throw new Error('No se pudo verificar la identidad.');
    const saved = await SecureStore.getItemAsync(SESSION_KEY);
    if (!saved) throw new Error('Inicia sesión con tu contraseña primero.');
    const stored = JSON.parse(saved) as AuthSession;
    await apiRequest<unknown>('/api/alerts?active=true', stored.token);
    setSession(stored);
  };

  return <AuthContext.Provider value={{
    session, login, verifyActivation, activate, enableBiometric, canUseBiometric, quickLogin,
    signOut: () => setSession(null),
  }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider.');
  return context;
}
