import { NextFunction, Request, Response } from 'express';
import { currentUserId } from '../middleware/authenticate';
import { ItemService } from '../../services/items/ItemService';
import { PhotoService } from '../../services/media/PhotoService';
import { ItemStatus } from '../../domain/enums/ItemStatus';
import { NotFoundError, ValidationError } from '../../domain/errors/AppError';

export class ItemController {
  constructor(
    private readonly service: ItemService,
    private readonly photos?: PhotoService
  ) {}

  private userId(req: Request): number {
    return currentUserId(req);
  }

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { category, color, fabric, season, status, includeArchived } = req.query as Record<
        string,
        string | undefined
      >;

      const items = await this.service.listItems(this.userId(req), {
        category,
        color,
        fabric,
        season,
        includeArchived: includeArchived === 'true',
        ...(status && Object.values(ItemStatus).includes(status as ItemStatus)
          ? { status: status as ItemStatus }
          : {}),
      });

      res.json(items);
    } catch (err) {
      next(err);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body && typeof req.body === 'object' ? { ...req.body } : {};
      // Drop server-owned photo & visual analysis fields (F1).
      delete body.originalPhotoUrl;
      delete body.thumbnailUrl;
      delete body.photoStatus;
      delete body.photoError;
      delete body.primaryHex;
      delete body.secondaryHex;
      delete body.colorTemperature;
      delete body.pattern;
      delete body.fit;
      delete body.formality;
      delete body.styleVibe;
      if (process.env.NODE_ENV === 'production' && typeof body.photoUrl === 'string' && body.photoUrl.trim()) {
        throw new ValidationError('External photo URLs are disabled; upload an image file instead.');
      }
      const item = await this.service.addItem({
        ...body,
        userId: this.userId(req),
      });
      res.status(201).json(item);
    } catch (err) {
      next(err);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await this.ownedItem(req));
    } catch (err) {
      next(err);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body && typeof req.body === 'object' ? { ...req.body } : {};
      if (process.env.NODE_ENV === 'production' && typeof body.photoUrl === 'string' && body.photoUrl.trim()) {
        throw new ValidationError('External photo URLs are disabled; upload an image file instead.');
      }
      res.json(await this.service.updateItem(this.userId(req), this.itemId(req), body));
    } catch (err) {
      next(err);
    }
  };

  setStatus = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = this.itemId(req);
      const rawStatus = req.body && typeof req.body === 'object' ? (req.body as { status?: unknown }).status : undefined;
      if (rawStatus !== ItemStatus.CLEAN && rawStatus !== ItemStatus.DIRTY) {
        throw new ValidationError('Status must be either "clean" or "dirty".');
      }
      const item = await this.service.toggleCleanDirty(this.userId(req), id, rawStatus);
      res.json(item);
    } catch (err) {
      next(err);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = this.itemId(req);
      await this.service.deleteItem(this.userId(req), id);
      res.json({ id });
    } catch (err) {
      next(err);
    }
  };

  uploadPhoto = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.photos) {
        throw new Error('Photo service is not configured');
      }
      const id = this.itemId(req);
      const files = (req as Request & { files?: Record<string, { buffer: Buffer }[]> }).files;
      const file = files?.photo?.[0];
      if (!file || !file.buffer) {
        throw new ValidationError('Photo file is required (multipart field "photo")');
      }
      const { item, jobId } = await this.photos.uploadPhoto(this.userId(req), id, file.buffer, files?.source?.[0]?.buffer);
      res.status(202).json({ ...item, jobId });
    } catch (err) {
      next(err);
    }
  };

  private itemId(req: Request): number {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError('Item id must be a positive integer');
    }
    return id;
  }

  // Another user's item is reported as not found, so ids cannot be probed.
  private async ownedItem(req: Request) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      throw new ValidationError('Item id must be a positive integer');
    }
    const item = await this.service.getById(id);
    if (!item || item.userId !== this.userId(req)) {
      throw new NotFoundError(`Item with ID ${id} not found`);
    }
    return item;
  }
}
