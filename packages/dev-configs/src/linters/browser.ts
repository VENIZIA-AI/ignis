import { NativeBasePreset } from './base';
import type { ILintConfig } from './lint-types';
import { type ILintPresetOptions, LintPreset } from './preset';
import { NoRestrictedPropertiesRule } from './rules';

/** The native rules of the browser preset, for the preset that builds on it. Internal: apps call `BrowserLintConfig.create`. */
export class NativeBrowserPreset {
  static build(): ILintConfig {
    const baseConfigs = NativeBasePreset.build();

    return {
      ...baseConfigs,
      rules: {
        ...baseConfigs.rules,
        [NoRestrictedPropertiesRule.NAME]: NoRestrictedPropertiesRule.build(),
      },
    };
  }
}

/**
 * `BaseLintConfig` for code that runs in a browser, React or not: the base rules plus the
 * secure-context ban (`crypto.randomUUID` is `undefined` on a plain-http origin). Nothing in the base
 * is relaxed. `ReactLintConfig` builds on this preset. Takes the same options as `BaseLintConfig.create`.
 *
 * ```toml
 * # .configs/linters/lint.toml
 * [lint]
 * config = ".configs/linters/oxlint.config.ts"
 * ```
 *
 * ```ts
 * // .configs/linters/oxlint.config.ts
 * import { BrowserLintConfig } from '@venizia/dev-configs/linters';
 *
 * export default BrowserLintConfig.create();
 * ```
 */
export class BrowserLintConfig {
  static create(opts: ILintPresetOptions = {}): ILintConfig {
    return LintPreset.assemble({
      config: NativeBrowserPreset.build(),
      house: LintPreset.houseBase(),
      options: opts,
    });
  }
}
