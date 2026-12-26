import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowLeft, ArrowRight, KeyRound, MapPin, ShieldCheck } from 'lucide-react-native';
import * as Location from 'expo-location';
import { useAuth } from '../services/session';
import { registerForEmergencyNotifications } from '../services/notifications';
import { colors } from '../theme';

export default function ActivateScreen() {
  const { verifyActivation, activate } = useAuth();
  const [step, setStep] = useState<1 | 2>(1);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [activationToken, setActivationToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const verify = async () => {
    setError(''); setBusy(true);
    try {
      const ticket = await verifyActivation(phone.trim(), code);
      setActivationToken(ticket); setStep(2);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo validar el código.'); }
    finally { setBusy(false); }
  };

  const finish = async () => {
    setError('');
    if (password.length < 10 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Usa 10 caracteres o más, con mayúscula, minúscula y número.'); return;
    }
    if (password !== confirmPassword) { setError('Las contraseñas no coinciden.'); return; }
    setBusy(true);
    try {
      const location = await Location.requestForegroundPermissionsAsync();
      if (location.status !== 'granted') throw new Error('Permite el acceso a la ubicación para despachar emergencias.');
      const pushToken = await registerForEmergencyNotifications();
      await activate(activationToken, password, pushToken);
      router.replace('/dispatch');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo activar la cuenta.'); }
    finally { setBusy(false); }
  };

  return <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Pressable style={styles.back} onPress={() => step === 1 ? router.back() : setStep(1)}><ArrowLeft size={18} color={colors.muted} /><Text style={styles.backText}>{step === 1 ? 'Volver al acceso' : 'Cambiar código'}</Text></Pressable>
    <View style={styles.header}><Text style={styles.kicker}>ACTIVACIÓN DE CUENTA · 0{step}/02</Text><Text style={styles.title}>{step === 1 ? 'Verifica tu código' : 'Configura tu acceso'}</Text><Text style={styles.subtitle}>{step === 1 ? 'Solicita el código de seis dígitos al administrador.' : 'Crea una contraseña y vincula este dispositivo.'}</Text></View>
    {step === 1 ? <View style={styles.form}><Text style={styles.label}>TELÉFONO REGISTRADO</Text><TextInput style={styles.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="51987654321" placeholderTextColor={colors.subtle} editable={!busy} />
      <Text style={styles.label}>CÓDIGO DE ACTIVACIÓN</Text><TextInput style={[styles.input, styles.codeInput]} value={code} onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} placeholder="······" placeholderTextColor={colors.subtle} editable={!busy} />
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}<Pressable style={[styles.primary, busy && styles.disabled]} onPress={() => void verify()} disabled={busy || !phone || code.length !== 6}><Text style={styles.primaryText}>{busy ? 'VALIDANDO…' : 'VALIDAR CÓDIGO'}</Text>{busy ? <ActivityIndicator color={colors.bg} /> : <ArrowRight size={17} color={colors.bg} />}</Pressable>
    </View> : <View style={styles.form}><View style={styles.permissionRow}><MapPin size={18} color={colors.cyan} /><Text style={styles.permissionText}>Ubicación para despachos</Text><ShieldCheck size={17} color={colors.lime} /></View><View style={styles.permissionRow}><KeyRound size={18} color={colors.cyan} /><Text style={styles.permissionText}>Alertas críticas y notificaciones</Text><ShieldCheck size={17} color={colors.lime} /></View>
      <Text style={styles.label}>NUEVA CONTRASEÑA</Text><TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" placeholder="10 caracteres o más" placeholderTextColor={colors.subtle} editable={!busy} />
      <Text style={styles.label}>CONFIRMAR CONTRASEÑA</Text><TextInput style={styles.input} value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry autoComplete="new-password" placeholder="Repite la contraseña" placeholderTextColor={colors.subtle} editable={!busy} />
      <Text style={styles.hint}>Mínimo 10 caracteres, una mayúscula, una minúscula y un número.</Text>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}<Pressable style={[styles.primary, busy && styles.disabled]} onPress={() => void finish()} disabled={busy || !password || !confirmPassword}><Text style={styles.primaryText}>{busy ? 'ACTIVANDO…' : 'ACTIVAR DISPOSITIVO'}</Text>{busy ? <ActivityIndicator color={colors.bg} /> : <ArrowRight size={17} color={colors.bg} />}</Pressable>
    </View>}
    <Text style={styles.foot}>1 CUENTA · 1 DISPOSITIVO · VIGILANCIA 153</Text>
  </ScrollView></KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg }, content: { flexGrow: 1, padding: 24, paddingTop: 28 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8 }, backText: { color: colors.muted, fontSize: 12 },
  header: { marginTop: 52, marginBottom: 31 }, kicker: { color: colors.cyan, fontSize: 10, fontWeight: '700' }, title: { color: colors.text, fontSize: 31, fontWeight: '800', marginTop: 10 }, subtitle: { color: colors.muted, fontSize: 13, lineHeight: 20, marginTop: 8 },
  form: { gap: 11 }, label: { color: colors.muted, fontSize: 10, fontWeight: '700', marginTop: 10 }, input: { height: 48, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line, color: colors.text, paddingHorizontal: 13, fontSize: 14 }, codeInput: { fontSize: 24, letterSpacing: 8, textAlign: 'center' },
  primary: { height: 49, backgroundColor: colors.lime, marginTop: 9, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, primaryText: { color: colors.bg, fontSize: 11, fontWeight: '800' }, disabled: { opacity: 0.55 },
  error: { color: '#ff9389', fontSize: 12, lineHeight: 18 }, hint: { color: colors.subtle, fontSize: 10, lineHeight: 16 },
  permissionRow: { minHeight: 43, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panel }, permissionText: { flex: 1, color: colors.text, fontSize: 12 }, foot: { marginTop: 'auto', paddingTop: 36, textAlign: 'center', color: colors.subtle, fontSize: 9, fontWeight: '700', letterSpacing: 0 },
});
