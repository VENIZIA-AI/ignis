import type { ESLint } from 'eslint';
import { HOUSE_PLUGIN_NAMESPACE } from './common';
import { ConstClassValuesRule } from './const-class-values.rule';
import { EffectCleanupConsistencyRule } from './effect-cleanup-consistency.rule';
import { MaxParamsOwnRule } from './max-params-own.rule';
import { NoAsyncHookCallbackRule } from './no-async-hook-callback.rule';
import { NoCallInLoopHeadRule } from './no-call-in-loop-head.rule';
import { NoAwaitNewChainRule } from './no-await-new-chain.rule';
import { NoAwaitPromiseChainRule } from './no-await-promise-chain.rule';
import { NoInlineAwaitRule } from './no-inline-await.rule';
import { NoLeakedRenderRule } from './no-leaked-render.rule';
import { NoNewErrorRule } from './no-new-error.rule';
import { NoParentImportRule } from './no-parent-import.rule';
import { NoReturnAwaitRule } from './no-return-await.rule';
import { NoShadowFrameworkTypeRule } from './no-shadow-framework-type.rule';
import { NoSilentCatchRule } from './no-silent-catch.rule';
import { NoTypedRequestJsonRule } from './no-typed-request-json.rule';
import { NoUnbracedCaseRule } from './no-unbraced-case.rule';
import { NoUselessAsyncRule } from './no-useless-async.rule';
import { PreferFrameworkApiRule } from './prefer-framework-api.rule';
import { PreferHttpMethodRule } from './prefer-http-method.rule';
import { PreferPromiseAllRule } from './prefer-promise-all.rule';
import { PreferPromiseTailRule } from './prefer-promise-tail.rule';
import { PreferExecutionSleepRule } from './prefer-execution-sleep.rule';
import { PreferTNullableRule } from './prefer-tnullable.rule';
import { RestrictExecutionCallSitesRule } from './restrict-execution-call-sites.rule';
import { StaticExecutionReasonRule } from './static-execution-reason.rule';
import { TypedRouteContextRule } from './typed-route-context.rule';
import { ZodSchemaConventionRule } from './zod-schema-convention.rule';

/** The ESLint plugin that carries the house rules oxlint cannot express, registered as `@venizia`. */
export const houseEslintPlugin: ESLint.Plugin = {
  meta: { name: `${HOUSE_PLUGIN_NAMESPACE}/eslint-plugin` },
  rules: {
    'const-class-values': ConstClassValuesRule.RULE,
    'effect-cleanup-consistency': EffectCleanupConsistencyRule.RULE,
    'max-params-own': MaxParamsOwnRule.RULE,
    'no-call-in-loop-head': NoCallInLoopHeadRule.RULE,
    'no-async-hook-callback': NoAsyncHookCallbackRule.RULE,
    'no-await-new-chain': NoAwaitNewChainRule.RULE,
    'no-await-promise-chain': NoAwaitPromiseChainRule.RULE,
    'no-inline-await': NoInlineAwaitRule.RULE,
    'no-leaked-render': NoLeakedRenderRule.RULE,
    'no-new-error': NoNewErrorRule.RULE,
    'no-parent-import': NoParentImportRule.RULE,
    'no-return-await': NoReturnAwaitRule.RULE,
    'no-shadow-framework-type': NoShadowFrameworkTypeRule.RULE,
    'no-silent-catch': NoSilentCatchRule.RULE,
    'no-typed-request-json': NoTypedRequestJsonRule.RULE,
    'no-unbraced-case': NoUnbracedCaseRule.RULE,
    'no-useless-async': NoUselessAsyncRule.RULE,
    'prefer-framework-api': PreferFrameworkApiRule.RULE,
    'prefer-http-method': PreferHttpMethodRule.RULE,
    'prefer-promise-all': PreferPromiseAllRule.RULE,
    'prefer-promise-tail': PreferPromiseTailRule.RULE,
    'prefer-execution-sleep': PreferExecutionSleepRule.RULE,
    'prefer-tnullable': PreferTNullableRule.RULE,
    'restrict-execution-call-sites': RestrictExecutionCallSitesRule.RULE,
    'static-execution-reason': StaticExecutionReasonRule.RULE,
    'typed-route-context': TypedRouteContextRule.RULE,
    'zod-schema-convention': ZodSchemaConventionRule.RULE,
  },
};
