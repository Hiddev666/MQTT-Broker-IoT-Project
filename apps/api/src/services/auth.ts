import bcrypt from 'bcryptjs';
import { AuditAction } from '@smartbox/contracts';
import type { ApiConfig } from '../config/index.js';
import { hmacHex, randomToken, safeEqualString, sha256Hex } from '../domain/crypto.js';
import { Errors } from '../errors.js';
import type { BackendRepository, UserRecord } from '../types.js';

export const SESSION_COOKIE_NAME = 'smartbox_session';
export const CSRF_COOKIE_NAME = 'smartbox_csrf';
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

export interface AuthenticatedPrincipal {
  user: UserRecord;
  sessionTokenHash: string;
  sessionToken: string;
}

export interface AuthUser {
  id: string;
  email: string;
  role: 'OWNER';
}

export function toAuthUser(user: UserRecord): AuthUser {
  return { id: user.id, email: user.email, role: user.role };
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function createSessionCookieValue(token: string, secret: string): string {
  return `${token}.${hmacHex(secret, token)}`;
}

export function parseSessionCookieValue(
  value: string | undefined,
  secret: string,
): string | null {
  if (!value) return null;
  const separator = value.lastIndexOf('.');
  if (separator <= 0) return null;
  const token = value.slice(0, separator);
  const signature = value.slice(separator + 1);
  const expected = hmacHex(secret, token);
  if (!safeEqualString(expected, signature)) return null;
  return token;
}

export class AuthService {
  constructor(
    private readonly repository: BackendRepository,
    private readonly config: ApiConfig,
  ) {}

  async login(email: string, password: string): Promise<{
    user: AuthUser;
    sessionCookieValue: string;
    csrfToken: string;
    expiresAt: string;
  }> {
    const user = await this.repository.findOwnerByEmail(email);
    if (!user || user.email.toLowerCase() !== email.toLowerCase()) {
      // Never disclose whether the account exists.
      throw Errors.unauthorized('Invalid email or password');
    }
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw Errors.unauthorized('Invalid email or password');
    }

    const token = randomToken(32);
    const tokenHash = sha256Hex(token);
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
    await this.repository.createSession(user.id, tokenHash, expiresAt);
    await this.repository.appendAudit({
      action: AuditAction.LOGIN,
      actorUserId: user.id,
      deliveryId: null,
      deviceId: null,
      details: { result: 'SUCCESS' },
    });

    return {
      user: toAuthUser(user),
      sessionCookieValue: createSessionCookieValue(token, this.config.sessionSecret),
      csrfToken: randomToken(24),
      expiresAt,
    };
  }

  async authenticate(cookieValue: string | undefined): Promise<AuthenticatedPrincipal> {
    const token = parseSessionCookieValue(cookieValue, this.config.sessionSecret);
    if (!token) throw Errors.unauthorized();

    const tokenHash = sha256Hex(token);
    const session = await this.repository.getSession(tokenHash);
    if (!session) throw Errors.unauthorized('Session expired or invalid');

    const user = await this.repository.findUserById(session.userId);
    if (!user) throw Errors.unauthorized('Session owner no longer exists');
    return { user, sessionTokenHash: tokenHash, sessionToken: token };
  }

  async logout(principal: AuthenticatedPrincipal): Promise<void> {
    await this.repository.deleteSession(principal.sessionTokenHash);
    await this.repository.appendAudit({
      action: AuditAction.LOGOUT,
      actorUserId: principal.user.id,
      deliveryId: null,
      deviceId: null,
      details: { result: 'SUCCESS' },
    });
  }
}

