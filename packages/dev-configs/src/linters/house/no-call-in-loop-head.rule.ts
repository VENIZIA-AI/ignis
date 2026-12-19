import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintRuleEntry } from '../lint-types';

/**
 * `@venizia/no-call-in-loop-head`. The head of a `for...of` or `for...in` names what it walks: `for (const item of items)`.
 * A call in the head (`for (const entry of Object.entries(map))`) is reported; the iterable goes into a `const` in front
 * of the loop. A call inside a function written in the head is not looked at: it runs only if something calls it.
 * No fix: a name for the value is the author's.
 */
export class NoCallInLoopHeadRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/no-call-in-loop-head`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'suggestion',
      schema: [],
      messages: {
        call: 'A loop head is a name, not a call: put the iterable in a `const` before the loop.',
      },
    },
    create: (context) => {
      const { visitorKeys } = context.sourceCode;
      const FUNCTIONS = new Set<string>([
        AstNodeTypes.ARROW_FUNCTION_EXPRESSION,
        AstNodeTypes.FUNCTION_EXPRESSION,
      ]);

      const hasCall = (node: unknown): boolean => {
        const type = AstNode.getType({ node });

        if (type === undefined || FUNCTIONS.has(type)) {
          return false;
        }

        if (type === AstNodeTypes.CALL_EXPRESSION) {
          return true;
        }

        return (visitorKeys[type] ?? []).some((key) => {
          const child = AstNode.readField({ node, key });

          return Array.isArray(child) ? child.some(hasCall) : hasCall(child);
        });
      };

      const check = (node: Rule.Node) => {
        const right = AstNode.readField({ node, key: 'right' });

        if (hasCall(right) && AstNode.isNode(right)) {
          context.report({ node: right, messageId: 'call' });
        }
      };

      return { ForOfStatement: check, ForInStatement: check };
    },
  });

  static build(opts: { severity?: TRuleSeverity } = {}): TLintRuleEntry {
    const { severity = 'error' } = opts;

    return [severity];
  }
}
