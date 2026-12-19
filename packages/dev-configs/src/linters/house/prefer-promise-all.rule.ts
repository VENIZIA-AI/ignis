import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { LintRule } from '../lint-rule';
import type { ILintRule } from '../lint-types';

/** Names that stand for one transaction or connection, where two calls must not overlap. */
const SHARED_RECEIVER = /^(tx|trx|transaction|conn|connection)$/i;

/**
 * `@venizia/prefer-promise-all`. Two awaited declarations in a row where the second does not use what the first
 * declares start together: `const [a, b] = await Promise.all([f(), g()])`. It reports and never fixes: it cannot see
 * whether the second call depends on an effect of the first, only on its result. A `using` declaration is skipped
 * (the order of acquire and dispose matters), and so are two calls on one transaction or connection (an identifier
 * such as `tx`, `trx`, `transaction`, `conn` or `connection`, also as `this.tx`): they run one after the other.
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
            !PreferPromiseAllRule.isShared({ first, second }) &&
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
   * What the awaited call chain of a declaration goes through: the name it starts on (`tx` in
   * `tx.insert(u).values(x)`, `trx` in `this.trx.run(x)`, the member read off `this`) and whether any call of the
   * chain is handed a `transaction` property in an options object.
   */
  private static chainOf(opts: { declaration: Rule.Node }): {
    root?: string;
    isTransactional: boolean;
  } {
    const declarators = AstNode.readField({ node: opts.declaration, key: 'declarations' });
    const awaited = AstNode.readField({
      node: Array.isArray(declarators) ? declarators[0] : undefined,
      key: 'init',
    });
    let current: unknown = AstNode.readField({ node: awaited, key: 'argument' });
    let holder: unknown;
    let root: unknown;
    let isTransactional = false;

    while (current && root === undefined) {
      const type = AstNode.getType({ node: current });

      if (type === AstNodeTypes.CALL_EXPRESSION) {
        isTransactional =
          isTransactional ||
          PreferPromiseAllRule.hasTransactionProperty({
            nodes: AstNode.readField({ node: current, key: 'arguments' }),
          });
      }

      holder =
        type === AstNodeTypes.MEMBER_EXPRESSION
          ? AstNode.readField({ node: current, key: 'property' })
          : holder;
      root =
        type === AstNodeTypes.IDENTIFIER
          ? AstNode.readField({ node: current, key: 'name' })
          : undefined;
      root =
        type === AstNodeTypes.THIS_EXPRESSION
          ? AstNode.readField({ node: holder, key: 'name' })
          : root;
      current = AstNode.readField({
        node: current,
        key: type === AstNodeTypes.MEMBER_EXPRESSION ? 'object' : 'callee',
      });
    }

    return { root: typeof root === 'string' ? root : undefined, isTransactional };
  }

  /** Whether an object literal among `nodes` has a `transaction` (or `tx`, `trx`) key, also in a nested object. */
  private static hasTransactionProperty(opts: { nodes: unknown }): boolean {
    const nodes = Array.isArray(opts.nodes) ? opts.nodes : [];

    return nodes.some((node: unknown) => {
      const properties = AstNode.readField({ node, key: 'properties' });

      return (
        AstNode.getType({ node }) === AstNodeTypes.OBJECT_EXPRESSION &&
        Array.isArray(properties) &&
        properties.some((property: unknown) => {
          const key = AstNode.readField({
            node: AstNode.readField({ node: property, key: 'key' }),
            key: 'name',
          });

          return (
            (typeof key === 'string' && SHARED_RECEIVER.test(key)) ||
            PreferPromiseAllRule.hasTransactionProperty({
              nodes: [AstNode.readField({ node: property, key: 'value' })],
            })
          );
        })
      );
    });
  }

  /** Two declarations whose calls go through the same transaction or connection, or both hand one in. */
  private static isShared(opts: { first: Rule.Node; second: Rule.Node }): boolean {
    const first = PreferPromiseAllRule.chainOf({ declaration: opts.first });
    const second = PreferPromiseAllRule.chainOf({ declaration: opts.second });

    return (
      (first.isTransactional && second.isTransactional) ||
      (first.root !== undefined && first.root === second.root && SHARED_RECEIVER.test(first.root))
    );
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

  static build(opts: { severity?: TRuleSeverity } = {}): TRuleSeverity {
    return opts.severity ?? 'error';
  }
}
