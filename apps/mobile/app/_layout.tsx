import { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { AuthProvider } from '../services/session';

function NavigationShell() {
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const alertId = response.notification.request.content.data?.alertId;
      if (typeof alertId === 'string') router.push(`/alert/${alertId}`);
    });
    return () => subscription.remove();
  }, []);

  return <><StatusBar style="light" /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#111416' }, animation: 'none' }} /></>;
}

export default function RootLayout() {
  return <AuthProvider><NavigationShell /></AuthProvider>;
}
