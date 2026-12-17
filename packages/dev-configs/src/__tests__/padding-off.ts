import type { Linter } from 'eslint';
import { PreferPromiseTailRule } from '../linters/house';
import { LinesBetweenClassMembersRule, PaddingLineBetweenStatementsRule } from '../linters/rules';

/**
 * Switches the padding rules, `arrow-body-style` and the `prefer-promise-tail` fixer off. The house rule tests compare the exact text a fixer writes, so the
 * blank lines and the arrow blocks `houseConfigs` would add after the fix are not what they assert.
 */
export const PADDING_OFF: Linter.Config = {
  rules: {
    [PaddingLineBetweenStatementsRule.NAME]: 'off',
    [LinesBetweenClassMembersRule.NAME]: 'off',
    'arrow-body-style': 'off',
    [PreferPromiseTailRule.NAME]: 'off',
  },
};
