import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../services/session';

export default function IndexScreen() {
  const { session } = useAuth();
  useEffect(() => {
    router.replace(session && session.user.role !== 'ADMIN' ? '/dispatch' : '/login');
  }, [session]);
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#111416' }}><ActivityIndicator color="#c5ed62" /></View>;
}
