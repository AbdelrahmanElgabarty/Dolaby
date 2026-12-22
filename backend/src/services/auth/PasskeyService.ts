import crypto from 'crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { Clock, SystemClock } from '../../domain/Clock';
import { NotFoundError, UnauthorizedError, ValidationError } from '../../domain/errors/AppError';
import { PgQueryable } from '../../repositories/implementations/pg/PgClient';
import { IUserRepository } from '../../repositories/interfaces/IUserRepository';
import { AuthService, LoginResult } from './AuthService';

interface PasskeyRow {
  id: number;
  user_id: number;
  credential_id: string;
  public_key: string;
  counter: number;
  transports: string | null;
  device_name: string;
  created_at: string | Date;
}

export interface PasskeySummary {
  id: number;
  deviceName: string;
  createdAt: string;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export class PasskeyService {
  constructor(
    private readonly pg: PgQueryable | undefined,
    private readonly users: IUserRepository,
    private readonly authService: AuthService,
    private readonly clock: Clock = new SystemClock()
  ) {}

  private requirePg(): PgQueryable {
    if (!this.pg) {
      throw new ValidationError('Passkeys require PostgreSQL storage');
    }
    return this.pg;
  }

  async listForUser(userId: number): Promise<PasskeySummary[]> {
    const pg = this.requirePg();
    const res = await pg.query<PasskeyRow>(
      `SELECT id, device_name, created_at FROM passkeys WHERE user_id = $1 ORDER BY id DESC`,
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id,
      deviceName: r.device_name,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async deleteForUser(userId: number, passkeyId: number): Promise<void> {
    const pg = this.requirePg();
    const res = await pg.query(`DELETE FROM passkeys WHERE id = $1 AND user_id = $2`, [
      passkeyId,
      userId,
    ]);
    if ((res.rowCount ?? 0) === 0) {
      throw new NotFoundError('Passkey not found');
    }
  }

  async startRegistration(userId: number, rpID: string) {
    const pg = this.requirePg();
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundError('User not found');

    const existing = await pg.query<Pick<PasskeyRow, 'credential_id' | 'transports'>>(
      `SELECT credential_id, transports FROM passkeys WHERE user_id = $1`,
      [userId]
    );

    const options = await generateRegistrationOptions({
      rpName: 'Dolaby',
      rpID,
      userName: user.email,
      userDisplayName: user.name || user.email,
      userID: Buffer.from(String(user.id)),
      attestationType: 'none',
      excludeCredentials: existing.rows.map((row) => ({
        id: row.credential_id,
        transports: row.transports
          ? (row.transports.split(',') as AuthenticatorTransport[])
          : undefined,
      })),
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
        authenticatorAttachment: 'platform',
      },
    });

    const challengeId = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(this.clock.now().getTime() + CHALLENGE_TTL_MS).toISOString();
    await pg.query(
      `INSERT INTO webauthn_challenges (id, challenge, user_id, purpose, expires_at)
       VALUES ($1, $2, $3, 'register', $4)`,
      [challengeId, options.challenge, userId, expiresAt]
    );

    return { challengeId, options };
  }

  async finishRegistration(
    userId: number,
    challengeId: string,
    response: RegistrationResponseJSON,
    deviceName: string,
    expectedOrigin: string,
    expectedRPID: string
  ): Promise<PasskeySummary> {
    const pg = this.requirePg();
    const challengeRow = await this.consumeChallenge(challengeId, 'register', userId);

    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin,
      expectedRPID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      throw new ValidationError('Passkey verification failed');
    }

    const { credential } = verification.registrationInfo;
    const publicKeyB64 = Buffer.from(credential.publicKey).toString('base64');
    const transports = credential.transports?.join(',') ?? null;
    const safeName = (deviceName || 'This device').trim().slice(0, 64) || 'This device';
    const createdAt = this.clock.now().toISOString();

    const res = await pg.query<PasskeyRow>(
      `INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, device_name, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, device_name, created_at`,
      [userId, credential.id, publicKeyB64, credential.counter, transports, safeName, createdAt]
    );

    return {
      id: res.rows[0].id,
      deviceName: res.rows[0].device_name,
      createdAt: new Date(res.rows[0].created_at).toISOString(),
    };
  }

  async startAuthentication(rpID: string) {
    const pg = this.requirePg();
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
    });

    const challengeId = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(this.clock.now().getTime() + CHALLENGE_TTL_MS).toISOString();
    await pg.query(
      `INSERT INTO webauthn_challenges (id, challenge, user_id, purpose, expires_at)
       VALUES ($1, $2, NULL, 'login', $3)`,
      [challengeId, options.challenge, expiresAt]
    );

    return { challengeId, options };
  }

  async finishAuthentication(
    challengeId: string,
    response: AuthenticationResponseJSON,
    expectedOrigin: string,
    expectedRPID: string
  ): Promise<LoginResult> {
    const pg = this.requirePg();
    const challengeRow = await this.consumeChallenge(challengeId, 'login', null);

    const credRes = await pg.query<PasskeyRow>(
      `SELECT id, user_id, credential_id, public_key, counter, transports
       FROM passkeys WHERE credential_id = $1`,
      [response.id]
    );
    const passkey = credRes.rows[0];
    if (!passkey) {
      throw new UnauthorizedError('Passkey not recognized');
    }

    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin,
      expectedRPID,
      credential: {
        id: passkey.credential_id,
        publicKey: Buffer.from(passkey.public_key, 'base64'),
        counter: passkey.counter,
        transports: passkey.transports
          ? (passkey.transports.split(',') as AuthenticatorTransport[])
          : undefined,
      },
      requireUserVerification: true,
    });

    if (!verification.verified) {
      throw new UnauthorizedError('Biometric verification failed');
    }

    await pg.query(`UPDATE passkeys SET counter = $1 WHERE id = $2`, [
      verification.authenticationInfo.newCounter,
      passkey.id,
    ]);

    return this.authService.issueSessionForUserId(passkey.user_id);
  }

  private async consumeChallenge(
    challengeId: string,
    purpose: 'register' | 'login',
    expectedUserId: number | null
  ): Promise<{ challenge: string }> {
    const pg = this.requirePg();
    const res = await pg.query<{ challenge: string; user_id: number | null; purpose: string; expires_at: string | Date }>(
      `DELETE FROM webauthn_challenges WHERE id = $1 RETURNING challenge, user_id, purpose, expires_at`,
      [challengeId]
    );
    const row = res.rows[0];
    if (!row || row.purpose !== purpose) {
      throw new UnauthorizedError('Verification challenge expired or invalid');
    }
    if (expectedUserId !== null && row.user_id !== expectedUserId) {
      throw new UnauthorizedError('Verification challenge mismatch');
    }
    if (new Date(row.expires_at).getTime() <= this.clock.now().getTime()) {
      throw new UnauthorizedError('Verification challenge expired');
    }
    return { challenge: row.challenge };
  }
}
