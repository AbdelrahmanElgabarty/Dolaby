import { Router } from 'express';
import { AnalyticsController } from '../../api/controllers/AnalyticsController';
import { analyticsRoutes } from '../../api/routes/analyticsRoutes';
import { Clock } from '../../domain/Clock';
import { createDefaultRules } from '../outfits/matching/defaultRules';
import { MatchingEngine } from '../outfits/matching/MatchingEngine';
import {
  GapAnalysisService,
  IAnalyticsItemReader,
  IAnalyticsWearLogReader,
} from './GapAnalysisService';

export interface AnalyticsModuleOptions {
  items: IAnalyticsItemReader;
  wearLogs: IAnalyticsWearLogReader;
  clock: Clock;
}

export interface AnalyticsModule {
  router: Router;
  service: GapAnalysisService;
}

export function createAnalyticsModule({
  items,
  wearLogs,
  clock,
}: AnalyticsModuleOptions): AnalyticsModule {
  const engine = new MatchingEngine(createDefaultRules());
  const service = new GapAnalysisService(items, wearLogs, engine, clock);
  return {
    router: analyticsRoutes(new AnalyticsController(service)),
    service,
  };
}
