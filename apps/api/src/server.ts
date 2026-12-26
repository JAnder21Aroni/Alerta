import 'dotenv/config';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { Expo } from 'expo-server-sdk';
import { createServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import type { ClientToServerEvents, ServerToClientEvents } from '../../../packages/shared/types/index.js';
import { acknowledgeAlert, activateAccount, closeAlert, createAlert, createManagedUser, db, ensureAdmin, findUserById, findUserByPhone, getAlertByClientId, listActivePushTokens, listAlerts, listManagedUsers, updateManagedUser, verifyActivationCode } from './db.js';
import { authenticateToken, createActivationToken, createToken, requireAuth, requireRole, verifyActivationToken } from './auth.js';
import { sendEmergencyPush } from './push.js';

const app = express();
const httpServer = createServer(app);
const io = new SocketServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',') },
});
const port = Number(process.env.PORT ?? 4000);

app.use(helmet());
app.use(cors({ origin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',') }));
app.use(express.json({ limit: '64kb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));

const passwordSchema = z.string().min(10).max(72).regex(/[a-z]/, 'Incluye una minúscula.').regex(/[A-Z]/, 'Incluye una mayúscula.').regex(/[0-9]/, 'Incluye un número.');
const phoneSchema = z.string().trim().regex(/^\+?[0-9]{7,15}$/);
const expoTokenSchema = z.string().min(8).max(512).refine((value) => Expo.isExpoPushToken(value), 'Token Expo inválido.');
const emergencyTypes = ['INCENDIO_ESTRUCTURAL', 'INCENDIO_VEHICULAR', 'RESCATE', 'FUGA_GAS', 'EMERGENCIA_MEDICA'] as const;
const ackStatuses = ['GOING_TO_STATION', 'GOING_TO_SCENE', 'UNAVAILABLE'] as const;
const validate = <T,>(schema: z.ZodType<T>, value: unknown): T => schema.parse(value);

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const input = validate(z.object({ phone: phoneSchema, password: z.string().min(1).max(72), pushToken: expoTokenSchema.optional() }), req.body);
    const account = findUserByPhone(input.phone);
    const valid = account?.password_hash ? await bcrypt.compare(input.password, account.password_hash) : false;
    if (!account || !valid || !account.active) {
      res.status(401).json({ error: 'Teléfono o contraseña incorrectos.' });
      return;
    }
    if (account.role !== 'ADMIN' && account.push_token !== input.pushToken) {
      res.status(403).json({ error: 'Esta cuenta está vinculada a otro dispositivo. Solicita al administrador un nuevo código de activación.' });
      return;
    }
    res.json({ token: createToken(account.session), user: account.session });
  } catch (error) { next(error); }
});

app.post('/api/auth/activation/verify', async (req, res, next) => {
  try {
    const input = validate(z.object({
      phone: phoneSchema,
      code: z.string().regex(/^\d{6}$/),
    }), req.body);
    const userId = await verifyActivationCode(input.phone, input.code);
    res.json({ activationToken: createActivationToken(userId) });
  } catch (error) {
    if (error instanceof Error && error.message === 'Código inválido o vencido.') {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
});

app.post('/api/auth/activate', async (req, res, next) => {
  try {
    const input = validate(z.object({
      activationToken: z.string().min(20),
      password: passwordSchema,
      pushToken: expoTokenSchema,
    }), req.body);
    const userId = verifyActivationToken(input.activationToken);
    if (!userId) {
      res.status(400).json({ error: 'La validación venció. Ingresa nuevamente tu código.' });
      return;
    }
    const user = await activateAccount({ userId, password: input.password, pushToken: input.pushToken });
    res.status(201).json({ token: createToken(user), user });
  } catch (error) {
    if (error instanceof Error && error.message === 'Código inválido o vencido.') {
      res.status(400).json({ error: error.message });
      return;
    }
    if (error instanceof Error && error.message.includes('ya está vinculado')) {
      res.status(409).json({ error: error.message });
      return;
    }
    next(error);
  }
});

app.get('/api/alerts', requireAuth, (req, res) => {
  res.json(listAlerts(req.query.active === 'true'));
});

app.post('/api/alerts', requireAuth, requireRole('OFICIAL'), async (req, res, next) => {
  try {
    const input = validate(z.object({
      clientId: z.string().min(8).max(80).optional(),
      type: z.enum(emergencyTypes),
      reference: z.string().trim().min(3).max(120),
      note: z.string().trim().max(500).optional(),
      location: z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      }),
    }), req.body);
    const existing = input.clientId ? getAlertByClientId(input.clientId) : undefined;
    const alert = existing ?? createAlert(input, req.user!);
    if (!existing) {
      io.emit('alert:new', alert);
      void sendEmergencyPush(listActivePushTokens(), alert);
    }
    res.status(201).json(alert);
  } catch (error) { next(error); }
});

app.post('/api/alerts/:id/ack', requireAuth, requireRole('EFECTIVO'), (req, res, next) => {
  try {
    const input = validate(z.object({ status: z.enum(ackStatuses) }), req.body);
    const alert = acknowledgeAlert(String(req.params.id), req.user!.id, input.status);
    if (!alert) {
      res.status(404).json({ error: 'Alerta no encontrada o ya cerrada.' });
      return;
    }
    io.emit('alert:updated', alert);
    res.json(alert);
  } catch (error) { next(error); }
});

app.patch('/api/alerts/:id/close', requireAuth, requireRole('OFICIAL'), (req, res, next) => {
  try {
    const input = validate(z.object({ status: z.enum(['CONTROLLED', 'FINISHED']) }), req.body);
    const alert = closeAlert(String(req.params.id), input.status);
    if (!alert) {
      res.status(404).json({ error: 'Alerta no encontrada o ya cerrada.' });
      return;
    }
    io.emit('alert:closed', alert);
    res.json(alert);
  } catch (error) { next(error); }
});

app.get('/api/admin/users', requireAuth, requireRole('ADMIN'), (_req, res) => {
  res.json(listManagedUsers());
});

app.post('/api/admin/users', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const input = validate(z.object({
      fullName: z.string().trim().min(3).max(120),
      rank: z.string().trim().min(2).max(60),
      phone: phoneSchema,
      role: z.enum(['OFICIAL', 'EFECTIVO']),
    }), req.body);
    res.status(201).json(await createManagedUser(input));
  } catch (error) { next(error); }
});

app.patch('/api/admin/users/:id', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const input = validate(z.object({
      fullName: z.string().trim().min(3).max(120).optional(),
      rank: z.string().trim().min(2).max(60).optional(),
      phone: phoneSchema.optional(),
      role: z.enum(['OFICIAL', 'EFECTIVO']).optional(),
      active: z.boolean().optional(),
      unlinkDevice: z.boolean().optional(),
    }).refine((body) => Object.keys(body).length > 0, 'Incluye al menos un campo.'), req.body);
    const user = await updateManagedUser(String(req.params.id), input);
    if (!user) {
      res.status(404).json({ error: 'Cuenta no encontrada.' });
      return;
    }
    if (input.unlinkDevice || input.active === false || input.active === true || input.role) {
      io.in(`user:${user.id}`).disconnectSockets(true);
    }
    res.json(user);
  } catch (error) { next(error); }
});

app.get('/api/admin/history', requireAuth, requireRole('ADMIN'), (_req, res) => {
  res.json(listAlerts());
});

io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string') return next(new Error('No autorizado'));
    const account = authenticateToken(token);
    if (!account) return next(new Error('Sesión revocada'));
    socket.data.userId = account.id;
    socket.join(`user:${account.id}`);
    next();
  } catch { next(new Error('No autorizado')); }
});

io.on('connection', (socket) => {
  socket.on('alerts:subscribe', () => {
    for (const alert of listAlerts(true)) socket.emit('alert:new', alert);
  });
});

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: 'Datos inválidos.', details: error.flatten().fieldErrors });
    return;
  }
  const message = error instanceof Error ? error.message : 'Error interno.';
  if (message.includes('UNIQUE constraint failed: users.phone')) {
    res.status(409).json({ error: 'Ya existe una cuenta con ese teléfono.' });
    return;
  }
  if (message.includes('UNIQUE constraint failed: users.push_token')) {
    res.status(409).json({ error: 'Este dispositivo ya está vinculado a otra cuenta.' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Error interno del servidor.' });
};
app.use(errorHandler);

await ensureAdmin();
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Alerta153 API escuchando en http://localhost:${port}`);
});

process.on('SIGINT', () => {
  db.close();
  httpServer.close(() => process.exit(0));
});
process.on('SIGTERM', () => {
  db.close();
  httpServer.close(() => process.exit(0));
});
