import type { Rule } from 'eslint';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintSeverity } from '../lint-types';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

/** Names that stand for one transaction or connection, where two calls must not overlap. The whole name, so `transactionId` is not one. */
const SHARED_RECEIVER = /^(tx|trx|transaction|conn|connection)$/i;

/**
 * `@venizia/prefer-promise-all`. Two awaited declarations in a row where the second does not use what the first
 * declares start together: `const [a, b] = await Promise.all([f(), g()])`. It reports and never fixes: it cannot see
 * whether the second call depends on an effect of the first, only on its result. A `using` declaration is skipped
 * (the order of acquire and dispose matters), and so are two calls that both hand over or go through one transaction or
 * connection (a name such as `tx`, `trx`, `transaction`, `conn` or `connection`: a receiver, an option, a spread, a
 * positional argument, a branch of a conditional): they run one after the other. Cost: two calls that both take a business
 * object named `transaction` are not suggested either.
 */
export class PreferPromiseAllRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/prefer-promise-all`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'suggestion',
      schema: [],
      messages: {
        together:
          'These two awaits do not use each other: start both and await them together, `const [a, b] = await Promise.all([f(), g()])`. Check first that neither call needs the other to finish (a write the other reads, a shared connection).',
      },
    },
    create: (context) => {
      const { sourceCode } = context;

      const check = (node: unknown) => {
        const statements = AstNode.readField({ node, key: 'body' });

        if (!Array.isArray(statements)) {
          return;
        }

        const entries = [...statements.entries()];

        for (const [index, first] of entries) {
          const second: unknown = statements[index + 1];

          if (
            PreferPromiseAllRule.isAwaitedDeclaration({ node: first }) &&
            PreferPromiseAllRule.isAwaitedDeclaration({ node: second }) &&
            AwaitSupport.isNode(first) &&
            AwaitSupport.isNode(second) &&
            !PreferPromiseAllRule.isShared({ sourceCode, first, second }) &&
            !PreferPromiseAllRule.isUsedIn({ sourceCode, declaration: first, statement: second })
          ) {
            context.report({ node: second, messageId: 'together' });
          }
        }
      };

      return { [AstNodeTypes.BLOCK_STATEMENT]: check, [AstNodeTypes.PROGRAM]: check };
    },
  });

  /**
   * Whether the awaited expression of a declaration hands over or goes through a name of `SHARED_RECEIVER`: `tx` in
   * `tx.insert(u)`, `{ transaction }`, `...tx`, `this.tx`, a positional argument, or either branch of a conditional. One walk
   * over the expression; a nested function is not entered, because it may run later or never.
   */
  private static touchesShared(opts: {
    sourceCode: Rule.RuleContext['sourceCode'];
    node: unknown;
  }): boolean {
    const { sourceCode, node } = opts;
    const type = AstNode.getType({ node });

    if (type === undefined || PreferPromiseAllRule.FUNCTIONS.has(type)) {
      return false;
    }

    // A type is no value: only the expression under `!`, `as`, `satisfies` and `<T>x` is read.
    if (type.startsWith('TS')) {
      return (
        PreferPromiseAllRule.TYPED_EXPRESSIONS.has(type) &&
        PreferPromiseAllRule.touchesShared({
          sourceCode,
          node: AstNode.readField({ node, key: 'expression' }),
        })
      );
    }

    if (type === AstNodeTypes.IDENTIFIER || type === AstNodeTypes.PRIVATE_IDENTIFIER) {
      const name = AstNode.readField({ node, key: 'name' });

      return typeof name === 'string' && SHARED_RECEIVER.test(name);
    }

    return (sourceCode.visitorKeys[type] ?? []).some((key) => {
      const child = AstNode.readField({ node, key });

      return (Array.isArray(child) ? child : [child]).some((entry: unknown) => {
        return PreferPromiseAllRule.touchesShared({ sourceCode, node: entry });
      });
    });
  }

  private static readonly TYPED_EXPRESSIONS = new Set<string>([
    'TSNonNullExpression',
    'TSAsExpression',
    'TSSatisfiesExpression',
    'TSTypeAssertion',
  ]);

  private static readonly FUNCTIONS = new Set<string>([
    AstNodeTypes.FUNCTION_DECLARATION,
    AstNodeTypes.FUNCTION_EXPRESSION,
    AstNodeTypes.ARROW_FUNCTION_EXPRESSION,
  ]);

  /** Two declarations whose awaited expressions both hand over or go through one transaction or connection. */
  private static isShared(opts: {
    sourceCode: Rule.RuleContext['sourceCode'];
    first: Rule.Node;
    second: Rule.Node;
  }): boolean {
    const { sourceCode, first, second } = opts;

    return [first, second].every((declaration) => {
      const declarators = AstNode.readField({ node: declaration, key: 'declarations' });

      return PreferPromiseAllRule.touchesShared({
        sourceCode,
        node: AstNode.readField({
          node: Array.isArray(declarators) ? declarators[0] : undefined,
          key: 'init',
        }),
      });
    });
  }

  /** `const x = await ...` with one declarator, not a `using` one. */
  private static isAwaitedDeclaration(opts: { node: unknown }): boolean {
    const { node } = opts;
    const declarators = AstNode.readField({ node, key: 'declarations' });

    return (
      AstNode.getType({ node }) === AstNodeTypes.VARIABLE_DECLARATION &&
      !String(AstNode.readField({ node, key: 'kind' })).includes('using') &&
      Array.isArray(declarators) &&
      declarators.length === 1 &&
      AstNode.getType({ node: AstNode.readField({ node: declarators[0], key: 'init' }) }) ===
        AstNodeTypes.AWAIT_EXPRESSION
    );
  }

  /** Whether a name `declaration` declares is read anywhere in `statement`. */
  private static isUsedIn(opts: {
    sourceCode: Rule.RuleContext['sourceCode'];
    declaration: Rule.Node;
    statement: Rule.Node;
  }): boolean {
    const { sourceCode, declaration, statement } = opts;

    const [start, end] = AwaitSupport.rangeOf({ node: statement }) ?? [0, 0];

    return sourceCode.getDeclaredVariables(declaration).some((variable) => {
      return variable.references.some((reference) => {
        const [from, to] = AwaitSupport.rangeOf({ node: reference.identifier }) ?? [-1, -1];

        return from >= start && to <= end;
      });
    });
  }

  static build(opts: { severity?: TLintSeverity } = {}): TLintSeverity {
    return opts.severity ?? 'error';
  }
}
