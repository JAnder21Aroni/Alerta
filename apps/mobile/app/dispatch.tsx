import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import NetInfo from '@react-native-community/netinfo';
import { io } from 'socket.io-client';
import { AlertTriangle, ArrowRight, Bell, Fingerprint, Flame, LogOut, MapPin, Radio, RefreshCw, Wifi, WifiOff } from 'lucide-react-native';
import * as Location from 'expo-location';
import type { CreateAlertInput, EmergencyAlert, EmergencyType } from '../../../packages/shared/types/index';
import { API_URL, apiRequest } from '../services/api';
import { useAuth } from '../services/session';
import { enqueueAlert, flushAlertQueue, queuedAlertCount } from '../services/queue';
import { colors } from '../theme';

const emergencyOptions: { type: EmergencyType; label: string }[] = [
  { type: 'INCENDIO_ESTRUCTURAL', label: 'Incendio estructural' },
  { type: 'INCENDIO_VEHICULAR', label: 'Incendio vehicular' },
  { type: 'RESCATE', label: 'Rescate' },
  { type: 'FUGA_GAS', label: 'Fuga de gas' },
  { type: 'EMERGENCIA_MEDICA', label: 'Emergencia médica' },
];
const emergencyLabel: Record<EmergencyType, string> = {
  INCENDIO_ESTRUCTURAL: 'Incendio estructural', INCENDIO_VEHICULAR: 'Incendio vehicular',
  RESCATE: 'Rescate', FUGA_GAS: 'Fuga de gas', EMERGENCIA_MEDICA: 'Emergencia médica',
};

export default function DispatchScreen() {
  const { session, signOut, enableBiometric, canUseBiometric } = useAuth();
  const token = session?.token ?? '';
  const official = session?.user.role === 'OFICIAL';
  const [online, setOnline] = useState(false);
  const [alerts, setAlerts] = useState<EmergencyAlert[]>([]);
  const [selected, setSelected] = useState<EmergencyType>('INCENDIO_ESTRUCTURAL');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [queueCount, setQueueCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const flushing = useRef(false);
  const openedAlerts = useRef(new Set<string>());

  const refreshAlerts = async () => {
    if (!token) return;
    try { setAlerts(await apiRequest<EmergencyAlert[]>('/api/alerts?active=true', token)); }
    catch (reason) { setMessage(reason instanceof Error ? reason.message : 'No se pudieron cargar las alertas.'); }
  };

  useEffect(() => {
    void refreshAlerts();
    void queuedAlertCount().then(setQueueCount);
    void canUseBiometric().then(setBiometricEnabled);
    const socket = io(API_URL, { auth: { token }, reconnectionAttempts: 5 });
    socket.on('alert:new', (alert: EmergencyAlert) => {
      setAlerts((current) => [alert, ...current.filter((item) => item.id !== alert.id)]);
      if (!openedAlerts.current.has(alert.id)) {
        openedAlerts.current.add(alert.id);
        router.push(`/alert/${alert.id}`);
      }
    });
    socket.on('alert:updated', (alert: EmergencyAlert) => setAlerts((current) => current.map((item) => item.id === alert.id ? alert : item)));
    socket.on('alert:closed', (alert: EmergencyAlert) => setAlerts((current) => current.filter((item) => item.id !== alert.id)));
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') { signOut(); router.replace('/login'); }
    });
    const unsubscribe = NetInfo.addEventListener((state) => {
      const available = state.isConnected === true && state.isInternetReachable !== false;
      setOnline(available);
      if (available && !flushing.current) {
        flushing.current = true;
        void flushAlertQueue(token).then(async (sent) => {
          setQueueCount(await queuedAlertCount());
          if (sent.length) setMessage(`${sent.length} alerta${sent.length === 1 ? '' : 's'} enviada${sent.length === 1 ? '' : 's'} al recuperar conexión.`);
        }).finally(() => { flushing.current = false; });
      }
    });
    return () => { socket.disconnect(); unsubscribe(); };
  }, [token]);

  const emitAlert = async () => {
    const cleanReference = reference.trim();
    if (!cleanReference || cleanReference.length < 3) { setMessage('Escribe una referencia de al menos 3 caracteres.'); return; }
    setBusy(true); setMessage('');
    try {
      const permission = await Location.getForegroundPermissionsAsync();
      if (permission.status !== 'granted') throw new Error('Permite la ubicación desde Ajustes para emitir el despacho.');
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const payload: CreateAlertInput = {
        clientId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        type: selected,
        reference: cleanReference,
        ...(note.trim() ? { note: note.trim() } : {}),
        location: { latitude: position.coords.latitude, longitude: position.coords.longitude },
      };
      if (!online) {
        await enqueueAlert(payload);
        setQueueCount(await queuedAlertCount());
        setMessage('Sin señal. Alerta guardada y se enviará automáticamente al reconectar.');
        setReference(''); setNote('');
        return;
      }
      try {
        const alert = await apiRequest<EmergencyAlert>('/api/alerts', token, { method: 'POST', body: JSON.stringify(payload) });
        setReference(''); setNote('');
        if (!openedAlerts.current.has(alert.id)) {
          openedAlerts.current.add(alert.id);
          router.push(`/alert/${alert.id}`);
        }
      } catch (reason) {
        const messageText = reason instanceof Error ? reason.message : '';
        if (messageText.startsWith('No se pudo conectar')) {
          await enqueueAlert(payload);
          setQueueCount(await queuedAlertCount());
          setMessage('Servidor sin respuesta. Alerta guardada para reintento automático.');
          setReference(''); setNote('');
        } else throw reason;
      }
    } catch (reason) { setMessage(reason instanceof Error ? reason.message : 'No se pudo emitir la alerta.'); }
    finally { setBusy(false); }
  };

  const logout = () => { signOut(); router.replace('/login'); };
  const activateBiometric = async () => {
    const enabled = await enableBiometric();
    setBiometricEnabled(enabled);
    setMessage(enabled ? 'Acceso con Huella / Face ID habilitado en este dispositivo.' : 'No fue posible habilitar la biometría. Revisa la configuración del dispositivo.');
  };

  return <View style={styles.root}><ScrollView contentContainerStyle={styles.content}>
    <View style={styles.top}><View style={styles.brand}><View style={styles.mark}><Radio color={colors.lime} size={19} /></View><View><Text style={styles.brandTitle}>ANDAHUAYLAS 153</Text><Text style={styles.brandSub}>DESPACHO DE EMERGENCIAS</Text></View></View><Pressable style={styles.logout} onPress={logout}><LogOut size={17} color={colors.muted} /></Pressable></View>
    <View style={styles.network}><View style={[styles.dot, online ? styles.dotOn : styles.dotOff]} />{online ? <Wifi color={colors.lime} size={15} /> : <WifiOff color={colors.red} size={15} />}<Text style={[styles.networkText, online ? styles.networkOn : styles.networkOff]}>{online ? 'EN LÍNEA' : 'SIN SEÑAL'}</Text>{queueCount > 0 && <Text style={styles.queued}>{queueCount} EN COLA</Text>}</View>
    {message ? <View style={styles.message}><AlertTriangle size={16} color={colors.amber} /><Text style={styles.messageText}>{message}</Text></View> : null}
    {!biometricEnabled && <Pressable style={styles.biometricButton} onPress={() => void activateBiometric()}><Fingerprint size={16} color={colors.cyan} /><Text style={styles.biometricText}>Activar acceso con Huella / Face ID</Text></Pressable>}
    {official ? <View style={styles.dispatchBlock}><View style={styles.sectionHead}><View><Text style={styles.kicker}>DESPACHO RÁPIDO</Text><Text style={styles.heading}>Nueva emergencia</Text></View><Flame size={21} color={colors.red} /></View>
      <Text style={styles.label}>TIPO DE EMERGENCIA</Text><View style={styles.typeGrid}>{emergencyOptions.map((option) => <Pressable key={option.type} onPress={() => setSelected(option.type)} style={[styles.typeButton, selected === option.type && styles.typeSelected]}><Text style={[styles.typeText, selected === option.type && styles.typeTextSelected]}>{option.label}</Text></Pressable>)}</View>
      <View style={styles.gpsRow}><MapPin size={15} color={colors.cyan} /><Text style={styles.gpsText}>Ubicación GPS automática al emitir</Text></View>
      <Text style={styles.label}>REFERENCIA RÁPIDA</Text><TextInput style={styles.input} value={reference} onChangeText={setReference} placeholder="Dirección, sector o punto cercano" placeholderTextColor={colors.subtle} maxLength={120} editable={!busy} />
      <Text style={styles.label}>NOTA (OPCIONAL)</Text><TextInput style={[styles.input, styles.noteInput]} value={note} onChangeText={setNote} placeholder="Información adicional" placeholderTextColor={colors.subtle} maxLength={500} multiline editable={!busy} />
      <Pressable style={[styles.emitButton, busy && styles.dimmed]} onPress={() => void emitAlert()} disabled={busy}><View style={styles.emitIcon}><Bell size={18} color={colors.bg} /></View><Text style={styles.emitText}>{busy ? 'EMITIENDO…' : 'EMITIR ALERTA'}</Text>{busy ? <ActivityIndicator color={colors.bg} /> : <ArrowRight size={18} color={colors.bg} />}</Pressable>
    </View> : <View style={styles.infoBlock}><ShieldCheckIcon /><View><Text style={styles.infoTitle}>Personal de respuesta</Text><Text style={styles.infoBody}>Las alertas activas llegarán a este dispositivo con prioridad.</Text></View></View>}
    <View style={styles.activeHeading}><View><Text style={styles.kicker}>SEGUIMIENTO</Text><Text style={styles.heading}>Alertas activas</Text></View><Pressable style={styles.refresh} onPress={() => void refreshAlerts()}><RefreshCw size={16} color={colors.muted} /></Pressable></View>
    {alerts.length ? alerts.map((alert) => <Pressable key={alert.id} style={styles.alertRow} onPress={() => router.push(`/alert/${alert.id}`)}><View style={styles.alertSignal}><Flame size={18} color={colors.red} /></View><View style={styles.alertInfo}><Text style={styles.alertName}>{emergencyLabel[alert.type]}</Text><Text style={styles.alertReference}>{alert.reference}</Text><Text style={styles.alertTime}>{new Date(alert.createdAt).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })} · {alert.acknowledgements.length} confirmaciones</Text></View><ArrowRight size={17} color={colors.muted} /></Pressable>) : <View style={styles.empty}><Bell size={18} color={colors.subtle} /><Text style={styles.emptyText}>Sin alertas activas</Text></View>}
    <Text style={styles.footer}>COMPAÑÍA DE BOMBEROS ANDAHUAYLAS 153</Text>
  </ScrollView></View>;
}

function ShieldCheckIcon() { return <MapPin size={19} color={colors.cyan} />; }

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg }, content: { padding: 18, paddingTop: 22, paddingBottom: 30 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 17 }, brand: { flexDirection: 'row', gap: 10, alignItems: 'center' }, mark: { width: 35, height: 35, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }, brandTitle: { color: colors.text, fontSize: 11, fontWeight: '800' }, brandSub: { color: colors.subtle, fontSize: 8, marginTop: 4 }, logout: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
  network: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 35, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.line }, dot: { width: 7, height: 7, borderRadius: 5 }, dotOn: { backgroundColor: colors.lime }, dotOff: { backgroundColor: colors.red }, networkText: { fontSize: 9, fontWeight: '800' }, networkOn: { color: colors.lime }, networkOff: { color: colors.red }, queued: { marginLeft: 'auto', color: colors.amber, fontSize: 9, fontWeight: '700' },
  message: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, backgroundColor: '#28261e', borderWidth: 1, borderColor: '#514634', padding: 11, marginTop: 14 }, messageText: { flex: 1, color: '#e2c68f', fontSize: 11, lineHeight: 17 },
  biometricButton: { minHeight: 39, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: 1, borderBottomColor: colors.line }, biometricText: { color: colors.cyan, fontSize: 10, fontWeight: '600' },
  dispatchBlock: { marginTop: 26, paddingBottom: 22, borderBottomWidth: 1, borderBottomColor: colors.line }, sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 19 }, kicker: { color: colors.cyan, fontSize: 9, fontWeight: '800' }, heading: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 4 }, label: { color: colors.muted, fontSize: 9, fontWeight: '800', marginTop: 14, marginBottom: 8 },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, typeButton: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel, minHeight: 37, justifyContent: 'center', paddingHorizontal: 10 }, typeSelected: { borderColor: colors.red, backgroundColor: '#2a1d1b' }, typeText: { color: colors.muted, fontSize: 10 }, typeTextSelected: { color: '#ffb0a8', fontWeight: '700' },
  gpsRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 15 }, gpsText: { color: colors.cyan, fontSize: 10 }, input: { minHeight: 45, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel, paddingHorizontal: 11, color: colors.text, fontSize: 12 }, noteInput: { minHeight: 62, paddingTop: 11, textAlignVertical: 'top' },
  emitButton: { minHeight: 55, backgroundColor: colors.lime, marginTop: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, gap: 12 }, emitIcon: { width: 30, height: 30, backgroundColor: '#b0d54b', alignItems: 'center', justifyContent: 'center' }, emitText: { color: colors.bg, fontSize: 12, fontWeight: '900', flex: 1 }, dimmed: { opacity: 0.6 },
  infoBlock: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 15, borderWidth: 1, borderColor: colors.line, marginTop: 23 }, infoTitle: { color: colors.text, fontSize: 13, fontWeight: '700' }, infoBody: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 3 },
  activeHeading: { marginTop: 24, marginBottom: 10, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }, refresh: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line, marginTop: 7 }, alertSignal: { width: 33, height: 33, alignItems: 'center', justifyContent: 'center', backgroundColor: '#34211f' }, alertInfo: { flex: 1 }, alertName: { color: colors.text, fontSize: 12, fontWeight: '700' }, alertReference: { color: colors.muted, fontSize: 11, marginTop: 4 }, alertTime: { color: colors.subtle, fontSize: 9, marginTop: 5 }, empty: { minHeight: 71, flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line, marginTop: 7 }, emptyText: { color: colors.muted, fontSize: 11 }, footer: { color: colors.subtle, fontSize: 8, textAlign: 'center', marginTop: 27, fontWeight: '700' },
});
