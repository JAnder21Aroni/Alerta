import { useEffect, useState, type FormEvent } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowRight, Fingerprint, Radio, ShieldCheck } from 'lucide-react-native';
import { useAuth } from '../services/session';
import { colors } from '../theme';

export default function LoginScreen() {
  const { login, quickLogin, canUseBiometric } = useAuth();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [biometric, setBiometric] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { void canUseBiometric().then(setBiometric); }, [canUseBiometric]);

  const submit = async () => {
    setBusy(true); setError('');
    try { await login(phone.trim(), password); router.replace('/dispatch'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo ingresar.'); }
    finally { setBusy(false); }
  };

  const biometrics = async () => {
    setBusy(true); setError('');
    try { await quickLogin(); router.replace('/dispatch'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo verificar el acceso.'); }
    finally { setBusy(false); }
  };

  return <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <View style={styles.brand}><View style={styles.logo}><Radio color={colors.lime} size={21} /></View><Text style={styles.brandText}>ANDAHUAYLAS <Text style={styles.red}>153</Text></Text></View>
      <View style={styles.hero}><Text style={styles.kicker}>SISTEMA DE DESPACHO</Text><Text style={styles.title}>Centro de{ '\n' }respuesta</Text><View style={styles.rule} /><Text style={styles.subtitle}>Acceso exclusivo para personal autorizado.</Text></View>
      <View style={styles.form}>
        <Text style={styles.label}>TELÉFONO</Text><TextInput style={styles.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="51987654321" placeholderTextColor={colors.subtle} editable={!busy} />
        <Text style={styles.label}>CONTRASEÑA</Text><TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" placeholder="Tu contraseña personal" placeholderTextColor={colors.subtle} editable={!busy} onSubmitEditing={() => void submit()} />
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Pressable style={[styles.primary, busy && styles.disabled]} onPress={() => void submit()} disabled={busy || !phone || !password}><Text style={styles.primaryText}>{busy ? 'VERIFICANDO…' : 'INGRESAR'}</Text>{busy ? <ActivityIndicator color={colors.bg} /> : <ArrowRight size={17} color={colors.bg} />}</Pressable>
        {biometric && <Pressable style={styles.bioButton} onPress={() => void biometrics()} disabled={busy}><Fingerprint color={colors.cyan} size={20} /><Text style={styles.bioText}>Acceso con Huella / Face ID</Text></Pressable>}
        <Pressable style={styles.activateLink} onPress={() => router.push('/activate')}><Text style={styles.activateText}>¿Primera vez? Activar cuenta</Text><ArrowRight size={14} color={colors.lime} /></Pressable>
      </View>
      <View style={styles.foot}><ShieldCheck size={15} color={colors.subtle} /><Text style={styles.footText}>Conexión protegida · Compañía 153</Text></View>
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg }, scroll: { flexGrow: 1, paddingHorizontal: 26, paddingTop: 25, paddingBottom: 20 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 }, logo: { width: 36, height: 36, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  brandText: { color: colors.text, fontSize: 11, fontWeight: '700', letterSpacing: 0 }, red: { color: colors.red },
  hero: { marginTop: 65, marginBottom: 32 }, kicker: { color: colors.cyan, fontSize: 10, fontWeight: '700', letterSpacing: 0 },
  title: { color: colors.text, fontSize: 43, fontWeight: '800', lineHeight: 45, marginTop: 13 }, rule: { width: 43, height: 3, backgroundColor: colors.red, marginTop: 20 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 15 }, form: { gap: 10 }, label: { color: colors.muted, fontSize: 10, fontWeight: '700', marginTop: 9 },
  input: { height: 48, backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line, borderRadius: 0, color: colors.text, paddingHorizontal: 13, fontSize: 14 },
  primary: { height: 49, backgroundColor: colors.lime, marginTop: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  primaryText: { color: colors.bg, fontSize: 12, fontWeight: '800', letterSpacing: 0 }, disabled: { opacity: 0.55 },
  bioButton: { minHeight: 47, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderWidth: 1, borderColor: colors.line, marginTop: 3 }, bioText: { color: colors.cyan, fontSize: 12, fontWeight: '600' },
  activateLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingVertical: 16 }, activateText: { color: colors.muted, fontSize: 12 }, error: { color: '#ff9389', fontSize: 12, lineHeight: 18, marginTop: 2 },
  foot: { marginTop: 'auto', paddingTop: 25, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, footText: { color: colors.subtle, fontSize: 10 },
});
