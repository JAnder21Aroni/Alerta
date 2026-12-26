import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { io } from 'socket.io-client';
import { ArrowLeft, Check, Flame, MapPin, Radio, Siren } from 'lucide-react-native';
import type { AcknowledgementStatus, EmergencyAlert } from '../../../../packages/shared/types/index';
import { API_URL, apiRequest } from '../../services/api';
import { startCriticalAlarm } from '../../services/notifications';
import { useAuth } from '../../services/session';
import { colors } from '../../theme';

const ackOptions: { status: AcknowledgementStatus; label: string }[] = [
  { status: 'GOING_TO_STATION', label: 'Voy al cuartel' },
  { status: 'GOING_TO_SCENE', label: 'Voy al punto' },
  { status: 'UNAVAILABLE', label: 'No disponible' },
];
const ackLabels: Record<AcknowledgementStatus, string> = {
  GOING_TO_STATION: 'Va al cuartel', GOING_TO_SCENE: 'Va al punto', UNAVAILABLE: 'No disponible',
};
const typeLabels: Record<string, string> = {
  INCENDIO_ESTRUCTURAL: 'Incendio estructural', INCENDIO_VEHICULAR: 'Incendio vehicular',
  RESCATE: 'Rescate', FUGA_GAS: 'Fuga de gas', EMERGENCIA_MEDICA: 'Emergencia médica',
};

export default function AlertScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const token = session?.token ?? '';
  const official = session?.user.role === 'OFICIAL';
  const [alert, setAlert] = useState<EmergencyAlert | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void apiRequest<EmergencyAlert[]>('/api/alerts', token).then((items) => {
      if (active) setAlert(items.find((item) => item.id === id) ?? null);
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'No se pudo abrir la alerta.'); });
    const socket = io(API_URL, { auth: { token }, reconnectionAttempts: 5 });
    const applyUpdate = (incoming: EmergencyAlert) => { if (incoming.id === id) setAlert(incoming); };
    socket.on('alert:new', applyUpdate);
    socket.on('alert:updated', applyUpdate);
    socket.on('alert:closed', applyUpdate);
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') router.replace('/login');
    });
    return () => { active = false; socket.disconnect(); };
  }, [id, token]);

  useEffect(() => {
    if (!alert || alert.status !== 'ACTIVE') return;
    let cancelled = false;
    let stopAlarm: (() => void) | undefined;
    void startCriticalAlarm().then((stop) => { if (cancelled) stop(); else stopAlarm = stop; }).catch(() => undefined);
    return () => { cancelled = true; stopAlarm?.(); };
  }, [alert?.id, alert?.status]);

  const acknowledge = async (status: AcknowledgementStatus) => {
    setBusy(true); setError('');
    try { setAlert(await apiRequest<EmergencyAlert>(`/api/alerts/${id}/ack`, token, { method: 'POST', body: JSON.stringify({ status }) })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo confirmar.'); }
    finally { setBusy(false); }
  };

  const close = (status: 'CONTROLLED' | 'FINISHED') => {
    Alert.alert(status === 'CONTROLLED' ? 'Marcar como controlada' : 'Finalizar emergencia', 'La alarma se detendrá para todo el personal.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Confirmar', style: 'destructive', onPress: () => {
        setBusy(true);
        void apiRequest<EmergencyAlert>(`/api/alerts/${id}/close`, token, { method: 'PATCH', body: JSON.stringify({ status }) })
          .then(setAlert).catch((reason) => setError(reason instanceof Error ? reason.message : 'No se pudo cerrar.')).finally(() => setBusy(false));
      } },
    ]);
  };

  const openMaps = async (provider: 'google' | 'waze') => {
    if (!alert) return;
    const { latitude, longitude } = alert.location;
    const url = provider === 'google'
      ? `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`
      : `https://waze.com/ul?ll=${latitude},${longitude}&navigate=yes`;
    try { await Linking.openURL(url); } catch { setError('No se pudo abrir la aplicación de mapas.'); }
  };

  if (!alert) return <View style={styles.loading}><Pressable style={styles.back} onPress={() => router.replace('/dispatch')}><ArrowLeft color={colors.muted} size={18} /><Text style={styles.backText}>Panel de despacho</Text></Pressable>{error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={colors.lime} />}</View>;
  const myAck = alert.acknowledgements.find((item) => item.userId === session?.user.id)?.status;
  const closed = alert.status !== 'ACTIVE';

  return <View style={styles.root}><ScrollView contentContainerStyle={styles.content}>
    <Pressable style={styles.back} onPress={() => router.replace('/dispatch')}><ArrowLeft color={colors.muted} size={18} /><Text style={styles.backText}>Panel de despacho</Text></Pressable>
    <View style={[styles.alertBanner, closed && styles.alertBannerClosed]}><View style={styles.bannerTop}><View style={styles.signal}><Siren size={18} color={closed ? colors.lime : colors.red} /></View><Text style={[styles.status, closed && styles.statusClosed]}>{alert.status === 'ACTIVE' ? 'EMERGENCIA ACTIVA' : alert.status === 'CONTROLLED' ? 'EMERGENCIA CONTROLADA' : 'EMERGENCIA FINALIZADA'}</Text></View><Text style={styles.alertTitle}>{typeLabels[alert.type] ?? alert.type}</Text><Text style={styles.reference}>{alert.reference}</Text>{alert.note ? <Text style={styles.note}>{alert.note}</Text> : null}<View style={styles.metadata}><Text style={styles.metadataText}>{alert.createdByName}</Text><Text style={styles.metadataText}>{new Date(alert.createdAt).toLocaleString('es-PE')}</Text></View></View>
    <View style={styles.section}><Text style={styles.kicker}>UBICACIÓN DEL INCIDENTE</Text><View style={styles.coordinates}><MapPin size={16} color={colors.cyan} /><Text style={styles.coordsText}>{alert.location.latitude.toFixed(6)}, {alert.location.longitude.toFixed(6)}</Text></View><View style={styles.mapButtons}><Pressable style={styles.mapButton} onPress={() => void openMaps('google')}><MapPin size={15} color={colors.text} /><Text style={styles.mapText}>Google Maps</Text></Pressable><Pressable style={styles.mapButton} onPress={() => void openMaps('waze')}><ArrowLeft size={15} color={colors.text} style={{ transform: [{ rotate: '135deg' }] }} /><Text style={styles.mapText}>Waze</Text></Pressable></View></View>
    {session?.user.role === 'EFECTIVO' && !closed && <View style={styles.section}><Text style={styles.kicker}>CONFIRMA TU DISPONIBILIDAD</Text><View style={styles.ackButtons}>{ackOptions.map((option) => <Pressable key={option.status} disabled={busy} onPress={() => void acknowledge(option.status)} style={[styles.ackButton, myAck === option.status && styles.ackSelected]}><Text style={[styles.ackText, myAck === option.status && styles.ackTextSelected]}>{option.label}</Text></Pressable>)}</View></View>}
    <View style={styles.section}><View style={styles.sectionTitle}><Text style={styles.kicker}>RESPUESTA DEL PERSONAL</Text><Text style={styles.count}>{alert.acknowledgements.length.toString().padStart(2, '0')}</Text></View>{alert.acknowledgements.length ? alert.acknowledgements.map((ack) => <View key={ack.userId} style={styles.personRow}><View style={styles.personIcon}><Check size={14} color={colors.lime} /></View><View style={styles.personInfo}><Text style={styles.personName}>{ack.fullName}</Text><Text style={styles.personRank}>{ack.rank}</Text></View><Text style={styles.personStatus}>{ackLabels[ack.status]}</Text></View>) : <Text style={styles.noAcks}>Aún no hay confirmaciones.</Text>}</View>
    {official && !closed && <View style={styles.closeSection}><Text style={styles.kicker}>CIERRE DE EMERGENCIA</Text><Pressable disabled={busy} style={styles.controlButton} onPress={() => close('CONTROLLED')}><Check size={16} color={colors.lime} /><Text style={styles.controlText}>Marcar como controlada</Text></Pressable><Pressable disabled={busy} style={styles.finishButton} onPress={() => close('FINISHED')}><Flame size={16} color={colors.red} /><Text style={styles.finishText}>Finalizar emergencia</Text></Pressable></View>}
    {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}<Text style={styles.footer}><Radio size={13} color={colors.subtle} /> ANDAHUAYLAS 153 · DESPACHO</Text>
  </ScrollView></View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg }, content: { padding: 18, paddingTop: 22, paddingBottom: 36 }, loading: { flex: 1, backgroundColor: colors.bg, padding: 20, justifyContent: 'center', gap: 24 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 17 }, backText: { color: colors.muted, fontSize: 12 }, alertBanner: { backgroundColor: '#271d1b', borderWidth: 1, borderColor: '#633a34', padding: 15 }, alertBannerClosed: { backgroundColor: '#20251a', borderColor: '#536239' }, bannerTop: { flexDirection: 'row', alignItems: 'center', gap: 9 }, signal: { width: 31, height: 31, alignItems: 'center', justifyContent: 'center', backgroundColor: '#372220' }, status: { color: colors.red, fontSize: 9, fontWeight: '900' }, statusClosed: { color: colors.lime }, alertTitle: { color: colors.text, fontSize: 23, fontWeight: '900', marginTop: 15 }, reference: { color: '#d2d7d7', fontSize: 14, marginTop: 6 }, note: { color: colors.muted, fontSize: 12, marginTop: 8, lineHeight: 18 }, metadata: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, borderTopWidth: 1, borderTopColor: '#48403e', marginTop: 14, paddingTop: 11 }, metadataText: { color: colors.muted, fontSize: 9 },
  section: { borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: 19 }, kicker: { color: colors.cyan, fontSize: 9, fontWeight: '800' }, coordinates: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 13 }, coordsText: { color: colors.text, fontSize: 12 }, mapButtons: { flexDirection: 'row', gap: 9, marginTop: 13 }, mapButton: { minHeight: 41, flex: 1, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, mapText: { color: colors.text, fontSize: 11, fontWeight: '600' },
  ackButtons: { gap: 8, marginTop: 13 }, ackButton: { minHeight: 43, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' }, ackSelected: { borderColor: colors.lime, backgroundColor: '#242b1c' }, ackText: { color: colors.muted, fontSize: 12, fontWeight: '600' }, ackTextSelected: { color: colors.lime }, sectionTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, count: { color: colors.text, fontSize: 11, fontWeight: '700' }, personRow: { minHeight: 55, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: '#272e30' }, personIcon: { width: 27, height: 27, backgroundColor: '#26301f', alignItems: 'center', justifyContent: 'center' }, personInfo: { flex: 1 }, personName: { color: colors.text, fontSize: 11, fontWeight: '700' }, personRank: { color: colors.subtle, fontSize: 9, marginTop: 3 }, personStatus: { color: colors.cyan, fontSize: 9 }, noAcks: { color: colors.muted, fontSize: 11, paddingTop: 16 },
  closeSection: { paddingTop: 20, gap: 8 }, controlButton: { minHeight: 44, borderWidth: 1, borderColor: '#536239', backgroundColor: '#22291d', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, marginTop: 7 }, controlText: { color: colors.lime, fontSize: 11, fontWeight: '700' }, finishButton: { minHeight: 44, borderWidth: 1, borderColor: '#623a34', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 }, finishText: { color: '#ff988d', fontSize: 11, fontWeight: '700' }, error: { color: '#ff9389', fontSize: 11, marginTop: 12 }, footer: { flexDirection: 'row', color: colors.subtle, fontSize: 8, fontWeight: '700', textAlign: 'center', marginTop: 23 },
});
