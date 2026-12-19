import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { houseEslintPlugin, HouseRuleSet } from '../../linters/house';
import type { ILintOverride } from '../../linters/lint-types';
import { NamingConventionRule } from '../../linters/rules';

/** The rules ESLint itself runs: the house plugin's, and the few native ones the house preset sets. Every other rule is oxlint's. */
const NATIVE_RULES_IN_ESLINT = new Set([
  'max-depth',
  'arrow-body-style',
  NamingConventionRule.NAME,
  'typescript/consistent-type-assertions',
]);

const isRunByEslint = (name: string): boolean => {
  return name.startsWith('@venizia/') || NATIVE_RULES_IN_ESLINT.has(name);
};

/** A rule name as typescript-eslint spells it. */
const toEslintName = (name: string): string => {
  return name.replace(/^typescript\//, '@typescript-eslint/');
};

/**
 * The tests run the house rules through ESLint's `Linter`, which reads a flat config. This turns the overrides
 * of the oxlint preset, the one source of the rule list, into that shape. Only a test imports it.
 */
export class FlatConfigs {
  static fromOverrides(overrides: ILintOverride[]): Linter.Config[] {
    return overrides.flatMap((override) => {
      const rules = Object.fromEntries(
        Object.entries(override.rules ?? {})
          .filter(([name]) => {
            return isRunByEslint(name);
          })
          .map(([name, entry]) => {
            return [toEslintName(name), entry];
          }),
      );

      if (Object.keys(rules).length === 0) {
        return [];
      }

      return [
        {
          files: override.files,
          languageOptions: { parser: tseslint.parser },
          linterOptions: { reportUnusedDisableDirectives: 'off' as const },
          plugins: { '@venizia': houseEslintPlugin, '@typescript-eslint': tseslint.plugin },
          rules,
        },
      ];
    });
  }
}

/** The house rules of an application, as a flat config. */
export const houseConfigs: Linter.Config[] = FlatConfigs.fromOverrides(HouseRuleSet.base());

/** The house rules of a React project, as a flat config. */
export const reactHouseConfigs: Linter.Config[] = FlatConfigs.fromOverrides([
  ...HouseRuleSet.base(),
  ...HouseRuleSet.react(),
]);

/** The naming convention alone, as a flat config. */
export const namingConventionConfigs: Linter.Config[] = FlatConfigs.fromOverrides([
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    rules: { [NamingConventionRule.NAME]: NamingConventionRule.build() },
  },
]);
