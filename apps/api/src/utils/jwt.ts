import jwt, { type SignOptions } from 'jsonwebtoken';
import crypto from 'node:crypto';
import type { ActorType } from '@spotmypic/shared-types';

export interface AccessTokenPayload {
  sub: string;
  actorType: ActorType;
  studioId: string | null;
  roleSlug: string | null;
  deviceId?: string;
  tokenType: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  actorType: ActorType;
  studioId: string | null;
  deviceId?: string;
  familyId: string;
  jti: string;
  tokenType: 'refresh';
}

export function parseDurationToSeconds(expr: string, fallbackSeconds: number): number {
  const match = /^(\d+)([smhd])$/.exec(expr.trim());
  if (!match) return fallbackSeconds;
  const amount = Number(match[1]);
  const unit = match[2];
  switch (unit) {
    case 's':
      return amount;
    case 'm':
      return amount * 60;
    case 'h':
      return amount * 3600;
    case 'd':
      return amount * 86400;
    default:
      return fallbackSeconds;
  }
}

export function signAccessToken(
  payload: Omit<AccessTokenPayload, 'tokenType'>,
  secret: string,
  expiresIn: string
): string {
  const options: SignOptions = {
    expiresIn: expiresIn as SignOptions['expiresIn'],
    algorithm: 'HS256',
  };
  return jwt.sign({ ...payload, tokenType: 'access' }, secret, options);
}

export function signRefreshToken(
  payload: Omit<RefreshTokenPayload, 'tokenType' | 'jti'>,
  secret: string,
  expiresIn: string
): string {
  const options: SignOptions = {
    expiresIn: expiresIn as SignOptions['expiresIn'],
    algorithm: 'HS256',
  };
  return jwt.sign(
    { ...payload, jti: crypto.randomUUID(), tokenType: 'refresh' },
    secret,
    options
  );
}

export function verifyAccessToken(token: string, secret: string): AccessTokenPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] }) as AccessTokenPayload;
  if (decoded.tokenType !== 'access') {
    throw new Error('Invalid token type');
  }
  return decoded;
}

export function verifyRefreshToken(token: string, secret: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] }) as RefreshTokenPayload;
  if (decoded.tokenType !== 'refresh' || !decoded.familyId) {
    throw new Error('Invalid refresh token');
  }
  return decoded;
}
