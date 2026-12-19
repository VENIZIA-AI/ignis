import { EqeqeqModes, type TEqeqeqMode } from './common';
import type { TLintRuleEntry, TLintSeverity } from '../lint-types';

/** `eqeqeq`. `smart` still allows `== null` and comparing two literals. */
export class EqeqeqRule {
  static readonly NAME = 'eqeqeq';

  static build(opts: { severity?: TLintSeverity; mode?: TEqeqeqMode } = {}): TLintRuleEntry {
    const { severity = 'error', mode = EqeqeqModes.SMART } = opts;

    return [severity, mode];
  }
}
