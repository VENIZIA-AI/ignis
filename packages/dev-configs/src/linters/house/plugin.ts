import type { ILintPlugin } from '../lint-types';
import { ArrowBodyStyleRule } from './arrow-body-style.rule';
import { BlankLineBetweenDeclarationsRule } from './blank-line-between-declarations.rule';
import { HOUSE_PLUGIN_NAMESPACE } from './common';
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
import { NoParentImportRule } from './no-parent-import.rule';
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
import { RestrictExecutionCallSitesRule } from './restrict-execution-call-sites.rule';
import { StaticExecutionReasonRule } from './static-execution-reason.rule';
import { TypedRouteContextRule } from './typed-route-context.rule';
import { ZodSchemaConventionRule } from './zod-schema-convention.rule';

/** The plugin of the house rules, registered as `@venizia`: the rules oxlint has no native twin for. */
export const houseEslintPlugin: ILintPlugin = {
  meta: { name: `${HOUSE_PLUGIN_NAMESPACE}/eslint-plugin` },
  rules: {
    'arrow-body-style': ArrowBodyStyleRule.RULE,
    'const-class-values': ConstClassValuesRule.RULE,
    'effect-cleanup-consistency': EffectCleanupConsistencyRule.RULE,
    'max-params-own': MaxParamsOwnRule.RULE,
    'no-call-in-loop-head': NoCallInLoopHeadRule.RULE,
    'no-async-hook-callback': NoAsyncHookCallbackRule.RULE,
    'no-await-new-chain': NoAwaitNewChainRule.RULE,
    'no-await-promise-chain': NoAwaitPromiseChainRule.RULE,
    'no-inline-await': NoInlineAwaitRule.RULE,
    'blank-line-between-declarations': BlankLineBetweenDeclarationsRule.RULE,
    'no-leaked-render': NoLeakedRenderRule.RULE,
    'react-import-first': ReactImportFirstRule.RULE,
    'no-new-error': NoNewErrorRule.RULE,
    'no-parent-import': NoParentImportRule.RULE,
    'no-return-await': NoReturnAwaitRule.RULE,
    'no-shadow-framework-type': NoShadowFrameworkTypeRule.RULE,
    'no-silent-catch': NoSilentCatchRule.RULE,
    'no-typed-request-json': NoTypedRequestJSONRule.RULE,
    'no-unit-suffixed-quantity': NoUnitSuffixedQuantityRule.RULE,
    'lines-between-class-members': LinesBetweenClassMembersRule.RULE,
    'padding-line-between-statements': PaddingLineBetweenStatementsRule.RULE,
    'prefer-framework-api': PreferFrameworkAPIRule.RULE,
    'prefer-http-method': PreferHTTPMethodRule.RULE,
    'prefer-promise-all': PreferPromiseAllRule.RULE,
    'prefer-execution-sleep': PreferExecutionSleepRule.RULE,
    'prefer-tnullable': PreferTNullableRule.RULE,
    'prefer-shared-value-types': PreferSharedValueTypesRule.RULE,
    'restrict-execution-call-sites': RestrictExecutionCallSitesRule.RULE,
    'static-execution-reason': StaticExecutionReasonRule.RULE,
    'typed-route-context': TypedRouteContextRule.RULE,
    'zod-schema-convention': ZodSchemaConventionRule.RULE,
  },
};
