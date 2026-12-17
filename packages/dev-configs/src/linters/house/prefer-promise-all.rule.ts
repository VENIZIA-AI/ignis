import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

/**
 * `@venizia/prefer-promise-all`. Two awaited declarations in a row where the second does not use what the first
 * declares start together: `const [a, b] = await Promise.all([f(), g()])`. It reports and never fixes: it cannot see
 * whether the second call depends on an effect of the first, only on its result.
 */
export class PreferPromiseAllRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/prefer-promise-all`;

  static readonly RULE: Rule.RuleModule = {
    meta: {
      type: 'suggestion',
      schema: [],
      messages: {
        together:
          'These two awaits do not use each other: start both and await them together, `const [a, b] = await Promise.all([f(), g()])`.',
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
            !PreferPromiseAllRule.isUsedIn({ sourceCode, declaration: first, statement: second })
          ) {
            context.report({ node: second, messageId: 'together' });
          }
        }
      };

      return { [AstNodeTypes.BLOCK_STATEMENT]: check, [AstNodeTypes.PROGRAM]: check };
    },
  };

  /** `const x = await ...` with one declarator. */
  private static isAwaitedDeclaration(opts: { node: unknown }): boolean {
    const { node } = opts;
    const declarators = AstNode.readField({ node, key: 'declarations' });

    return (
      AstNode.getType({ node }) === AstNodeTypes.VARIABLE_DECLARATION &&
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
