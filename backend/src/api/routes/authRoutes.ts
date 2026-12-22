import { RequestHandler, Router } from 'express';
import { AuthController } from '../controllers/AuthController';

// register, login, refresh and logout are public; /me needs a token.
export function authRoutes(controller: AuthController, authenticate: RequestHandler): Router {
  const router = Router();
  router.post('/register', controller.register);
  router.post('/login', controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', authenticate, controller.me);
  router.patch('/me', authenticate, controller.updateMe);
  return router;
}