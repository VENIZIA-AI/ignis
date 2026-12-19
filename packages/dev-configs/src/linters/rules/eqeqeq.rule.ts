import { EqeqeqModes, type TEqeqeqMode, type TRuleSeverity } from './common';
import type { TLintRuleEntry } from '../lint-types';

/** `eqeqeq`. `smart` still allows `== null` and comparing two literals. */
export class EqeqeqRule {
  static readonly NAME = 'eqeqeq';

  static build(
    opts: { severity?: TRuleSeverity; mode?: TEqeqeqMode } = {},
  ): TLintRuleEntry {
    const { severity = 'error', mode = EqeqeqModes.SMART } = opts;

    return [severity, mode];
  }
}
