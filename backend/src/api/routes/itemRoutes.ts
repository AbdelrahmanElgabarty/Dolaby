import { RequestHandler, Router } from 'express';
import multer from 'multer';
import { ItemController } from '../controllers/ItemController';
import { MAX_PHOTO_BYTES } from '../../services/media/imageValidation';

const uploadSinglePhoto = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PHOTO_BYTES,
    files: 2,
  },
}).fields([
  { name: 'photo', maxCount: 1 },
  { name: 'source', maxCount: 1 },
]);

export function itemRoutes(
  controller: ItemController,
  options: { photoRateLimiter?: RequestHandler } = {}
): Router {
  const router = Router();
  router.get('/', controller.list);
  router.post('/', controller.create);
  router.get('/:id', controller.getById);
  router.patch('/:id', controller.update);
  router.patch('/:id/status', controller.setStatus);
  router.delete('/:id', controller.remove);

  const photoMiddlewares: RequestHandler[] = [];
  if (options.photoRateLimiter) {
    photoMiddlewares.push(options.photoRateLimiter);
  }
  photoMiddlewares.push(uploadSinglePhoto, controller.uploadPhoto);
  router.post('/:id/photo', ...photoMiddlewares);
  return router;
}
