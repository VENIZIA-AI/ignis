import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintRuleEntry } from '../lint-types';

const BLANK_LINE = /\n[ \t]*\n/;

/** The node the `Program` visitor receives, read off the listener type: `estree` is not a dependency of this package. */
type TProgramNode = Parameters<NonNullable<Rule.RuleListener['Program']>>[0];

/**
 * `@venizia/blank-line-between-declarations`. Two statements of a module, one right after the other, have a blank line
 * between them: `export type A = ...;` directly above `export type B = ...;` is read as one block, and a doc comment
 * between them does not make a blank line. The fix adds the blank line. Left alone: two imports, two re-exports with a
 * `from` (a barrel), two directives, two overloads of one function, and two statements on the same line. It looks at the
 * top level of the module only; `@stylistic/padding-line-between-statements` pads inside a block.
 */
export class BlankLineBetweenDeclarationsRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/blank-line-between-declarations`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'layout',
      fixable: 'whitespace',
      schema: [],
      messages: { blankLine: 'Put a blank line between two declarations of a module.' },
    },
    create: (context) => {
      const typeOf = (node: unknown) => {
        return String(AstNode.getType({ node }));
      };

      const isImport = (node: unknown) => {
        return typeOf(node) === AstNodeTypes.IMPORT_DECLARATION;
      };

      const isReExport = (node: unknown) => {
        const type = typeOf(node);

        return (
          type === AstNodeTypes.EXPORT_ALL_DECLARATION ||
          (type === AstNodeTypes.EXPORT_NAMED_DECLARATION &&
            AstNode.readField({ node, key: 'source' }) !== null &&
            AstNode.readField({ node, key: 'source' }) !== undefined)
        );
      };

      const isDirective = (node: unknown) => {
        return typeof AstNode.readField({ node, key: 'directive' }) === 'string';
      };

      const nameOf = (node: unknown): string | undefined => {
        const name = AstNode.readField({
          node: AstNode.readField({ node, key: 'id' }),
          key: 'name',
        });

        return typeof name === 'string' ? name : undefined;
      };

      const readRange = (node: unknown) => {
        const range: unknown = AstNode.readField({ node, key: 'range' });

        return Array.isArray(range) ? range : [0, 0];
      };

      const readStart = (node: unknown): number => {
        return Number(readRange(node)[0]);
      };

      const readEnd = (node: unknown): number => {
        return Number(readRange(node)[1]);
      };

      /** An overload signature and the next overload or implementation of the same function. */
      const isOverload = (opts: { prev: unknown; next: unknown }) => {
        const { prev, next } = opts;

        const unwrap = (node: unknown) => {
          return typeOf(node) === AstNodeTypes.EXPORT_NAMED_DECLARATION
            ? AstNode.readField({ node, key: 'declaration' })
            : node;
        };

        const [left, right] = [unwrap(prev), unwrap(next)];
        const name = nameOf(left);

        return typeOf(left) === 'TSDeclareFunction' && name !== undefined && name === nameOf(right);
      };

      return {
        [AstNodeTypes.PROGRAM]: (program: TProgramNode) => {
          const body: unknown = AstNode.readField({ node: program, key: 'body' });

          if (!Array.isArray(body)) {
            return;
          }

          for (let index = 1; index < body.length; index += 1) {
            const prev = body[index - 1];
            const next = body[index];
            const prevEnd = readEnd(prev);
            const nextStart = readStart(next);
            const between = context.sourceCode.text.slice(prevEnd, nextStart);

            if (
              !between.includes('\n') ||
              BLANK_LINE.test(between) ||
              (isImport(prev) && isImport(next)) ||
              (isReExport(prev) && isReExport(next)) ||
              (isDirective(prev) && isDirective(next)) ||
              isOverload({ prev, next })
            ) {
              continue;
            }

            context.report({
              node: next,
              messageId: 'blankLine',
              fix: (fixer) => {
                return fixer.insertTextAfterRange(
                  [prevEnd, prevEnd + between.indexOf('\n') + 1],
                  '\n',
                );
              },
            });
          }
        },
      };
    },
  });

  static build(opts: { severity?: TRuleSeverity } = {}): TLintRuleEntry {
    return [opts.severity ?? 'error'];
  }
}
