import type { TLintSeverity } from '../lint-types';

/** One forbidden import pattern: a glob group with the message the author sees. */
export interface IRestrictedImportPattern {
  group: string[];
  message: string;
}

/** One forbidden import path, with the message the author sees. */
export interface IRestrictedImportPath {
  name: string;
  message: string;
  importNames?: string[];
}

/** `no-restricted-imports`. The base forbids the whole of lodash, which defeats tree-shaking. */
export class NoRestrictedImportsRule {
  static readonly NAME = 'no-restricted-imports';

  static readonly PATHS: readonly IRestrictedImportPath[] = [
    {
      name: 'lodash',
      message:
        "Please import 'fn' from 'lodash/fn' instead of * from lodash | Ex: import get from 'lodash/get'",
    },
  ];

  static build(
    opts: {
      severity?: TLintSeverity;
      extraPaths?: IRestrictedImportPath[];
      extraPatterns?: IRestrictedImportPattern[];
    } = {},
  ): [TLintSeverity, { paths: IRestrictedImportPath[]; patterns?: IRestrictedImportPattern[] }] {
    const { severity = 'error', extraPaths = [], extraPatterns = [] } = opts;
    const paths = [...NoRestrictedImportsRule.PATHS, ...extraPaths];

    return [severity, extraPatterns.length > 0 ? { paths, patterns: extraPatterns } : { paths }];
  }
}
