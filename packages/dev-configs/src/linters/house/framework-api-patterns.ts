import type { TBrowserAPIMatch } from './browser-api-patterns';

/** How a hand-written form shows up in code. */
export type TFrameworkAPIMatch =
  | TBrowserAPIMatch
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
  .flatMap((call) => {
    return [`${call} > ${ENV_READ}`, `${call} > LogicalExpression > ${ENV_READ}.left`];
  })
  .concat(
    [
      'CallExpression[callee.object.name=/^(Parser|ParseUtility)$/][callee.property.name=/^to(Number|Integer|Int|Float)$/] > ObjectExpression > Property[key.name="input"]',
    ].flatMap((input) => {
      return [`${input} > ${ENV_READ}`, `${input} > LogicalExpression > ${ENV_READ}.left`];
    }),
    [
      `LogicalExpression[operator="??"][right.type=/^(Literal|TemplateLiteral)$/] > ${ENV_READ}.left`,
    ],
  )
  .join(', ');

/**
 * The numbers of `HTTP.ResultCodes` in `@venizia/ignis-helpers`, kept here because this package does not depend on it
 * (a test compares the two lists). A width of `140` or `250` is not a status code.
 */
const STATUS_CODES: ReadonlyArray<number> = [
  100, 101, 103, 200, 201, 202, 203, 204, 205, 206, 207, 301, 302, 304, 307, 308, 400, 401, 402,
  403, 404, 405, 406, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 422, 423, 424, 425, 426,
  428, 429, 431, 451, 500, 501, 502, 503, 504, 505, 507, 508, 511,
];

/** A numeric literal that is a status code `HTTP.ResultCodes` names. */
const STATUS_LITERAL = `Literal[raw=/^(${STATUS_CODES.join('|')})$/]`;

/** The `parseInt` and `parseFloat` calls, bare or on `Number`. */
const PARSE_CALL = [
  'CallExpression[callee.name=/^parse(Int|Float)$/]',
  'CallExpression[callee.object.name="Number"][callee.property.name=/^parse(Int|Float)$/]',
];

/** A call whose first argument is an env read, alone or before `??` / `||`: `env-read-conversion` reports it. */
const NOT_ENV_READ_ARGUMENT = ['arguments.0', 'arguments.0.left']
  .map((path) => {
    return `:not([${path}.callee.object.name=/^(AppEnvs|applicationEnvironment)$/][${path}.callee.property.name=/^(get|getRequired)$/])`;
  })
  .join('');

/**
 * A parse that takes a radix other than 10 is a hex or octal read, which `Parser.toInteger` does not do: only a parse
 * with no radix, or radix 10, is reported. A parse of an env read is left to `env-read-conversion`, so no call is
 * reported twice.
 */
const PARSE_CONVERSIONS: string = PARSE_CALL.flatMap((call) => {
  return [`${call}[arguments.length=1]`, `${call}[arguments.1.value=10]`];
})
  .map((call) => {
    return `${call}${NOT_ENV_READ_ARGUMENT}`;
  })
  .join(', ');

/** A status code written as a number: a `status` or `statusCode` property, a compare of one, a `.status(...)` call. */
const STATUS_LITERALS: string = [
  `Property[key.name=/^(status|statusCode)$/] > ${STATUS_LITERAL}`,
  `BinaryExpression[left.property.name=/^(status|statusCode)$/] > ${STATUS_LITERAL}`,
  `CallExpression[callee.property.name='status'] > ${STATUS_LITERAL}`,
].join(', ');

/** One hand-written form `@venizia/prefer-framework-api` reports anywhere in a file. */
export interface IFrameworkAPIPattern {
  /** The name `ignore` takes to switch the row off. */
  id: string;
  match: TFrameworkAPIMatch;
  /** The whole message. */
  message: string;
  /** The row applies only in a package that depends on a package whose name starts with this. */
  dependsOn?: string;
  /** The package that writes the API: the row is not reported in it. */
  owner?: string;
}

/**
 * The forms the framework replaces outside React, one row each. Unlike `BrowserAPIPatterns`, a row counts anywhere in a
 * file: a service or a module function can call the API as well as a component.
 */
export class FrameworkAPIPatterns {
  static readonly TABLE: ReadonlyArray<IFrameworkAPIPattern> = [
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
        "Read a boolean setting with `AppEnvs.get(key, { transform: (raw) => (raw === undefined ? undefined : Parser.toBoolean({ input: raw, name: key })), defaultValue: false })` (`defaultValue` is what the old code answered for an unset key: `false` for `=== 'true'`, `true` for `!== 'false'`), not a comparison with `'true'` or `'false'`: `import { Parser } from '@venizia/ignis-helpers/core';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
    {
      id: 'env-read-conversion',
      match: { type: 'selector', selector: ENV_READ_CONVERSIONS },
      message:
        "Convert and default inside the read, not around it: `AppEnvs.get(key, { defaultValue: 'localhost' })`, or for a number `AppEnvs.get(key, { transform: (raw) => Parser.toNumber({ input: raw }), defaultValue: 3000 })` (the defaults are examples). A blank value answers the default, and `Parser.toNumber` throws for a text that is not a number: `import { Parser } from '@venizia/ignis-helpers/core';`",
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
    // A timer built before the race (`const timeout = new Promise(...setTimeout...)`, then `Promise.race([work, timeout])`)
    // is not seen: the selector looks for a `setTimeout` inside the call. A race against an abort signal is not a timeout.
    {
      id: 'promise-race-timeout',
      match: {
        type: 'selector',
        selector:
          "CallExpression[callee.object.name='Promise'][callee.property.name='race']:has(CallExpression[callee.name='setTimeout'])",
      },
      message:
        "Use `Execution.withTimeout({ call, timeout })`, which clears its timer on every path (`timeout` is `{ value, unit }`, for example `{ value: 5, unit: 'second' }`), not `Promise.race` against a `setTimeout`: `import { Execution } from '@venizia/ignis-helpers/core';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
    // A parse with a radix other than 10 (hex, octal) passes: `Parser` has no radix.
    {
      id: 'parse-number',
      match: { type: 'selector', selector: PARSE_CONVERSIONS },
      message:
        "Use `Parser.toNumber({ input })` for `parseFloat`, and for `parseInt` `Parser.toInteger({ input })`, which rounds (`'12.7'` is 13), or `Math.trunc(Parser.toNumber({ input }))`, which cuts (12). They refuse a text that is not a number instead of returning `NaN`: `import { Parser } from '@venizia/ignis-helpers/core';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
    {
      id: 'raw-fetch',
      match: { type: 'selector', selector: "CallExpression[callee.name='fetch']" },
      message:
        "Use `NativeFetcher`, which adds the timeout, the retry and the header and redirect handling, not `fetch`: `import { NativeFetcher } from '@venizia/ignis-helpers/core';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
    {
      id: 'abort-signal-any',
      match: {
        type: 'selector',
        selector: "CallExpression[callee.object.name='AbortSignal'][callee.property.name='any']",
      },
      message:
        "Use `Cancellation.any({ signals })`, which also works where `AbortSignal.any` is missing (iOS before 17.4), not `AbortSignal.any`: `import { Cancellation } from '@venizia/ignis-helpers/core';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
    {
      id: 'http-status-literal',
      match: { type: 'selector', selector: STATUS_LITERALS },
      message:
        "Write a status code with `HTTP.ResultCodes` (`HTTP.ResultCodes.RS_4.NotFound`), not a number: `import { HTTP } from '@venizia/ignis-helpers/common';`",
      dependsOn: '@venizia/ignis',
      owner: '@venizia/ignis-helpers',
    },
  ];
}
