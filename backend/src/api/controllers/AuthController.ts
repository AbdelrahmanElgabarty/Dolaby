import { NextFunction, Request, Response } from 'express';
import { ValidationError } from '../../domain/errors/AppError';
import { AccountChanges, AuthService, REFRESH_TTL_MS } from '../../services/auth/AuthService';
import { PasskeyService } from '../../services/auth/PasskeyService';
import { currentUserId } from '../middleware/authenticate';

// Reads email and password from a request body and rejects anything that is not text.
function credentialsFrom(body: unknown): { email: string; password: string } {
  const { email, password } = (body ?? {}) as Record<string, unknown>;
  if (typeof email !== 'string' || typeof password !== 'string') {
    throw new ValidationError('Email and password are required');
  }
  return { email, password };
}

// Only these five fields are read; anything else in the body (such as an id) is ignored.
function accountChangesFrom(body: unknown): AccountChanges {
  const { email, newPassword, currentPassword, name, avatarUrl } = (body ?? {}) as Record<string, unknown>;
  if (typeof currentPassword !== 'string' || currentPassword === '') {
    throw new ValidationError('Current password is required');
  }
  if (email !== undefined && typeof email !== 'string') {
    throw new ValidationError('Email must be text');
  }
  if (newPassword !== undefined && typeof newPassword !== 'string') {
    throw new ValidationError('New password must be text');
  }
  if (name !== undefined && typeof name !== 'string') {
    throw new ValidationError('Name must be text');
  }
  if (avatarUrl !== undefined && avatarUrl !== null && typeof avatarUrl !== 'string') {
    throw new ValidationError('The picture link must be text');
  }
  return { currentPassword, email, newPassword, name, avatarUrl };
}

const REFRESH_COOKIE_NAME = 'dolaby_refresh';
export const REFRESH_MAX_AGE_MS = REFRESH_TTL_MS;

function refreshCookieOptions() {
  const rawSameSite = (process.env.COOKIE_SAMESITE ?? 'lax').trim().toLowerCase();
  const sameSite: 'lax' | 'none' | 'strict' =
    rawSameSite === 'none' || rawSameSite === 'strict' ? rawSameSite : 'lax';
  // Browsers reject SameSite=None cookies unless Secure is also set.
  const secure = sameSite === 'none' || process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/auth',
  };
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    ...refreshCookieOptions(),
    maxAge: REFRESH_MAX_AGE_MS,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions());
}

function rpContextFrom(req: Request): { rpID: string; expectedOrigin: string } {
  const host = req.hostname;
  const proto =
    req.headers['x-forwarded-proto'] === 'https' || req.secure || process.env.NODE_ENV === 'production'
      ? 'https'
      : 'http';
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const portSuffix =
    req.headers.host && req.headers.host.includes(':') && host === 'localhost'
      ? `:${req.headers.host.split(':')[1]}`
      : '';
  const expectedOrigin = originHeader || `${proto}://${host}${portSuffix}`;
  return { rpID: host, expectedOrigin };
}

export class AuthController {
  constructor(
    private readonly service: AuthService,
    private readonly passkeys?: PasskeyService
  ) {}

  register = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = credentialsFrom(req.body);
      const name = (req.body as Record<string, unknown>).name;
      if (name !== undefined && typeof name !== 'string') {
        throw new ValidationError('Name must be text');
      }
      res.status(201).json(await this.service.register(email, password, name));
    } catch (err) {
      next(err);
    }
  };

  me = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await this.service.getAccount(currentUserId(req)));
    } catch (err) {
      next(err);
    }
  };

  updateMe = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = currentUserId(req);
      const changes = accountChangesFrom(req.body);
      const account = await this.service.updateAccount(userId, changes);
      // F2: Password change revoked all prior refresh tokens; issue a fresh session for this device.
      if (changes.newPassword !== undefined) {
        const session = await this.service.issueSessionForUserId(userId);
        if (session.refreshToken) {
          setRefreshCookie(res, session.refreshToken);
        }
      }
      res.json(account);
    } catch (err) {
      next(err);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = credentialsFrom(req.body);
      const result = await this.service.login(email, password);
      if (result.refreshToken) {
        setRefreshCookie(res, result.refreshToken);
      }
      res.json({ token: result.token, user: result.user });
    } catch (err) {
      next(err);
    }
  };

  refresh = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (process.env.COOKIE_SAMESITE !== 'none' && req.headers['sec-fetch-site'] === 'cross-site') {
        res.status(403).json({ error: { message: 'Cross-site request blocked' } });
        return;
      }
      const raw = (req.cookies as Record<string, string | undefined> | undefined)?.[
        REFRESH_COOKIE_NAME
      ];
      const result = await this.service.refresh(raw ?? '');
      if (result.refreshToken) {
        setRefreshCookie(res, result.refreshToken);
      }
      res.json({ token: result.token, user: result.user });
    } catch (err) {
      next(err);
    }
  };

  logout = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (process.env.COOKIE_SAMESITE !== 'none' && req.headers['sec-fetch-site'] === 'cross-site') {
        res.status(403).json({ error: { message: 'Cross-site request blocked' } });
        return;
      }
      const raw = (req.cookies as Record<string, string | undefined> | undefined)?.[
        REFRESH_COOKIE_NAME
      ];
      await this.service.logout(raw);
      clearRefreshCookie(res);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  };

  private requirePasskeys(): PasskeyService {
    if (!this.passkeys) {
      throw new ValidationError('Passkeys are not configured');
    }
    return this.passkeys;
  }

  listPasskeys = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await this.requirePasskeys().listForUser(currentUserId(req)));
    } catch (err) {
      next(err);
    }
  };

  deletePasskey = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ValidationError('Invalid passkey id');
      }
      await this.requirePasskeys().deleteForUser(currentUserId(req), id);
      res.json({ id });
    } catch (err) {
      next(err);
    }
  };

  passkeyRegisterOptions = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rpID } = rpContextFrom(req);
      res.json(await this.requirePasskeys().startRegistration(currentUserId(req), rpID));
    } catch (err) {
      next(err);
    }
  };

  passkeyRegisterVerify = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rpID, expectedOrigin } = rpContextFrom(req);
      const { challengeId, response, deviceName } = (req.body ?? {}) as Record<string, unknown>;
      if (typeof challengeId !== 'string' || !response || typeof response !== 'object') {
        throw new ValidationError('Challenge ID and passkey response are required');
      }
      const created = await this.requirePasskeys().finishRegistration(
        currentUserId(req),
        challengeId,
        response as Parameters<PasskeyService['finishRegistration']>[2],
        typeof deviceName === 'string' ? deviceName : 'This device',
        expectedOrigin,
        rpID
      );
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  };

  passkeyLoginOptions = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rpID } = rpContextFrom(req);
      res.json(await this.requirePasskeys().startAuthentication(rpID));
    } catch (err) {
      next(err);
    }
  };

  passkeyLoginVerify = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { rpID, expectedOrigin } = rpContextFrom(req);
      const { challengeId, response } = (req.body ?? {}) as Record<string, unknown>;
      if (typeof challengeId !== 'string' || !response || typeof response !== 'object') {
        throw new ValidationError('Challenge ID and passkey response are required');
      }
      const result = await this.requirePasskeys().finishAuthentication(
        challengeId,
        response as Parameters<PasskeyService['finishAuthentication']>[1],
        expectedOrigin,
        rpID
      );
      if (result.refreshToken) {
        setRefreshCookie(res, result.refreshToken);
      }
      res.json({ token: result.token, user: result.user });
    } catch (err) {
      next(err);
    }
  };
}