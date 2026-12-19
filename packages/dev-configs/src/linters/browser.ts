import type { IOxlintConfig } from './lint-types';
import { LintIgnore } from './ignore';
import { type IOxlintPresetOptions, BaseOxlintConfig } from './oxlint';
import { NoRestrictedPropertiesRule } from './rules';

/**
 * `oxlintConfigs` for code that runs in a browser, React or not: the base rules plus the
 * secure-context ban (`crypto.randomUUID` is `undefined` on a plain-http origin). Nothing in the base
 * is relaxed. `ReactOxlintConfig` builds on this preset. Takes the same options as `BaseOxlintConfig`.
 *
 * ```ts
 * // .configs/lints/oxlint.config.mts
 * import { defineConfig } from 'oxlint';
 * import { BrowserOxlintConfig } from '@venizia/dev-configs/linters/oxlint';
 *
 * export default defineConfig(BrowserOxlintConfig.create());
 * ```
 */
export class BrowserOxlintConfig {
  static create(opts: IOxlintPresetOptions = {}): IOxlintConfig {
    const baseConfigs = BaseOxlintConfig.create({ lenientFallback: opts.lenientFallback });

    return LintIgnore.oxlint({
      config: {
        ...baseConfigs,
        rules: {
          ...baseConfigs.rules,
          [NoRestrictedPropertiesRule.NAME]: NoRestrictedPropertiesRule.build(),
        },
      },
      patterns: opts.ignore ?? [],
    });
  }
}
