import { FormalityRule } from './FormalityRule';
import { MatchingRule } from './MatchingRule';
import { OccasionRule } from './OccasionRule';
import { PatternBalanceRule } from './PatternBalanceRule';
import { SeasonRule } from './SeasonRule';
import { SilhouetteRule } from './SilhouetteRule';
import { VisualColorHarmonyRule } from './VisualColorHarmonyRule';

// To add a rule: write a class that implements MatchingRule and list it here.
export function createDefaultRules(): MatchingRule[] {
  return [
    new OccasionRule(),
    new SeasonRule(),
    new VisualColorHarmonyRule(),
    new PatternBalanceRule(),
    new SilhouetteRule(),
    new FormalityRule(),
  ];
}
