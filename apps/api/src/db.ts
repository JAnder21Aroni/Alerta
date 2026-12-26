import 'dotenv/config';
import bcrypt from 'bcryptjs';
import initSqlJs, { type Database as SqlDatabase, type SqlValue } from 'sql.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomInt, randomUUID } from 'node:crypto';
import type {
  AlertAcknowledgement,
  AlertStatus,
  EmergencyAlert,
  EmergencyType,
  SessionUser,
  UserRecord,
  UserRole,
} from '../../../packages/shared/types/index.js';

const databasePath = resolve(process.env.DATABASE_PATH ?? 'data/alerta153.sqlite');
mkdirSync(dirname(databasePath), { recursive: true });

interface StatementResult {
  changes: number;
}

interface DatabaseFacade {
  exec(sql: string): void;
  prepare<T = Record<string, unknown>>(sql: string): {
    get(...params: unknown[]): T | undefined;
    all(...params: unknown[]): T[];
    run(...params: unknown[]): StatementResult;
  };
  close(): void;
}

let sqlite: SqlDatabase;
export let db!: DatabaseFacade;

async function initializeDatabase(): Promise<void> {
  const SQL = await initSqlJs();
  sqlite = existsSync(databasePath) ? new SQL.Database(readFileSync(databasePath)) : new SQL.Database();
  sqlite.run('PRAGMA foreign_keys = ON;');
  const persist = () => writeFileSync(databasePath, Buffer.from(sqlite.export()));
  db = {
    exec(sql) {
      sqlite.run(sql);
      persist();
    },
    prepare<T = Record<string, unknown>>(sql: string) {
      return {
        get(...params) {
          const statement = sqlite.prepare(sql);
          try {
            statement.bind(params as SqlValue[]);
            return statement.step() ? statement.getAsObject() as T : undefined;
          } finally {
            statement.free();
          }
        },
        all(...params) {
          const statement = sqlite.prepare(sql);
          const rows: T[] = [];
          try {
            statement.bind(params as SqlValue[]);
            while (statement.step()) rows.push(statement.getAsObject() as T);
            return rows;
          } finally {
            statement.free();
          }
        },
        run(...params) {
          sqlite.run(sql, params as SqlValue[]);
          const changes = sqlite.getRowsModified();
          persist();
          return { changes };
        },
      };
    },
    close() {
      persist();
      sqlite.close();
    },
  };
}

await initializeDatabase();

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    rank TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('ADMIN', 'OFICIAL', 'EFECTIVO')),
    password_hash TEXT,
    activation_code_hash TEXT,
    activation_expires_at TEXT,
    push_token TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    session_version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS users_push_token_unique
    ON users(push_token) WHERE push_token IS NOT NULL;
  CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    reference TEXT NOT NULL,
    note TEXT,
    location TEXT NOT NULL,
    client_id TEXT UNIQUE,
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CONTROLLED', 'FINISHED')),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    closed_at TEXT
  );
  CREATE TABLE IF NOT EXISTS acknowledgements (
    alert_id TEXT NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    status TEXT NOT NULL CHECK (status IN ('GOING_TO_STATION', 'GOING_TO_SCENE', 'UNAVAILABLE')),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (alert_id, user_id)
  );
`);
const alertColumns = db.prepare<{ name: string }>('PRAGMA table_info(alerts)').all();
if (!alertColumns.some((column) => column.name === 'client_id')) {
  db.exec('ALTER TABLE alerts ADD COLUMN client_id TEXT; CREATE UNIQUE INDEX IF NOT EXISTS alerts_client_id_unique ON alerts(client_id);');
}

interface UserRow {
  id: string;
  full_name: string;
  rank: string;
  phone: string;
  role: UserRole;
  password_hash: string | null;
  activation_code_hash: string | null;
  activation_expires_at: string | null;
  push_token: string | null;
  active: number;
  session_version: number;
  created_at: string;
}

interface AlertRow {
  id: string;
  type: EmergencyType;
  reference: string;
  note: string | null;
  location: string;
  status: AlertStatus;
  created_by: string;
  created_at: string;
  closed_at: string | null;
  created_by_name: string;
}

export interface AuthenticatedUser extends SessionUser {
  sessionVersion: number;
}

function sessionUser(row: UserRow): AuthenticatedUser {
  return {
    id: row.id,
    fullName: row.full_name,
    rank: row.rank,
    phone: row.phone,
    role: row.role,
    deviceLinked: row.push_token !== null,
    sessionVersion: row.session_version,
  };
}

export function findUserByPhone(phone: string): (UserRow & { session: AuthenticatedUser }) | undefined {
  const row = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone) as UserRow | undefined;
  return row ? { ...row, session: sessionUser(row) } : undefined;
}

export function findUserById(id: string): (UserRow & { session: AuthenticatedUser }) | undefined {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  return row ? { ...row, session: sessionUser(row) } : undefined;
}

export async function ensureAdmin(): Promise<void> {
  const phone = process.env.ADMIN_PHONE?.trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!phone || !password || password.length < 12) {
    throw new Error('Configure ADMIN_PHONE y ADMIN_PASSWORD (mínimo 12 caracteres) en el entorno.');
  }
  const existing = findUserByPhone(phone);
  if (existing) {
    if (existing.role !== 'ADMIN') throw new Error('ADMIN_PHONE ya pertenece a una cuenta no administradora.');
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  db.prepare(`INSERT INTO users (id, full_name, rank, phone, role, password_hash, created_at)
    VALUES (?, ?, ?, ?, 'ADMIN', ?, ?)`)
    .run(randomUUID(), 'Administrador del sistema', 'ADMIN', phone, passwordHash, new Date().toISOString());
}

export interface AdminUserRow extends UserRecord {
  activationCode?: string;
}

export async function createManagedUser(input: {
  fullName: string;
  rank: string;
  phone: string;
  role: 'OFICIAL' | 'EFECTIVO';
}): Promise<AdminUserRow> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const codeHash = await bcrypt.hash(code, 10);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(`INSERT INTO users
    (id, full_name, rank, phone, role, activation_code_hash, activation_expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, input.fullName.trim(), input.rank.trim(), input.phone.trim(), input.role, codeHash,
      new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(), createdAt);
  return {
    id,
    fullName: input.fullName.trim(),
    rank: input.rank.trim(),
    phone: input.phone.trim(),
    role: input.role,
    deviceLinked: false,
    active: true,
    createdAt,
    activationCode: code,
  };
}

export function listManagedUsers(): AdminUserRow[] {
  const rows = db.prepare<UserRow>(`SELECT * FROM users WHERE role != 'ADMIN' ORDER BY full_name COLLATE NOCASE`).all();
  return rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    rank: row.rank,
    phone: row.phone,
    role: row.role,
    deviceLinked: row.push_token !== null,
    active: row.active === 1,
    createdAt: row.created_at,
  }));
}

export async function verifyActivationCode(phone: string, code: string): Promise<string> {
  const user = findUserByPhone(phone);
  if (!user || !user.active || user.role === 'ADMIN' || !user.activation_code_hash ||
    !user.activation_expires_at || new Date(user.activation_expires_at).getTime() < Date.now() ||
    !(await bcrypt.compare(code, user.activation_code_hash))) {
    throw new Error('Código inválido o vencido.');
  }
  return user.id;
}

export async function activateAccount(input: {
  userId: string;
  password: string;
  pushToken: string;
}): Promise<AuthenticatedUser> {
  const user = findUserById(input.userId);
  if (!user || !user.active || user.role === 'ADMIN' || !user.activation_code_hash ||
    !user.activation_expires_at || new Date(user.activation_expires_at).getTime() < Date.now()) {
    throw new Error('Código inválido o vencido.');
  }
  const existingToken = db.prepare('SELECT id FROM users WHERE push_token = ? AND id != ?').get(input.pushToken, user.id);
  if (existingToken) throw new Error('Este dispositivo ya está vinculado a otra cuenta.');
  const passwordHash = await bcrypt.hash(input.password, 12);
  const result = db.prepare(`UPDATE users SET password_hash = ?, activation_code_hash = NULL,
    activation_expires_at = NULL, push_token = ?, session_version = session_version + 1
    WHERE id = ? AND push_token IS NULL AND activation_code_hash IS NOT NULL`)
    .run(passwordHash, input.pushToken, user.id);
  if (!result.changes) throw new Error('Código inválido o vencido.');
  return findUserById(user.id)!.session;
}

export async function updateManagedUser(id: string, input: {
  fullName?: string;
  rank?: string;
  phone?: string;
  role?: 'OFICIAL' | 'EFECTIVO';
  active?: boolean;
  unlinkDevice?: boolean;
}): Promise<AdminUserRow | undefined> {
  const current = findUserById(id);
  if (!current || current.role === 'ADMIN') return undefined;
  const nextActive = input.active ?? current.active === 1;
  const unlink = input.unlinkDevice === true || !nextActive;
  const needsNewActivation = input.unlinkDevice === true || (input.active === true && current.active === 0);
  const activationCode = needsNewActivation ? String(randomInt(0, 1_000_000)).padStart(6, '0') : undefined;
  const activationHash = activationCode ? await bcrypt.hash(activationCode, 10) : null;
  const activationExpiry = activationCode ? new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString() : null;
  const invalidatesSession = unlink || nextActive !== (current.active === 1) || (input.role !== undefined && input.role !== current.role);
  const updated = db.prepare(`UPDATE users SET
    full_name = COALESCE(?, full_name), rank = COALESCE(?, rank),
    phone = COALESCE(?, phone), role = COALESCE(?, role), active = ?,
    push_token = CASE WHEN ? THEN NULL ELSE push_token END,
    password_hash = CASE WHEN ? THEN NULL ELSE password_hash END,
    activation_code_hash = COALESCE(?, activation_code_hash),
    activation_expires_at = COALESCE(?, activation_expires_at),
    session_version = session_version + CASE WHEN ? THEN 1 ELSE 0 END
    WHERE id = ?`)
    .run(input.fullName?.trim() || null, input.rank?.trim() || null, input.phone?.trim() || null,
      input.role ?? null, nextActive ? 1 : 0, unlink ? 1 : 0, needsNewActivation ? 1 : 0,
      activationHash, activationExpiry, invalidatesSession ? 1 : 0, id);
  if (updated.changes === 0) return undefined;
  const user = listManagedUsers().find((item) => item.id === id);
  return user ? { ...user, ...(activationCode ? { activationCode } : {}) } : undefined;
}

export function listActivePushTokens(): string[] {
  const rows = db.prepare(`SELECT push_token FROM users
    WHERE role = 'EFECTIVO' AND active = 1 AND push_token IS NOT NULL`).all() as { push_token: string }[];
  return rows.map((row) => row.push_token);
}

export function createAlert(input: {
  clientId?: string;
  type: EmergencyType;
  reference: string;
  note?: string;
  location: { latitude: number; longitude: number };
}, creator: AuthenticatedUser): EmergencyAlert {
  if (input.clientId) {
    const existing = db.prepare<{ id: string }>('SELECT id FROM alerts WHERE client_id = ?').get(input.clientId);
    if (existing) return getAlert(existing.id)!;
  }
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(`INSERT INTO alerts (id, type, reference, note, location, client_id, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`)
    .run(id, input.type, input.reference.trim(), input.note?.trim() || null,
      JSON.stringify(input.location), input.clientId ?? null, creator.id, createdAt);
  return getAlert(id)!;
}

export function getAlertByClientId(clientId: string): EmergencyAlert | undefined {
  const row = db.prepare<{ id: string }>('SELECT id FROM alerts WHERE client_id = ?').get(clientId);
  return row ? getAlert(row.id) : undefined;
}

export function getAlert(id: string): EmergencyAlert | undefined {
  const row = db.prepare(`SELECT a.*, u.full_name AS created_by_name FROM alerts a
    JOIN users u ON u.id = a.created_by WHERE a.id = ?`).get(id) as AlertRow | undefined;
  if (!row) return undefined;
  const acknowledgements = db.prepare(`SELECT x.user_id, u.full_name, u.rank, x.status, x.updated_at
    FROM acknowledgements x JOIN users u ON u.id = x.user_id
    WHERE x.alert_id = ? ORDER BY x.updated_at`).all(id) as {
      user_id: string;
      full_name: string;
      rank: string;
      status: AlertAcknowledgement['status'];
      updated_at: string;
    }[];
  return {
    id: row.id,
    type: row.type,
    reference: row.reference,
    note: row.note,
    location: JSON.parse(row.location) as EmergencyAlert['location'],
    status: row.status,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    closedAt: row.closed_at,
    acknowledgements: acknowledgements.map((ack) => ({
      userId: ack.user_id,
      fullName: ack.full_name,
      rank: ack.rank,
      status: ack.status,
      updatedAt: ack.updated_at,
    })),
  };
}

export function listAlerts(activeOnly = false): EmergencyAlert[] {
  const rows = db.prepare(`SELECT id FROM alerts ${activeOnly ? "WHERE status = 'ACTIVE'" : ''}
    ORDER BY created_at DESC`).all() as { id: string }[];
  return rows.map((row) => getAlert(row.id)!).filter(Boolean);
}

export function acknowledgeAlert(id: string, userId: string, status: AlertAcknowledgement['status']): EmergencyAlert | undefined {
  if (!db.prepare("SELECT 1 FROM alerts WHERE id = ? AND status = 'ACTIVE'").get(id)) return undefined;
  db.prepare(`INSERT INTO acknowledgements (alert_id, user_id, status, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(alert_id, user_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`)
    .run(id, userId, status, new Date().toISOString());
  return getAlert(id);
}

export function closeAlert(id: string, status: Exclude<AlertStatus, 'ACTIVE'>): EmergencyAlert | undefined {
  const result = db.prepare(`UPDATE alerts SET status = ?, closed_at = ?
    WHERE id = ? AND status = 'ACTIVE'`).run(status, new Date().toISOString(), id);
  return result.changes ? getAlert(id) : undefined;
}
