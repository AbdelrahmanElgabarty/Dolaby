import crypto from 'crypto';
import { Request, RequestHandler, Response, Router } from 'express';
import multer from 'multer';
import { ValidationError } from '../../domain/errors/AppError';
import { MAX_PHOTO_BYTES } from '../../services/media/imageValidation';
import { RedrawService } from '../../services/media/RedrawService';

const digest = (value: string) => crypto.createHash('sha256').update(value).digest();

/** One shared key, separate from user logins. Without REDRAW_KEY (32+ characters) the routes do not exist. */
const requireRedrawKey: RequestHandler = (req, res, next) => {
  const key = process.env.REDRAW_KEY?.trim() ?? '';
  if (key.length < 32) {
    res.status(404).json({ error: { message: 'Not found' } });
    return;
  }
  const given = req.get('authorization')?.replace(/^Bearer /, '') ?? '';
  if (!crypto.timingSafeEqual(digest(given), digest(key))) {
    res.status(401).json({ error: { message: 'Wrong key' } });
    return;
  }
  next();
};

function itemId(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new ValidationError('Item id must be a positive integer');
  return id;
}

export function redrawRoutes(service: RedrawService): Router {
  const router = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } });
  router.use(requireRedrawKey);
  router.get('/', async (_req: Request, res: Response) => {
    res.json({ items: await service.pending() });
  });
  router.get('/:id/photo', async (req: Request, res: Response) => {
    const { bytes, contentType } = await service.getSourcePhoto(itemId(req));
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(bytes);
  });
  router.post('/:id', upload.single('image'), async (req, res) => {
    const photo = req.body?.photo;
    if (!req.file || typeof photo !== 'string') throw new ValidationError('Send "image" (file) and "photo" (text)');
    await service.submit(itemId(req), photo, req.file.buffer);
    res.json({ ok: true });
  });
  router.post('/:id/skip', async (req, res) => {
    await service.skip(itemId(req));
    res.json({ ok: true });
  });
  router.post('/:id/undo', async (req, res) => {
    await service.undo(itemId(req));
    res.json({ ok: true });
  });
  return router;
}
