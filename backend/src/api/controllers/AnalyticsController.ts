import { NextFunction, Request, Response } from 'express';
import { GapAnalysisService } from '../../services/analytics/GapAnalysisService';
import { currentUserId } from '../middleware/authenticate';

export class AnalyticsController {
  constructor(private readonly gapsService: GapAnalysisService) {}

  gaps = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await this.gapsService.analyze(currentUserId(req)));
    } catch (err) {
      next(err);
    }
  };
}
