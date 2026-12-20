import { JSX_FILES } from '../jsx-files';
import type { ILintOverride } from '../lint-types';
import { NamingConventionRule } from '../rules/naming-convention.rule';
import { ArrowBodyStyleRule } from './arrow-body-style.rule';
import { BlankLineBetweenDeclarationsRule } from './blank-line-between-declarations.rule';
import { ConstClassValuesRule } from './const-class-values.rule';
import { EffectCleanupConsistencyRule } from './effect-cleanup-consistency.rule';
import { LinesBetweenClassMembersRule } from './lines-between-class-members.rule';
import { MaxParamsOwnRule } from './max-params-own.rule';
import { NoAsyncHookCallbackRule } from './no-async-hook-callback.rule';
import { NoAwaitNewChainRule } from './no-await-new-chain.rule';
import { NoAwaitPromiseChainRule } from './no-await-promise-chain.rule';
import { NoCallInLoopHeadRule } from './no-call-in-loop-head.rule';
import { NoInlineAwaitRule } from './no-inline-await.rule';
import { NoLeakedRenderRule } from './no-leaked-render.rule';
import { NoNewErrorRule } from './no-new-error.rule';
import { NoReturnAwaitRule } from './no-return-await.rule';
import { NoShadowFrameworkTypeRule } from './no-shadow-framework-type.rule';
import { NoSilentCatchRule } from './no-silent-catch.rule';
import { NoTypedRequestJSONRule } from './no-typed-request-json.rule';
import { NoUnitSuffixedQuantityRule } from './no-unit-suffixed-quantity.rule';
import { PaddingLineBetweenStatementsRule } from './padding-line-between-statements.rule';
import { PreferExecutionSleepRule } from './prefer-execution-sleep.rule';
import { PreferFrameworkAPIRule } from './prefer-framework-api.rule';
import { PreferHTTPMethodRule } from './prefer-http-method.rule';
import { PreferPromiseAllRule } from './prefer-promise-all.rule';
import { PreferSharedValueTypesRule } from './prefer-shared-value-types.rule';
import { PreferTNullableRule } from './prefer-tnullable.rule';
import { ReactImportFirstRule } from './react-import-first.rule';
import { StaticExecutionReasonRule } from './static-execution-reason.rule';
import { TypedRouteContextRule } from './typed-route-context.rule';
import { ZodSchemaConventionRule } from './zod-schema-convention.rule';

const SOURCE_FILES = ['**/*.{ts,tsx,mts,cts}'];

const TEST_FILES = ['**/__tests__/**', '**/*.test.{ts,tsx,mts,cts}', '**/*.spec.{ts,tsx,mts,cts}'];

/**
 * V-C-10: no explicit cast. `as const` is always allowed; `satisfies`, a generic or a narrower type
 * replaces the rest.
 */
const NO_CAST_RULE = 'typescript/consistent-type-assertions';

/** A component is declared as `function App()`, so functions may be PascalCase too. */
const COMPONENT_FUNCTION_SELECTOR = { selector: 'function', format: ['camelCase', 'PascalCase'] };

/**
 * The rules the house adds to the native preset, as overrides in the order they apply: later wins.
 * They run as JS rules next to the native ones, in one pass. Globs start with a double star because oxlint
 * matches them from the folder of the config file.
 */
export class HouseRuleSet {
  /**
   * The naming convention, the house rules, the async style rules and the blank-line rules. Tests are exempt from
   * most of the house rules: a test throws a plain `Error` on purpose and stubs what it does not build, and awaits its
   * setup steps one after the other. One rule only warns, so a project adopts it without failing its lint:
   * `const-class-values` (V-C-08); the cast rule (V-C-10) is an error. `restrict-execution-call-sites` is not here: an
   * application turns it on with its own list of files.
   */
  static base(): ILintOverride[] {
    return [
      {
        files: SOURCE_FILES,
        rules: {
          [NamingConventionRule.NAME]: NamingConventionRule.build(),
          [BlankLineBetweenDeclarationsRule.NAME]: BlankLineBetweenDeclarationsRule.build(),
          [MaxParamsOwnRule.NAME]: MaxParamsOwnRule.build(),
          [NoCallInLoopHeadRule.NAME]: NoCallInLoopHeadRule.build(),
          'max-depth': ['error', 3],
          [ArrowBodyStyleRule.NAME]: ArrowBodyStyleRule.build(),
          [NoNewErrorRule.NAME]: NoNewErrorRule.build(),
          [NoTypedRequestJSONRule.NAME]: NoTypedRequestJSONRule.build(),
          [NoShadowFrameworkTypeRule.NAME]: NoShadowFrameworkTypeRule.build(),
          [PreferTNullableRule.NAME]: PreferTNullableRule.build(),
          [PreferSharedValueTypesRule.NAME]: PreferSharedValueTypesRule.build(),
          [NoUnitSuffixedQuantityRule.NAME]: NoUnitSuffixedQuantityRule.build(),
          [PreferExecutionSleepRule.NAME]: PreferExecutionSleepRule.build(),
          [StaticExecutionReasonRule.NAME]: StaticExecutionReasonRule.build(),
          [PreferHTTPMethodRule.NAME]: PreferHTTPMethodRule.build(),
          [PreferFrameworkAPIRule.NAME]: PreferFrameworkAPIRule.build({ hooks: false }),
          [ConstClassValuesRule.NAME]: ConstClassValuesRule.build({ severity: 'warn' }),
          [ZodSchemaConventionRule.NAME]: ZodSchemaConventionRule.build(),
          [TypedRouteContextRule.NAME]: TypedRouteContextRule.build(),
          [NO_CAST_RULE]: ['error', { assertionStyle: 'never' }],
          [NoInlineAwaitRule.NAME]: NoInlineAwaitRule.build(),
          [NoReturnAwaitRule.NAME]: NoReturnAwaitRule.build(),
          [NoAwaitNewChainRule.NAME]: NoAwaitNewChainRule.build(),
          [NoAwaitPromiseChainRule.NAME]: NoAwaitPromiseChainRule.build(),
          [NoSilentCatchRule.NAME]: NoSilentCatchRule.build(),
          [PreferPromiseAllRule.NAME]: PreferPromiseAllRule.build(),
          [PaddingLineBetweenStatementsRule.NAME]: PaddingLineBetweenStatementsRule.build(),
          [LinesBetweenClassMembersRule.NAME]: LinesBetweenClassMembersRule.build(),
        },
      },
      {
        files: TEST_FILES,
        rules: {
          [NoUnitSuffixedQuantityRule.NAME]: 'off',
          [PreferSharedValueTypesRule.NAME]: 'off',
          [NoNewErrorRule.NAME]: 'off',
          [NoShadowFrameworkTypeRule.NAME]: 'off',
          [PreferExecutionSleepRule.NAME]: 'off',
          [StaticExecutionReasonRule.NAME]: 'off',
          [PreferHTTPMethodRule.NAME]: 'off',
          [PreferFrameworkAPIRule.NAME]: 'off',
          [ConstClassValuesRule.NAME]: 'off',
          [NO_CAST_RULE]: 'off',
          [PreferPromiseAllRule.NAME]: 'off',
        },
      },
    ];
  }

  /**
   * What a React project adds: PascalCase functions in `.jsx` and `.tsx` files, where a component is declared as
   * `function App()`; `no-leaked-render` (a JSX child is drawn with `cond ? <X /> : null`, never `cond && <X />`, which
   * draws `0` when `cond` is `0`); the hook rules (a hook never gets an async function, an effect callback returns a
   * cleanup on every path or on none); and the framework-API rule with its hook rows on, since a hook or a util in a
   * `.ts` file reaches the browser as well as a component does. A test stubs the browser on purpose.
   */
  static react(): ILintOverride[] {
    return [
      {
        files: JSX_FILES,
        rules: {
          [NamingConventionRule.NAME]: NamingConventionRule.build({
            extraSelectors: [COMPONENT_FUNCTION_SELECTOR],
          }),
          [NoLeakedRenderRule.NAME]: NoLeakedRenderRule.build(),
        },
      },
      {
        files: SOURCE_FILES,
        rules: {
          [NoAsyncHookCallbackRule.NAME]: NoAsyncHookCallbackRule.build(),
          [ReactImportFirstRule.NAME]: ReactImportFirstRule.build(),
          [EffectCleanupConsistencyRule.NAME]: EffectCleanupConsistencyRule.build(),
          [PreferFrameworkAPIRule.NAME]: PreferFrameworkAPIRule.build({ hooks: true }),
        },
      },
      { files: TEST_FILES, rules: { [PreferFrameworkAPIRule.NAME]: 'off' } },
    ];
  }
}
