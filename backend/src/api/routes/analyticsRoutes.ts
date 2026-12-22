import { Router } from 'express';
import { AnalyticsController } from '../controllers/AnalyticsController';

export function analyticsRoutes(controller: AnalyticsController): Router {
  const router = Router();
  router.get('/gaps', controller.gaps);
  return router;
}
