import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AsyncFunctionSupport } from './async-function-support';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { HookSupport } from './hook-support';
import { LintRule } from '../lint-rule';
import type { ILintRule } from '../lint-types';

/**
 * `@venizia/no-async-hook-callback`. A hook callback is plain Promise style: no `async` function and no `await`
 * anywhere inside a `use[A-Z]...` call (`React.useX` too). `useEffect(async () => {})` makes the callback return a
 * promise where React expects a cleanup function or nothing, and an `async function load()` declared inside a sync
 * callback and called there has the same shape one step down. Handle the promise with `.then`, `.catch` and
 * `.finally`. An async function declared outside every hook call (a handler passed to a component) is left alone, and an async generator is not reported.
 */
export class NoAsyncHookCallbackRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/no-async-hook-callback`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'problem',
      schema: [],
      messages: {
        asyncCallback:
          'Do not use async or await inside `{{hook}}`; use a sync callback and handle the promise inside it with .then/.catch/.finally.',
      },
    },
    create: (context) => {
      const check = (node: Rule.Node) => {
        const hook = AsyncFunctionSupport.isAsyncFunction({ node })
          ? NoAsyncHookCallbackRule.hookAround({ node })
          : undefined;

        if (hook !== undefined) {
          context.report({ node, messageId: 'asyncCallback', data: { hook } });
        }
      };

      return {
        [AstNodeTypes.FUNCTION_DECLARATION]: check,
        [AstNodeTypes.FUNCTION_EXPRESSION]: check,
        [AstNodeTypes.ARROW_FUNCTION_EXPRESSION]: check,
      };
    },
  });

  /** The name of the nearest hook call that has `node` among its arguments, at any depth, or `undefined`. */
  private static hookAround(opts: { node: Rule.Node }): string | undefined {
    let child: unknown = opts.node;
    let current = AwaitSupport.parentOf({ node: child });

    while (current) {
      const args = AstNode.readField({ node: current, key: 'arguments' });
      const hook =
        AstNode.getType({ node: current }) === AstNodeTypes.CALL_EXPRESSION
          ? HookSupport.calleeName({ call: current })
          : undefined;

      if (HookSupport.isHook({ name: hook }) && Array.isArray(args) && args.includes(child)) {
        return hook;
      }

      child = current;
      current = AwaitSupport.parentOf({ node: current });
    }

    return undefined;
  }

  static build(opts: { severity?: TRuleSeverity } = {}): TRuleSeverity {
    return opts.severity ?? 'error';
  }
}
