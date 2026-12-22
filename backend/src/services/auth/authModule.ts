import Database from 'better-sqlite3';
import { RequestHandler, Router } from 'express';
import { Clock } from '../../domain/Clock';
import { AuthController } from '../../api/controllers/AuthController';
import { authenticate } from '../../api/middleware/authenticate';
import { authRoutes } from '../../api/routes/authRoutes';
import { InMemoryUserRepository } from '../../repositories/implementations/InMemoryUserRepository';
import { PgQueryable } from '../../repositories/implementations/pg/PgClient';
import {
  InMemoryRefreshTokenRepository,
  IRefreshTokenRepository,
  PgRefreshTokenRepository,
} from '../../repositories/implementations/pg/PgRefreshTokenRepository';
import { PgUserRepository } from '../../repositories/implementations/pg/PgUserRepository';
import { SqliteUserRepository } from '../../repositories/implementations/SqliteUserRepository';
import { initUserSchema } from '../../repositories/implementations/sqlite/userSchema';
import { IUserRepository } from '../../repositories/interfaces/IUserRepository';
import { AttemptLimiter } from './AttemptLimiter';
import { AuthService } from './AuthService';
import { InMemoryLoginAttemptLimiter, PgLoginAttemptLimiter } from './LoginAttemptLimiter';
import { PasskeyService } from './PasskeyService';
import { PasswordHasher } from './PasswordHasher';
import { TokenService } from './TokenService';

export interface AuthModuleOptions {
  secret: string;
  db?: Database.Database;
  pg?: PgQueryable;
  hashRounds?: number;
  clock?: Clock;
  accessTtlSeconds?: number;
}

export interface AuthModule {
  router: Router; // the /auth routes; register and login are public, /me checks the token itself
  authenticate: RequestHandler; // goes in front of every protected router
  userRepo: IUserRepository;
}

// Postgres > SQLite > InMemory.
function createUserRepository(db?: Database.Database, pg?: PgQueryable): IUserRepository {
  if (pg) {
    return new PgUserRepository(pg);
  }
  if (!db) {
    return new InMemoryUserRepository();
  }
  initUserSchema(db);
  return new SqliteUserRepository(db);
}

function createRefreshTokenRepository(pg?: PgQueryable): IRefreshTokenRepository {
  return pg ? new PgRefreshTokenRepository(pg) : new InMemoryRefreshTokenRepository();
}

// Wires repository -> service -> controller -> routes for the Auth module.
export function createAuthModule({
  secret,
  db,
  pg,
  hashRounds,
  clock,
  accessTtlSeconds = 900,
}: AuthModuleOptions): AuthModule {
  const tokens = new TokenService(secret, accessTtlSeconds);
  const userRepo = createUserRepository(db, pg);
  const loginLimiter = pg ? new PgLoginAttemptLimiter(pg, clock) : new InMemoryLoginAttemptLimiter(clock);
  const service = new AuthService(
    userRepo,
    new PasswordHasher(hashRounds),
    tokens,
    new AttemptLimiter(clock),
    createRefreshTokenRepository(pg),
    clock,
    loginLimiter
  );
  const passkeys = new PasskeyService(pg, userRepo, service, clock);
  const requireToken = authenticate(tokens);
  return {
    router: authRoutes(new AuthController(service, passkeys), requireToken),
    authenticate: requireToken,
    userRepo,
  };
}