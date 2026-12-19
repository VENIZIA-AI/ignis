/** A rule's severity: the words, or the numbers 0, 1 and 2 of ESLint. */
export type TLintSeverity = 'off' | 'warn' | 'error' | 0 | 1 | 2;

/** What a config sets for one rule: a severity, or a severity followed by the options of the rule. */
export type TLintRuleEntry = TLintSeverity | [TLintSeverity, ...unknown[]];

/**
 * A lint rule as ESLint, oxlint and bun lint read a plugin: a meta object and a create function. The loose
 * create is on purpose: each rule types its own context, and this type must not name a package a project
 * does not install.
 */
export interface ILintRule {
  meta?: object;
  // oxlint-disable-next-line typescript/no-explicit-any
  create(context: never): any;
}

/** A plugin of lint rules, registered in a config under a name of its own. */
export interface ILintPlugin {
  meta?: { name: string };
  rules: Record<string, ILintRule>;
}

/** A JS plugin of an oxlint config: a package name or a path, or one of them with a name of its own. */
export type TLintJsPlugin = string | { name: string; specifier: string };

/** Rules for the files that match one of the globs. A glob matches from the folder of the config file, so start it with a double star and a slash. */
export interface IOxlintOverride {
  files: string[];
  rules?: Record<string, TLintRuleEntry>;
  plugins?: string[];
  jsPlugins?: TLintJsPlugin[];
}

/** The part of an oxlint config the presets read and write. bun lint and oxlint accept it as it is. */
export interface IOxlintConfig {
  plugins?: string[];
  jsPlugins?: TLintJsPlugin[];
  categories?: Record<string, 'off' | 'warn' | 'error'>;
  options?: { typeAware?: boolean; reportUnusedDisableDirectives?: TLintSeverity };
  env?: Record<string, boolean>;
  ignorePatterns?: string[];
  rules?: Record<string, TLintRuleEntry>;
  overrides?: IOxlintOverride[];
}
