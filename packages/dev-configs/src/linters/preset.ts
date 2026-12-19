import { HouseRuleSet } from './house/rule-sets';
import type { ILintConfig, ILintOverride, TLintJsPlugin, TLintRuleEntry } from './lint-types';

/** The house rules as a JS plugin: the package that holds them is this one, under the name the rules are written with. */
const HOUSE_JS_PLUGIN: TLintJsPlugin = {
  name: '@venizia',
  specifier: '@venizia/dev-configs/linters/house-plugin',
};

/** Options of `BaseLintConfig.create` and of the presets built on it. Paths to skip are `ignorePatterns` in `lint.toml`. */
export interface ILintPresetOptions {
  /** JS plugins of the project, a package name or a path from the folder of the config file. The house plugin is always registered. */
  jsPlugins?: TLintJsPlugin[];
  /** Rules the project sets or changes for every file; they win over the house rules. */
  rules?: Record<string, TLintRuleEntry>;
  /** Rules for some files, after everything else. A glob starts with a double star and a slash: it matches from the folder of the config file. */
  overrides?: ILintOverride[];
}

/** Puts a preset together: its native rules, the house rules, then what the project adds. Internal: apps call `create`. */
export class LintPreset {
  static assemble(opts: {
    config: ILintConfig;
    house: ILintOverride[];
    options: ILintPresetOptions;
  }): ILintConfig {
    const { config, house, options } = opts;

    return {
      ...config,
      jsPlugins: [HOUSE_JS_PLUGIN, ...(config.jsPlugins ?? []), ...(options.jsPlugins ?? [])],
      overrides: [
        ...(config.overrides ?? []),
        ...house,
        ...(options.rules ? [{ files: ['**/*'], rules: options.rules }] : []),
        ...(options.overrides ?? []),
      ],
    };
  }

  /** The house rules every preset carries. */
  static houseBase(): ILintOverride[] {
    return HouseRuleSet.base();
  }

  /** The house rules of a React project: the base and the React rows. */
  static houseReact(): ILintOverride[] {
    return [...HouseRuleSet.base(), ...HouseRuleSet.react()];
  }
}
