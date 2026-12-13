import type { TBrowserApiMatch } from './browser-api-patterns';

/** How a hand-written form shows up in code. */
export type TFrameworkApiMatch =
  | TBrowserApiMatch
  /**
   * A member of a global object read or called: `localStorage.getItem`; `window.` in front is the same object. With
   * `property`, the source of a regular expression, only a member whose name matches it. With `isReadOnly`, an
   * assignment to it and a `delete` of it pass.
   */
  | { type: 'member'; objects: ReadonlyArray<string>; property?: string; isReadOnly?: boolean }
  /**
   * A string or a template whose text matches `pattern`, the source of a regular expression. With
   * `isFallbackOnly`, only where it stands in for a missing value: after `??`, `||`, `??=` or `||=`, a
   * parameter default, or a `default`, `defaultValue` or `fallback` property.
   */
  | { type: 'literal'; pattern: string; isFallbackOnly?: boolean }
  /** An `import` or `import()` of one of these modules; `import type` is not one. */
  | { type: 'import'; sources: ReadonlyArray<string> }
  /** Every node an ESLint selector matches. */
  | { type: 'selector'; selector: string };

/** A read of the environment store, under either of its names. */
const ENV_READ =
  'CallExpression[callee.object.name=/^(AppEnvs|applicationEnvironment)$/][callee.property.name=/^(get|getRequired)$/]';

/**
 * An env read that is converted or defaulted around the call: the argument of `Number`, `parseInt`, `parseFloat`
 * or a number parser (alone or before `??` / `||`), or the left of a `??` with a literal fallback. A computed
 * fallback stays: `defaultValue` would evaluate it on every read.
 */
const ENV_READ_CONVERSIONS: string = [
  'CallExpression[callee.name=/^(Number|parseInt|parseFloat)$/]',
  'CallExpression[callee.object.name="Number"][callee.property.name=/^parse(Int|Float)$/]',
]
  .flatMap((call) => [`${call} > ${ENV_READ}`, `${call} > LogicalExpression > ${ENV_READ}.left`])
  .concat(
    [
      'CallExpression[callee.object.name=/^(Parser|ParseUtility)$/][callee.property.name=/^to(Number|Integer|Int|Float)$/] > ObjectExpression > Property[key.name="input"]',
    ].flatMap((input) => [
      `${input} > ${ENV_READ}`,
      `${input} > LogicalExpression > ${ENV_READ}.left`,
    ]),
    [
      `LogicalExpression[operator="??"][right.type=/^(Literal|TemplateLiteral)$/] > ${ENV_READ}.left`,
    ],
  )
  .join(', ');

/** One hand-written form `@venizia/prefer-framework-api` reports anywhere in a file. */
export interface IFrameworkApiPattern {
  /** The name `ignore` takes to switch the row off. */
  id: string;
  match: TFrameworkApiMatch;
  /** The whole message. */
  message: string;
  /** The row applies only in a package that depends on a package whose name starts with this. */
  dependsOn?: string;
  /** The package that writes the API: the row is not reported in it. */
  owner?: string;
}

/**
 * The forms the framework replaces outside React, one row each. Unlike `BrowserApiPatterns`, a row counts anywhere in a
 * file: a service or a module function can call the API as well as a component.
 */
export class FrameworkApiPatterns {
  static readonly TABLE: ReadonlyArray<IFrameworkApiPattern> = [
    {
      id: 'application-error-instanceof',
      match: {
        type: 'selector',
        selector: "BinaryExpression[operator='instanceof'][right.name='ApplicationError']",
      },
      message:
        "Use `ApplicationError.isApplicationError(error)`, not `instanceof ApplicationError`, which fails across two installed copies: `import { ApplicationError } from '@venizia/ignis-helpers/core';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-inversion',
    },
    {
      id: 'process-env',
      // Only the names `AppEnvs` keeps: it drops a key without its prefix, such as `PORT`.
      match: { type: 'member', objects: ['process.env'], property: '^APP_ENV_', isReadOnly: true },
      message:
        "Read an `APP_ENV_` name with `AppEnvs.get(key)`, not `process.env`: `import { AppEnvs } from '@venizia/ignis-helpers';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
    {
      id: 'env-boolean-comparison',
      match: {
        type: 'selector',
        selector: ['left', 'right']
          .map((side) => {
            const other = side === 'left' ? 'right' : 'left';

            return `BinaryExpression[operator=/^[!=]==?$/][${side}.callee.property.name='get'][${side}.callee.object.name=/^(AppEnvs|applicationEnvironment)$/][${other}.value=/^(true|false)$/]`;
          })
          .join(', '),
      },
      message:
        "Read a boolean setting with `AppEnvs.get(key, { transform: (raw) => (raw === undefined ? undefined : Parser.toBoolean({ input: raw, name: key })), defaultValue: false })` (`false` is an example default), not a comparison with `'true'` or `'false'`: `import { Parser } from '@venizia/ignis-helpers/core';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
    {
      id: 'env-read-conversion',
      match: { type: 'selector', selector: ENV_READ_CONVERSIONS },
      message:
        "Convert and default inside the read, not around it: `AppEnvs.get(key, { defaultValue: 'localhost' })`, or for a number `AppEnvs.get(key, { transform: (raw) => Parser.toNumber({ input: raw }), defaultValue: 3000 })` (the defaults are examples): `import { Parser } from '@venizia/ignis-helpers/core';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
    {
      id: 'web-storage',
      match: { type: 'member', objects: ['localStorage', 'sessionStorage'] },
      message:
        "Use `BrowserStorage` (or the `useStoredState` hook), not `localStorage` / `sessionStorage`: it never throws: `import { BrowserStorage } from '@venizia/ardor-kernel';`",
      dependsOn: '@venizia/ardor',
      owner: '@venizia/ardor-kernel',
    },
    {
      id: 'localhost-url',
      match: {
        type: 'literal',
        pattern: '^https?://(?:localhost|127\\.0\\.0\\.1)(?![\\w.-])',
        isFallbackOnly: true,
      },
      message:
        "Require the value instead, a `localhost` URL as a fallback is used wherever the setting is missing: `AppEnvs.getRequired(key)` (`import { AppEnvs } from '@venizia/ignis-helpers';`) or `RuntimeConfig.getRequired({ key })` (`import { RuntimeConfig } from '@venizia/ardor-kernel';`).",
    },
  ];
}
