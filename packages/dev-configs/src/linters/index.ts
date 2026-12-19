// The entry of `@venizia/dev-configs/linters`: what a lint config needs, and nothing else. It imports no lint tool and
// names none in its declarations, so a project that installs none of them type-checks its config.
export { BaseLintConfig } from './base';
export { BrowserLintConfig } from './browser';
export * from './house/rules';
export type * from './lint-types';
export type { ILintPresetOptions } from './preset';
export { ReactLintConfig } from './react';
export * from './rules';
