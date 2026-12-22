import { RequestHandler, Router } from 'express';
import { AuthController } from '../controllers/AuthController';

// register, login, refresh, logout and passkey login are public; /me and passkey management need a token.
export function authRoutes(controller: AuthController, authenticate: RequestHandler): Router {
  const router = Router();
  router.post('/register', controller.register);
  router.post('/login', controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.post('/passkeys/login/options', controller.passkeyLoginOptions);
  router.post('/passkeys/login/verify', controller.passkeyLoginVerify);
  router.get('/passkeys', authenticate, controller.listPasskeys);
  router.delete('/passkeys/:id', authenticate, controller.deletePasskey);
  router.post('/passkeys/register/options', authenticate, controller.passkeyRegisterOptions);
  router.post('/passkeys/register/verify', authenticate, controller.passkeyRegisterVerify);
  router.get('/me', authenticate, controller.me);
  router.patch('/me', authenticate, controller.updateMe);
  return router;
}