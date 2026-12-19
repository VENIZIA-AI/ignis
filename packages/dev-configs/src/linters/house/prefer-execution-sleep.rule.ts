import type { Rule, Scope } from 'eslint';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { ImportSupport } from './import-support';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintRuleEntry, TLintSeverity } from '../lint-types';

/**
 * `@venizia/prefer-execution-sleep`. A sleep written by hand, `new Promise((resolve) => setTimeout(resolve, ms))`, is
 * `Execution.sleep({ duration })` (`@venizia/ignis-helpers/core`). The callback may be a short arrow, or a block with the one
 * `setTimeout(resolve, ms);` statement (or `return setTimeout(resolve, ms);`). A callback that does anything else is
 * not a sleep.
 *
 * The fix replaces the expression with `{ value: <delay>, unit: DurationUnits.MILLISECOND }` and adds the `Execution`
 * import; it needs `DurationUnits` already imported as a value, and without it the finding is reported but not fixed.
 * `source` is where `Execution` comes from, `null` (or `false`, the spelling a `lint.toml` has) turns the fix off.
 */
export class PreferExecutionSleepRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/prefer-execution-sleep`;

  static readonly DEFAULT_SOURCE = '@venizia/ignis-helpers/core';

  /** The `setTimeout(<resolve>, <delay>)` call a sleep callback consists of, or `undefined`. */
  private static delayOf(opts: { callback: unknown }): Rule.Node | undefined {
    const { callback } = opts;
    const type = AstNode.getType({ node: callback });

    if (
      type !== AstNodeTypes.ARROW_FUNCTION_EXPRESSION &&
      type !== AstNodeTypes.FUNCTION_EXPRESSION
    ) {
      return undefined;
    }

    const params: unknown = AstNode.readField({ node: callback, key: 'params' });
    const [param] = Array.isArray(params) ? params : [];

    if (
      !Array.isArray(params) ||
      params.length !== 1 ||
      AstNode.getType({ node: param }) !== AstNodeTypes.IDENTIFIER
    ) {
      return undefined;
    }

    let body: unknown = AstNode.readField({ node: callback, key: 'body' });

    if (AstNode.getType({ node: body }) === AstNodeTypes.BLOCK_STATEMENT) {
      const statements: unknown = AstNode.readField({ node: body, key: 'body' });
      const [only] = Array.isArray(statements) ? statements : [];

      if (!Array.isArray(statements) || statements.length !== 1) {
        return undefined;
      }

      body =
        AstNode.getType({ node: only }) === AstNodeTypes.EXPRESSION_STATEMENT
          ? AstNode.readField({ node: only, key: 'expression' })
          : AstNode.getType({ node: only }) === AstNodeTypes.RETURN_STATEMENT
            ? AstNode.readField({ node: only, key: 'argument' })
            : undefined;
    }

    const callee = AstNode.readField({ node: body, key: 'callee' });
    const args: unknown = AstNode.readField({ node: body, key: 'arguments' });

    if (
      AstNode.getType({ node: body }) !== AstNodeTypes.CALL_EXPRESSION ||
      AstNode.readField({ node: callee, key: 'name' }) !== 'setTimeout' ||
      !Array.isArray(args) ||
      args.length !== 2
    ) {
      return undefined;
    }

    const [resolver, delay] = args;
    const isResolver =
      AstNode.getType({ node: resolver }) === AstNodeTypes.IDENTIFIER &&
      AstNode.readField({ node: resolver, key: 'name' }) ===
        AstNode.readField({ node: param, key: 'name' });

    return isResolver && AstNode.isNode(delay) ? delay : undefined;
  }

  /** `Execution.sleep({ duration: { value: <delay>, unit: DurationUnits.MILLISECOND } })`, written with the names the file imports them as. */
  private static call(opts: {
    context: Rule.RuleContext;
    delay: Rule.Node;
    units: string;
  }): string {
    const { context, delay, units } = opts;
    const utility =
      ImportSupport.importedAs({ context, name: 'Execution', asValue: true }) ?? 'Execution';
    const text = context.sourceCode.getText(delay);

    return `${utility}.sleep({ duration: { value: ${text}, unit: ${units}.MILLISECOND } })`;
  }

  /**
   * Whether the file binds `Execution` to something else: an import from a module other than the helpers or the
   * configured `source`. The fix would call that one.
   */
  private static isForeign(opts: { context: Rule.RuleContext; source: string }): boolean {
    const { context, source } = opts;

    return context.sourceCode.ast.body.some((statement) => {
      const specifiers: unknown = AstNode.readField({ node: statement, key: 'specifiers' });
      const from = AstNode.readField({
        node: AstNode.readField({ node: statement, key: 'source' }),
        key: 'value',
      });

      if (
        !Array.isArray(specifiers) ||
        typeof from !== 'string' ||
        from === source ||
        from === '@venizia/ignis-helpers' ||
        from.startsWith('@venizia/ignis-helpers/')
      ) {
        return false;
      }

      return specifiers.some((specifier) => {
        const imported = AstNode.readField({
          node: AstNode.readField({ node: specifier, key: 'imported' }),
          key: 'name',
        });
        const local = AstNode.readField({
          node: AstNode.readField({ node: specifier, key: 'local' }),
          key: 'name',
        });

        return local === 'Execution' || imported === 'Execution';
      });
    });
  }

  /** Whether `setTimeout` at `node` resolves to a binding of the file (not the global timer). */
  private static isRebound(opts: { context: Rule.RuleContext; node: Rule.Node }): boolean {
    const { context, node } = opts;
    let scope: Scope.Scope | null = context.sourceCode.getScope(node);

    while (scope) {
      const variable = scope.set.get('setTimeout');

      if (variable && variable.defs.length > 0) {
        return true;
      }

      scope = scope.upper;
    }

    return false;
  }

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { source: { anyOf: [{ type: ['string', 'null'] }, { enum: [false] }] } },
          additionalProperties: false,
        },
      ],
      messages: {
        sleep:
          "Use `await Execution.sleep({ duration })`, not a hand-written `new Promise(resolve => setTimeout(resolve, ms))`: `import { Execution } from '{{source}}';`",
      },
    },
    create: (context) => {
      const options: unknown = context.options[0];
      const configured = AstNode.readField({ node: options, key: 'source' });
      const source =
        configured === null || configured === false
          ? undefined
          : typeof configured === 'string'
            ? configured
            : PreferExecutionSleepRule.DEFAULT_SOURCE;

      return {
        [AstNodeTypes.NEW_EXPRESSION]: (node: Rule.Node) => {
          const callee = AstNode.readField({ node, key: 'callee' });
          const args: unknown = AstNode.readField({ node, key: 'arguments' });

          if (
            AstNode.readField({ node: callee, key: 'name' }) !== 'Promise' ||
            !Array.isArray(args) ||
            args.length !== 1
          ) {
            return;
          }

          const delay = PreferExecutionSleepRule.delayOf({ callback: args[0] });

          if (delay === undefined) {
            return;
          }

          // A `setTimeout` the file binds itself (a parameter, a local, an import) is not the timer, and a comma expression is
          // not one delay: neither is a sleep.
          if (
            PreferExecutionSleepRule.isRebound({ context, node }) ||
            AstNode.getType({ node: delay }) === AstNodeTypes.SEQUENCE_EXPRESSION
          ) {
            return;
          }

          context.report({
            node,
            messageId: 'sleep',
            data: { source: source ?? PreferExecutionSleepRule.DEFAULT_SOURCE },
            fix: (fixer) => {
              if (
                PreferExecutionSleepRule.isForeign({
                  context,
                  source: source ?? PreferExecutionSleepRule.DEFAULT_SOURCE,
                })
              ) {
                return null;
              }

              if (
                source === undefined &&
                !ImportSupport.isInScope({ context, name: 'Execution' })
              ) {
                return null;
              }

              const units = ImportSupport.importedAs({
                context,
                name: 'DurationUnits',
                asValue: true,
              });

              if (units === undefined) {
                return null;
              }

              const imports = ImportSupport.ensure({
                context,
                fixer,
                name: 'Execution',
                source: source ?? PreferExecutionSleepRule.DEFAULT_SOURCE,
                isType: false,
              });

              return imports
                ? [
                    fixer.replaceText(
                      node,
                      PreferExecutionSleepRule.call({ context, delay, units }),
                    ),
                    ...imports,
                  ]
                : null;
            },
          });
        },
      };
    },
  });

  static build(
    opts: { severity?: TLintSeverity; source?: string | null | false } = {},
  ): TLintRuleEntry {
    const { severity = 'error', source } = opts;

    return source === undefined ? [severity] : [severity, { source }];
  }
}
