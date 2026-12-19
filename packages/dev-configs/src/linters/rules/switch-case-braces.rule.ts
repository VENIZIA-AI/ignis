import {
  SwitchCaseBracesModes,
  type TRuleSeverity,
  type TSwitchCaseBracesMode,
} from './common';
import type { TLintRuleEntry } from '../lint-types';

/** `unicorn/switch-case-braces`. `always` gives every case its own block scope. */
export class SwitchCaseBracesRule {
  static readonly NAME = 'unicorn/switch-case-braces';

  static build(
    opts: { severity?: TRuleSeverity; mode?: TSwitchCaseBracesMode } = {},
  ): TLintRuleEntry {
    const { severity = 'error', mode = SwitchCaseBracesModes.ALWAYS } = opts;

    return [severity, mode];
  }
}
