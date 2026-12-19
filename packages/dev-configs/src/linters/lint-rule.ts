import type { Rule } from 'eslint';
import type { ILintRule } from './lint-types';

/**
 * Writes a rule with the types of ESLint inside its body and hands it out as the ILintRule of lint-types.
 * No entry exports it: its declaration names ESLint, which a project does not install.
 */
export class LintRule {
  static define(rule: Rule.RuleModule): ILintRule {
    return rule;
  }
}
