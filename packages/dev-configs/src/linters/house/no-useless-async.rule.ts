import type { Linter, Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AsyncFunctionSupport } from './async-function-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

/**
 * `@venizia/no-useless-async`. An async function that never awaits drops `async`: it returns the promise it
 * already has, or `Promise.resolve(value)`. `async` on a function with no `await` only changes a throw into a
 * rejection, and that is rarely what the author meant. It reports and never fixes: dropping `async` is only
 * safe when the function already returns a promise and cannot throw before it.
 *
 * `allowOverridingPromise` (default `true`, the owner's decision of 17 December 2026) leaves a class member alone
 * when its class extends another class or implements an interface: the member keeps the rejection semantics of the
 * signature it fills in. Every other async function with no `await` drops `async`; `false` makes the members report too. Without type
 * information the base member's return type is not read; the class heading is the evidence. Test files are exempt
 * (see `asyncRuleConfigs`): a stub mirrors the signature of what it replaces.
 */
export class NoUselessAsyncRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/no-useless-async`;

  static readonly RULE: Rule.RuleModule = {
    meta: {
      type: 'suggestion',
      schema: [
        {
          type: 'object',
          properties: { allowOverridingPromise: { type: 'boolean' } },
          additionalProperties: false,
        },
      ],
      messages: {
        useless:
          'Drop `async`: nothing in this function awaits. Return the promise it has, or `Promise.resolve(value)` for a plain value.',
      },
    },
    create: (context) => {
      const allow =
        AstNode.readField({ node: context.options[0], key: 'allowOverridingPromise' }) !== false;

      const check = (node: Rule.Node) => {
        if (!AsyncFunctionSupport.isAsyncFunction({ node })) {
          return;
        }

        const { awaits } = AsyncFunctionSupport.ownAsync({
          fn: node,
          sourceCode: context.sourceCode,
        });

        if (awaits.length === 0 && !(allow && AsyncFunctionSupport.isInheritingMember({ node }))) {
          context.report({ node, messageId: 'useless' });
        }
      };

      return {
        [AstNodeTypes.FUNCTION_DECLARATION]: check,
        [AstNodeTypes.FUNCTION_EXPRESSION]: check,
        [AstNodeTypes.ARROW_FUNCTION_EXPRESSION]: check,
      };
    },
  };

  static build(
    opts: { severity?: TRuleSeverity; allowOverridingPromise?: boolean } = {},
  ): Linter.RuleEntry {
    const { severity = 'error', allowOverridingPromise } = opts;

    return allowOverridingPromise === undefined
      ? [severity]
      : [severity, { allowOverridingPromise }];
  }
}
