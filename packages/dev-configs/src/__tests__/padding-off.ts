import {
  BlankLineBetweenDeclarationsRule,
  LinesBetweenClassMembersRule,
  PaddingLineBetweenStatementsRule,
} from '../linters/house';

/**
 * The rules that switch the padding rules and `arrow-body-style` off. The house rule tests compare the exact text a fixer writes, so the
 * blank lines and the arrow blocks the house preset would add after the fix are not what they assert. Pass it as `rules` of `LintFixture`.
 */
export const PADDING_OFF: Record<string, string> = {
  [PaddingLineBetweenStatementsRule.NAME]: 'off',
  [LinesBetweenClassMembersRule.NAME]: 'off',
  [BlankLineBetweenDeclarationsRule.NAME]: 'off',
  'arrow-body-style': 'off',
};
