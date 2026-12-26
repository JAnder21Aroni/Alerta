import { useEffect, useState, type FormEvent } from 'react';
import { Activity, AlertTriangle, ArrowUpRight, BadgeCheck, Bell, Check, ChevronDown, CircleUserRound, Clipboard, KeyRound, LogOut, MapPin, Plus, Radio, ShieldCheck, Smartphone, Trash2, Users, X } from 'lucide-react';
import { io } from 'socket.io-client';
import type { EmergencyAlert, UserRecord } from '../../../packages/shared/types/index';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';
const roleNames: Record<UserRecord['role'], string> = { ADMIN: 'Admin', OFICIAL: 'Oficial', EFECTIVO: 'Efectivo' };
const alertNames: Record<string, string> = {
  INCENDIO_ESTRUCTURAL: 'Incendio estructural',
  INCENDIO_VEHICULAR: 'Incendio vehicular',
  RESCATE: 'Rescate',
  FUGA_GAS: 'Fuga de gas',
  EMERGENCIA_MEDICA: 'Emergencia médica',
};
const ackNames: Record<string, string> = {
  GOING_TO_STATION: 'Al cuartel',
  GOING_TO_SCENE: 'Al punto',
  UNAVAILABLE: 'No disponible',
};

interface AdminSession { token: string; name: string }
interface UserForm { fullName: string; rank: string; phone: string; role: 'OFICIAL' | 'EFECTIVO' }

async function request<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...init.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? 'No se pudo completar la operación.');
  return body as T;
}

function prettyDate(value: string) {
  return new Intl.DateTimeFormat('es-PE', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}

export default function App() {
  const [session, setSession] = useState<AdminSession | null>(() => {
    try { return JSON.parse(localStorage.getItem('alerta153-admin') ?? 'null') as AdminSession | null; }
    catch { return null; }
  });
  const [activeTab, setActiveTab] = useState<'users' | 'history'>('users');
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [history, setHistory] = useState<EmergencyAlert[]>([]);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [dialog, setDialog] = useState<'create' | 'edit' | null>(null);
  const [editing, setEditing] = useState<UserRecord | null>(null);
  const [activationCode, setActivationCode] = useState('');
  const [form, setForm] = useState<UserForm>({ fullName: '', rank: '', phone: '', role: 'EFECTIVO' });

  const loadUsers = async (token: string) => setUsers(await request<UserRecord[]>('/api/admin/users', token));
  const loadHistory = async (token: string) => setHistory(await request<EmergencyAlert[]>('/api/admin/history', token));

  useEffect(() => {
    if (!session) return;
    let mounted = true;
    const refresh = async () => {
      try {
        const [nextUsers, nextHistory] = await Promise.all([
          request<UserRecord[]>('/api/admin/users', session.token),
          request<EmergencyAlert[]>('/api/admin/history', session.token),
        ]);
        if (mounted) { setUsers(nextUsers); setHistory(nextHistory); setOnline(true); setError(''); }
      } catch (reason) {
        if (!mounted) return;
        setOnline(false);
        if (reason instanceof Error && reason.message.includes('Sesión')) logout();
        else setError(reason instanceof Error ? reason.message : 'Sin conexión con el servidor.');
      }
    };
    void refresh();
    const socket = io(API, { auth: { token: session.token }, reconnectionAttempts: 5 });
    socket.on('connect', () => setOnline(true));
    socket.on('connect_error', () => setOnline(false));
    socket.on('alert:new', () => void loadHistory(session.token));
    socket.on('alert:updated', () => void loadHistory(session.token));
    socket.on('alert:closed', () => void loadHistory(session.token));
    return () => { mounted = false; socket.disconnect(); };
  }, [session?.token]);

  const logout = () => {
    localStorage.removeItem('alerta153-admin');
    setSession(null);
    setUsers([]);
    setHistory([]);
    setOnline(false);
  };

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setError('');
    setLoginBusy(true);
    try {
      const response = await fetch(`${API}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: formData.get('phone'), password: formData.get('password') }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Credenciales inválidas.');
      if (body.user?.role !== 'ADMIN') throw new Error('Acceso restringido a cuentas ADMIN.');
      const nextSession = { token: body.token as string, name: body.user.fullName as string };
      localStorage.setItem('alerta153-admin', JSON.stringify(nextSession));
      setSession(nextSession);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo iniciar sesión.');
    } finally { setLoginBusy(false); }
  };

  const openCreate = () => {
    setEditing(null);
    setForm({ fullName: '', rank: '', phone: '', role: 'EFECTIVO' });
    setActivationCode('');
    setDialog('create');
  };

  const openEdit = (user: UserRecord) => {
    setEditing(user);
    setForm({ fullName: user.fullName, rank: user.rank, phone: user.phone, role: user.role as UserForm['role'] });
    setActivationCode('');
    setDialog('edit');
  };

  const saveUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session) return;
    setError('');
    try {
      if (editing) {
        await request(`/api/admin/users/${editing.id}`, session.token, { method: 'PATCH', body: JSON.stringify(form) });
      } else {
        const created = await request<UserRecord & { activationCode: string }>('/api/admin/users', session.token, { method: 'POST', body: JSON.stringify(form) });
        setActivationCode(created.activationCode);
      }
      await loadUsers(session.token);
      if (editing) setDialog(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo guardar la cuenta.'); }
  };

  const updateUser = async (user: UserRecord, changes: { active?: boolean; unlinkDevice?: boolean }) => {
    if (!session) return;
    setError('');
    try {
      const updated = await request<UserRecord & { activationCode?: string }>(`/api/admin/users/${user.id}`, session.token, { method: 'PATCH', body: JSON.stringify(changes) });
      if (updated.activationCode) {
        setEditing(null);
        setActivationCode(updated.activationCode);
        setDialog('create');
      }
      await loadUsers(session.token);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo actualizar la cuenta.'); }
  };

  if (!session) return <main className="login-shell">
    <section className="login-panel">
      <div className="brand-lockup"><div className="brand-mark"><Radio size={22} /></div><span>AND 153 <i>·</i> SISTEMA DE DESPACHO</span></div>
      <p className="eyebrow">ACCESO DE OPERACIONES</p>
      <h1>Administración</h1>
      <p className="muted">Acceso exclusivo para cuentas ADMIN.</p>
      <form className="login-form" onSubmit={signIn}>
        <label>Teléfono<input name="phone" type="tel" inputMode="tel" autoComplete="username" placeholder="51 987 654 321" required /></label>
        <label>Contraseña<input name="password" type="password" autoComplete="current-password" placeholder="Tu contraseña" required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary button-wide" type="submit" disabled={loginBusy}>{loginBusy ? 'Verificando…' : 'Ingresar'}<ArrowUpRight size={17} /></button>
      </form>
      <p className="login-foot"><ShieldCheck size={15} /> Sesión segura · acceso auditado</p>
    </section>
    <aside className="login-side"><div className="side-rule" /><span>AND</span><strong>153</strong><p>COMPAÑÍA DE BOMBEROS<br />ANDAHUAYLAS</p><div className="side-coordinate">13°39′S&nbsp;&nbsp; 73°23′W</div></aside>
  </main>;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand-lockup"><div className="brand-mark"><Radio size={20} /></div><span>AND 153 <i>·</i> DESPACHO</span></div>
      <p className="nav-label">SISTEMA</p>
      <nav aria-label="Navegación principal">
        <button className={`nav-item ${activeTab === 'users' ? 'selected' : ''}`} onClick={() => setActiveTab('users')}><Users size={18} />Efectivos<span className="nav-count">{users.length}</span></button>
        <button className={`nav-item ${activeTab === 'history' ? 'selected' : ''}`} onClick={() => setActiveTab('history')}><Activity size={18} />Bitácora</button>
      </nav>
      <div className="sidebar-bottom"><div className="network-status"><span className={`status-dot ${online ? 'green' : 'red'}`} />{online ? 'Servidor conectado' : 'Sin conexión'}</div><div className="admin-profile"><div className="profile-icon"><CircleUserRound size={18} /></div><div><b>{session.name}</b><small>ADMINISTRADOR</small></div><button className="icon-button" aria-label="Cerrar sesión" title="Cerrar sesión" onClick={logout}><LogOut size={17} /></button></div></div>
    </aside>

    <main className="workspace">
      <header className="topbar"><div className="breadcrumb">OPERACIONES <span>/</span> {activeTab === 'users' ? 'EFECTIVOS' : 'BITÁCORA'}</div><div className="topbar-right"><span className={`connection-pill ${online ? 'connected' : ''}`}><span className="status-dot" />{online ? 'EN LÍNEA' : 'DESCONECTADO'}</span><span className="topbar-date">{new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium' }).format(new Date())}</span></div></header>
      <div className="page-content">
        {error && <div className="notice-error" role="alert"><AlertTriangle size={16} />{error}<button className="icon-button" aria-label="Cerrar" onClick={() => setError('')}><X size={16} /></button></div>}
        {activeTab === 'users' ? <>
          <div className="page-heading"><div><p className="eyebrow">PERSONAL Y DISPOSITIVOS</p><h1>Efectivos</h1><p className="muted">Cuentas, activación y acceso a la aplicación móvil.</p></div><button className="button button-primary" onClick={openCreate}><Plus size={17} />Nueva cuenta</button></div>
          <section className="summary-strip" aria-label="Resumen de cuentas"><div><span>CUENTAS</span><b>{users.length.toString().padStart(2, '0')}</b></div><div><span>ACTIVAS</span><b>{users.filter((u) => u.active).length.toString().padStart(2, '0')}</b></div><div><span>DISPOSITIVOS VINCULADOS</span><b>{users.filter((u) => u.deviceLinked).length.toString().padStart(2, '0')}</b></div></section>
          <div className="section-heading"><h2>Directorio de personal</h2><span>{users.length} REGISTROS</span></div>
          <div className="table-wrap"><table><thead><tr><th>EFECTIVO</th><th>ROL</th><th>TELÉFONO</th><th>DISPOSITIVO</th><th>ESTADO</th><th><span className="sr-only">Acciones</span></th></tr></thead><tbody>
            {users.map((user) => <tr key={user.id} className={!user.active ? 'row-inactive' : ''}><td><div className="person-cell"><div className="person-avatar">{user.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div><div><b>{user.fullName}</b><small>{user.rank}</small></div></div></td><td><span className={`role-tag ${user.role.toLowerCase()}`}>{roleNames[user.role]}</span></td><td className="mono">{user.phone}</td><td><span className={`device-status ${user.deviceLinked ? 'linked' : ''}`}><Smartphone size={14} />{user.deviceLinked ? 'Vinculado' : 'Sin vincular'}</span></td><td><span className={`state-label ${user.active ? 'active' : 'inactive'}`}><span />{user.active ? 'Activo' : 'Revocado'}</span></td><td><div className="row-actions"><button className="icon-button" title="Editar cuenta" aria-label={`Editar ${user.fullName}`} onClick={() => openEdit(user)}><KeyRound size={16} /></button>{user.deviceLinked && <button className="icon-button" title="Desvincular dispositivo" aria-label={`Desvincular ${user.fullName}`} onClick={() => void updateUser(user, { unlinkDevice: true })}><Smartphone size={16} /></button>}<button className={`icon-button ${user.active ? 'danger-hover' : ''}`} title={user.active ? 'Revocar cuenta' : 'Reactivar cuenta'} aria-label={user.active ? `Revocar ${user.fullName}` : `Reactivar ${user.fullName}`} onClick={() => void updateUser(user, { active: !user.active })}>{user.active ? <Trash2 size={16} /> : <BadgeCheck size={16} />}</button></div></td></tr>)}
            {users.length === 0 && <tr><td colSpan={6} className="empty-state">No hay cuentas todavía. Crea la primera para emitir un código de activación.</td></tr>}
          </tbody></table></div>
          <p className="table-note"><ShieldCheck size={14} /> Una cuenta revocada pierde el acceso y deja de recibir alertas de inmediato.</p>
        </> : <>
          <div className="page-heading"><div><p className="eyebrow">REGISTRO OPERATIVO</p><h1>Bitácora de alertas</h1><p className="muted">Despachos emitidos y confirmaciones del personal.</p></div><div className="live-indicator"><span className="status-dot green" />ACTUALIZACIÓN EN VIVO</div></div>
          <div className="section-heading"><h2>Incidentes registrados</h2><span>{history.length} REGISTROS</span></div>
          <div className="history-list">{history.map((alert) => <article className="history-row" key={alert.id}><div className={`incident-icon ${alert.status.toLowerCase()}`}><Bell size={18} /></div><div className="incident-main"><div className="incident-title"><b>{alertNames[alert.type] ?? alert.type}</b><span className={`incident-state ${alert.status.toLowerCase()}`}>{alert.status === 'ACTIVE' ? 'ACTIVA' : alert.status === 'CONTROLLED' ? 'CONTROLADA' : 'FINALIZADA'}</span></div><p>{alert.reference}{alert.note ? ` · ${alert.note}` : ''}</p><div className="incident-meta"><span><CircleUserRound size={13} />{alert.createdByName}</span><span><MapPin size={13} />{alert.location.latitude.toFixed(4)}, {alert.location.longitude.toFixed(4)}</span><span>{prettyDate(alert.createdAt)}</span></div><div className="ack-list">{alert.acknowledgements.length ? alert.acknowledgements.map((ack) => <span key={ack.userId}><Check size={12} />{ack.fullName}<small>{ackNames[ack.status]}</small></span>) : <span className="no-ack">Sin confirmaciones</span>}</div></div><a className="map-link" href={`https://maps.google.com/?q=${alert.location.latitude},${alert.location.longitude}`} target="_blank" rel="noreferrer" aria-label="Abrir ubicación en mapa"><ArrowUpRight size={17} /></a></article>)}{history.length === 0 && <div className="empty-state">La bitácora está vacía. Las alertas emitidas aparecerán aquí.</div>}</div>
        </>}
      </div>
    </main>

    {dialog && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !activationCode) setDialog(null); }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-heading"><div><p className="eyebrow">GESTIÓN DE PERSONAL</p><h2 id="modal-title">{activationCode ? 'Código de activación' : editing ? 'Editar cuenta' : 'Nueva cuenta'}</h2></div><button className="icon-button" aria-label="Cerrar" onClick={() => setDialog(null)}><X size={18} /></button></div>
      {activationCode ? <div className="activation-result"><div className="success-mark"><Check size={21} /></div><p className="muted">Código de un solo uso para activar o volver a vincular el dispositivo. Vence en 72 horas.</p><div className="code-display"><span>{activationCode}</span><button className="icon-button" title="Copiar código" aria-label="Copiar código" onClick={() => void navigator.clipboard.writeText(activationCode)}><Clipboard size={17} /></button></div><button className="button button-primary button-wide" onClick={() => setDialog(null)}>Listo</button></div> : <form className="user-form" onSubmit={saveUser}>
        <label>Nombre completo<input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} minLength={3} maxLength={120} required /></label>
        <div className="form-grid"><label>Grado<input value={form.rank} onChange={(e) => setForm({ ...form, rank: e.target.value })} minLength={2} maxLength={60} required /></label><label>Rol<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as UserForm['role'] })}><option value="EFECTIVO">Efectivo</option><option value="OFICIAL">Oficial</option></select></label></div>
        <label>Teléfono<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} type="tel" inputMode="tel" pattern="\+?[0-9]{7,15}" placeholder="51987654321" required /></label>
        {!editing && <p className="form-hint"><KeyRound size={14} />Se generará un código de activación de un solo uso.</p>}
        <div className="modal-actions"><button className="button button-quiet" type="button" onClick={() => setDialog(null)}>Cancelar</button><button className="button button-primary" type="submit">{editing ? 'Guardar cambios' : 'Crear cuenta'}<ArrowUpRight size={16} /></button></div>
      </form>}
    </section></div>}
  </div>;
}
