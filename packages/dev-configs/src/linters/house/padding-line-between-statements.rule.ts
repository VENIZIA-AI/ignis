// The blank-line logic follows `padding-line-between-statements` and `lines-between-class-members` of
// @stylistic/eslint-plugin, with the options of the house preset fixed in. Their notice is in LICENSE.md:
// Copyright OpenJS Foundation and other contributors, <www.openjsf.org>
// Copyright (c) 2023-PRESENT ESLint Stylistic contributors (MIT).
import type { AST, Rule } from 'eslint';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintRuleEntry, TLintSeverity } from '../lint-types';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

const FUNCTION_TYPES = new Set([
  AstNodeTypes.FUNCTION_EXPRESSION,
  AstNodeTypes.ARROW_FUNCTION_EXPRESSION,
  AstNodeTypes.FUNCTION_DECLARATION,
]);

const LABELED_STATEMENT = 'LabeledStatement';

const DO_WHILE_STATEMENT = 'DoWhileStatement';

const SWITCH_STATEMENT = 'SwitchStatement';

const TS_MODULE_BLOCK = 'TSModuleBlock';

/** The nodes in a field of a node: what an array field of a statement holds. */
const readNodes = (opts: { node: unknown; key: string }): Rule.Node[] => {
  const value = AstNode.readField(opts);

  return Array.isArray(value) ? value.filter(AstNode.isNode) : [];
};

/** What a token and a comment have in common: a place in the source. */
interface ISpan {
  loc?: AST.SourceLocation | null;
  range?: AST.Range;
}

const startLine = (span: ISpan): number => {
  return span.loc?.start.line ?? 0;
};

const endLine = (span: ISpan): number => {
  return span.loc?.end.line ?? 0;
};

const typeOf = (node: unknown): string | undefined => {
  return AstNode.getType({ node });
};

/**
 * `@venizia/padding-line-between-statements`: a blank line after the imports, before a `return` that follows another
 * statement, and around every block-like statement (a statement that ends in a block: `if`, `for`, `try`, a function,
 * a class, an immediately invoked function). Stacked `case` labels stay together, or `no-fallthrough` reads the empty one
 * as a fall-through. The options are fixed: the house preset is the only one. The fix adds the blank line.
 */
export class PaddingLineBetweenStatementsRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/padding-line-between-statements`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'layout',
      fixable: 'whitespace',
      schema: [],
      messages: { blankLine: 'Expected blank line before this statement.' },
    },
    create: (context) => {
      const { sourceCode } = context;

      const isSameLine = (opts: { before: ISpan; after: ISpan }) => {
        return endLine(opts.before) === startLine(opts.after);
      };

      const firstWord = (node: Rule.Node) => {
        return sourceCode.getFirstToken(node)?.value;
      };

      const skipChain = (node: unknown): unknown => {
        return typeOf(node) === AstNodeTypes.CHAIN_EXPRESSION
          ? AstNode.readField({ node, key: 'expression' })
          : node;
      };

      const isInvokedFunction = (node: Rule.Node) => {
        if (typeOf(node) !== AstNodeTypes.EXPRESSION_STATEMENT) {
          return false;
        }

        let expression = skipChain(AstNode.readField({ node, key: 'expression' }));

        if (typeOf(expression) === AstNodeTypes.UNARY_EXPRESSION) {
          expression = skipChain(AstNode.readField({ node: expression, key: 'argument' }));
        }

        if (typeOf(expression) !== AstNodeTypes.CALL_EXPRESSION) {
          return false;
        }

        let callee = AstNode.readField({ node: expression, key: 'callee' });

        while (typeOf(callee) === AstNodeTypes.SEQUENCE_EXPRESSION) {
          callee = readNodes({ node: callee, key: 'expressions' }).at(-1);
        }

        return FUNCTION_TYPES.has(String(typeOf(callee)));
      };

      const isBlockLike = (node: Rule.Node) => {
        if (
          typeOf(node) === DO_WHILE_STATEMENT &&
          typeOf(AstNode.readField({ node, key: 'body' })) === AstNodeTypes.BLOCK_STATEMENT
        ) {
          return true;
        }

        if (isInvokedFunction(node)) {
          return true;
        }

        const last = sourceCode.getLastToken(node, {
          filter: (token) => {
            return token.value !== ';' || token.type !== 'Punctuator';
          },
        });

        if (last?.value !== '}' || last.type !== 'Punctuator') {
          return false;
        }

        const inner = typeOf(sourceCode.getNodeByRangeIndex(last.range[0]));

        return inner === AstNodeTypes.BLOCK_STATEMENT || inner === SWITCH_STATEMENT;
      };

      const isCaseLabel = (node: Rule.Node) => {
        const type = typeOf(node);

        return (
          (type === AstNodeTypes.SWITCH_CASE || type === AstNodeTypes.EXPORT_DEFAULT_DECLARATION) &&
          (firstWord(node) === 'case' || firstWord(node) === 'default')
        );
      };

      const unwrapLabel = (node: Rule.Node): Rule.Node => {
        const body = AstNode.readField({ node, key: 'body' });

        return typeOf(node) === LABELED_STATEMENT && AstNode.isNode(body)
          ? unwrapLabel(body)
          : node;
      };

      const needsBlankLine = (opts: { previous: Rule.Node; next: Rule.Node }) => {
        const { previous, next } = opts;

        if (isCaseLabel(previous) && isCaseLabel(next)) {
          return false;
        }

        if (
          isBlockLike(next) ||
          isBlockLike(previous) ||
          (typeOf(next) === AstNodeTypes.RETURN_STATEMENT && firstWord(next) === 'return')
        ) {
          return true;
        }

        return (
          typeOf(previous) === AstNodeTypes.IMPORT_DECLARATION &&
          typeOf(next) !== AstNodeTypes.IMPORT_DECLARATION
        );
      };

      /** The token a statement ends on: its `;` unless that sits alone on a line the next statement starts on. */
      const endToken = (node: Rule.Node) => {
        const semicolon = sourceCode.getLastToken(node);

        if (!semicolon) {
          return null;
        }

        const before = sourceCode.getTokenBefore(semicolon);
        const after = sourceCode.getTokenAfter(semicolon);

        return before &&
          after &&
          before.range[0] >= (node.range?.[0] ?? 0) &&
          semicolon.value === ';' &&
          !isSameLine({ before, after: semicolon }) &&
          isSameLine({ before: semicolon, after })
          ? before
          : semicolon;
      };

      const checkList = (statements: Rule.Node[]) => {
        for (let index = 1; index < statements.length; index++) {
          const previous = unwrapLabel(statements[index - 1]);
          const next = unwrapLabel(statements[index]);
          const previousEnd = endToken(previous);
          const nextStart = sourceCode.getFirstToken(statements[index]);

          if (!previousEnd || !nextStart) {
            continue;
          }

          const tokens: ISpan[] = [
            previousEnd,
            ...sourceCode.getTokensBetween(previousEnd, nextStart, { includeComments: true }),
            nextStart,
          ];
          const isPadded = tokens.some((token, position) => {
            return position > 0 && startLine(token) - endLine(tokens[position - 1]) >= 2;
          });

          if (isPadded || !needsBlankLine({ previous, next })) {
            continue;
          }

          context.report({
            node: statements[index],
            messageId: 'blankLine',
            fix: (fixer) => {
              let tail: ISpan = previousEnd;
              const following =
                sourceCode.getFirstTokenBetween(previousEnd, statements[index], {
                  includeComments: true,
                  filter: (token) => {
                    if (isSameLine({ before: tail, after: token })) {
                      tail = token;

                      return false;
                    }

                    return true;
                  },
                }) ?? statements[index];
              const isTogether = isSameLine({ before: tail, after: following });

              return tail.range
                ? fixer.insertTextAfterRange(tail.range, isTogether ? '\n\n' : '\n')
                : null;
            },
          });
        }
      };

      const checkField = (opts: { key: string }) => {
        return (node: unknown) => {
          checkList(readNodes({ node, key: opts.key }));
        };
      };

      return {
        [AstNodeTypes.PROGRAM]: checkField({ key: 'body' }),
        [AstNodeTypes.BLOCK_STATEMENT]: checkField({ key: 'body' }),
        [AstNodeTypes.STATIC_BLOCK]: checkField({ key: 'body' }),
        [TS_MODULE_BLOCK]: checkField({ key: 'body' }),
        [SWITCH_STATEMENT]: checkField({ key: 'cases' }),
        [AstNodeTypes.SWITCH_CASE]: checkField({ key: 'consequent' }),
      };
    },
  });

  static build(opts: { severity?: TLintSeverity } = {}): TLintRuleEntry {
    const { severity = 'error' } = opts;

    return [severity];
  }
}
