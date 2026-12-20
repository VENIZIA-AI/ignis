import type { Rule } from 'eslint';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintSeverity } from '../lint-types';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

/**
 * `@venizia/arrow-body-style`. The body of an arrow function is a block (`() => { return x; }`), never an expression.
 * It replaces the built-in rule of the same name, whose fixer drops `as X` and `satisfies X` from `() => ({ id }) as X`
 * and breaks `(({ id }) as X).id`: this fixer copies the body as written, parentheses, casts and comments included.
 */
export class ArrowBodyStyleRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/arrow-body-style`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [],
      messages: {
        useBlock: 'Write the body of an arrow function as a block: `() => { return value; }`.',
      },
    },
    create: (context) => {
      const { sourceCode } = context;

      /** The text from the first token after `=>` to the end of the body, its own parentheses included. */
      const bodyText = (opts: { arrow: Rule.Node; body: Rule.Node }) => {
        const arrowToken = sourceCode.getTokenBefore(opts.body, {
          filter: (token) => {
            return token.type === 'Punctuator' && token.value === '=>';
          },
        });
        const first = arrowToken ? sourceCode.getTokenAfter(arrowToken) : null;
        const bodyEnd = opts.body.range?.[1];

        if (!arrowToken || !first || bodyEnd === undefined) {
          return undefined;
        }

        let depth = 0;
        let end = first.range[1];
        let token: typeof first | null = first;

        while (token && (token.range[0] < bodyEnd || depth !== 0)) {
          if (token.type === 'Punctuator' && token.value === '(') {
            depth += 1;
          } else if (token.type === 'Punctuator' && token.value === ')') {
            depth -= 1;
          }

          end = token.range[1];
          token = sourceCode.getTokenAfter(token);
        }

        const range: [number, number] = [arrowToken.range[1], end];

        return {
          comments: sourceCode.text.slice(arrowToken.range[1], first.range[0]).trim(),
          text: sourceCode.text.slice(first.range[0], end),
          range,
        };
      };

      return {
        [AstNodeTypes.ARROW_FUNCTION_EXPRESSION]: (node: Rule.Node) => {
          const body = AstNode.readField({ node, key: 'body' });

          if (
            !AwaitSupport.isNode(body) ||
            AstNode.getType({ node: body }) === AstNodeTypes.BLOCK_STATEMENT
          ) {
            return;
          }

          const found = bodyText({ arrow: node, body });

          context.report({
            node,
            messageId: 'useBlock',
            fix: found
              ? (fixer) => {
                  const lead = found.comments
                    ? `${found.comments}${found.comments.includes('//') ? '\n' : ' '}`
                    : '';

                  return fixer.replaceTextRange(found.range, ` { ${lead}return ${found.text}; }`);
                }
              : null,
          });
        },
      };
    },
  });

  static build(opts: { severity?: TLintSeverity } = {}): TLintSeverity {
    return opts.severity ?? 'error';
  }
}
