import { NativeBrowserPreset } from './browser';
import { JSX_FILES } from './jsx-files';
import type { ILintConfig } from './lint-types';
import { type ILintPresetOptions, LintPreset } from './preset';

// This file imports no ESLint package, so a lint config does not load them.
const SOURCE_FILES = ['**/*.js', '**/*.jsx', '**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'];

/** The native rules of the React preset, in one place. Internal: apps call `ReactLintConfig.create`. */
export class NativeReactPreset {
  static build(): ILintConfig {
    const browserConfigs = NativeBrowserPreset.build();

    return {
      ...browserConfigs,
      plugins: [...new Set([...(browserConfigs.plugins ?? []), 'react', 'jsx-a11y'] as const)],
      overrides: [
        ...(browserConfigs.overrides ?? []),
        {
          files: JSX_FILES,
          rules: {
            // Correctness rules from react's recommended set.
            'react/display-name': 'error',
            'react/jsx-boolean-value': 'error',
            'react/jsx-key': 'error',
            'react/jsx-no-comment-textnodes': 'error',
            'react/jsx-no-target-blank': 'error',
            'react/no-children-prop': 'error',
            'react/no-danger-with-children': 'error',
            'react/no-direct-mutation-state': 'error',
            'react/no-find-dom-node': 'error',
            'react/no-is-mounted': 'error',
            'react/no-render-return-value': 'error',
            'react/no-string-refs': 'error',
            'react/require-render-return': 'error',

            'jsx-a11y/alt-text': 'error',
            'jsx-a11y/anchor-has-content': 'error',
            'jsx-a11y/aria-props': 'error',
            'jsx-a11y/aria-proptypes': 'error',
            'jsx-a11y/aria-role': 'error',
            'jsx-a11y/aria-unsupported-elements': 'error',
            'jsx-a11y/role-has-required-aria-props': 'error',
            'jsx-a11y/role-supports-aria-props': 'error',
            'jsx-a11y/tabindex-no-positive': 'error',
            'jsx-a11y/anchor-is-valid': 'error',
            'jsx-a11y/click-events-have-key-events': 'error',
            'jsx-a11y/heading-has-content': 'error',
            'jsx-a11y/label-has-associated-control': 'error',
            'jsx-a11y/no-noninteractive-element-interactions': 'error',
            'jsx-a11y/no-static-element-interactions': 'error',
          },
        },
        {
          // Custom hooks live in .ts files too.
          files: SOURCE_FILES,
          rules: {
            'react/rules-of-hooks': 'error',
            'react/exhaustive-deps': 'error',
          },
        },
      ],
    };
  }
}

/**
 * The React preset: `BrowserLintConfig` (the base rules plus the secure-context ban) plus the React,
 * hooks and accessibility rules and `consistent-type-imports`. `bun lint` runs these plugins natively,
 * so nothing is passed in. `react/no-deprecated` has no native port and is left out.
 *
 * Nothing in the base is relaxed - frontend code meets the backend's standard - and
 * `exhaustive-deps` is an error. Takes the same options as `BaseLintConfig.create`.
 *
 * ```toml
 * # .configs/linters/lint.toml
 * [lint]
 * config = ".configs/linters/oxlint.config.ts"
 * ```
 *
 * ```ts
 * // .configs/linters/oxlint.config.ts
 * import { ReactLintConfig } from '@venizia/dev-configs/linters';
 *
 * export default ReactLintConfig.create();
 * ```
 */
export class ReactLintConfig {
  static create(opts: ILintPresetOptions = {}): ILintConfig {
    return LintPreset.assemble({
      config: NativeReactPreset.build(),
      house: LintPreset.houseReact(),
      options: opts,
    });
  }
}
