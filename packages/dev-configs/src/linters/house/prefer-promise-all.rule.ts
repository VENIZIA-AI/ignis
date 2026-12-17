import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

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

  static readonly RULE: Rule.RuleModule = {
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
  };

  /** The receiver of the awaited call: `tx` in `tx.insert(x)`, `trx` in `this.trx.run(x)`. */
  private static receiverOf(opts: { declaration: Rule.Node }): string | undefined {
    const declarators = AstNode.readField({ node: opts.declaration, key: 'declarations' });
    const awaited = AstNode.readField({
      node: Array.isArray(declarators) ? declarators[0] : undefined,
      key: 'init',
    });
    const call = AstNode.readField({ node: awaited, key: 'argument' });
    const callee = AstNode.readField({ node: call, key: 'callee' });
    const receiver = AstNode.readField({ node: callee, key: 'object' });
    const holder =
      AstNode.getType({ node: receiver }) === AstNodeTypes.MEMBER_EXPRESSION
        ? AstNode.readField({ node: receiver, key: 'property' })
        : receiver;
    const name = AstNode.readField({ node: holder, key: 'name' });

    return typeof name === 'string' ? name : undefined;
  }

  /** Two declarations whose calls go through the same transaction or connection. */
  private static isShared(opts: { first: Rule.Node; second: Rule.Node }): boolean {
    const names = [opts.first, opts.second].map((declaration) => {
      return PreferPromiseAllRule.receiverOf({ declaration });
    });

    return names[0] !== undefined && names[0] === names[1] && SHARED_RECEIVER.test(names[0]);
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
