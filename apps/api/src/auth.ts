import 'dotenv/config';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { UserRole } from '../../../packages/shared/types/index.js';
import { findUserById, type AuthenticatedUser } from './db.js';

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error('JWT_SECRET debe tener al menos 32 caracteres.');
}

interface TokenClaims extends jwt.JwtPayload {
  sub: string;
  version: number;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function createToken(user: AuthenticatedUser): string {
  return jwt.sign({ version: user.sessionVersion, role: user.role }, jwtSecret!, {
    subject: user.id,
    expiresIn: '8h',
  });
}

export function createActivationToken(userId: string): string {
  return jwt.sign({ purpose: 'activation' }, jwtSecret!, { subject: userId, expiresIn: '10m' });
}

export function verifyActivationToken(token: string): string | undefined {
  try {
    const claims = jwt.verify(token, jwtSecret!) as jwt.JwtPayload & { purpose?: string };
    return claims.purpose === 'activation' && typeof claims.sub === 'string' ? claims.sub : undefined;
  } catch {
    return undefined;
  }
}

export function authenticateToken(token: string): AuthenticatedUser | undefined {
  try {
    const claims = jwt.verify(token, jwtSecret!) as TokenClaims;
    const user = findUserById(claims.sub);
    if (!user || !user.active || claims.version !== user.session.sessionVersion || claims.role !== user.role) {
      return undefined;
    }
    return user.session;
  } catch {
    return undefined;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticación requerida.' });
    return;
  }
  const user = authenticateToken(header.slice(7));
  if (!user) {
    res.status(401).json({ error: 'Sesión inválida, revocada o vencida.' });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'No autorizado para esta operación.' });
      return;
    }
    next();
  };
}
