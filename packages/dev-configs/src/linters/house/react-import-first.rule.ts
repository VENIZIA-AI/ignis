import type { Rule } from 'eslint';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintSeverity } from '../lint-types';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

const TEST_PATH = /__tests__|\.test\.|\.spec\./;

/** The `[start, end]` of a node, or `undefined`. */
const rangeOf = (node: unknown): [number, number] | undefined => {
  const range = AstNode.readField({ node, key: 'range' });

  return Array.isArray(range) && typeof range[0] === 'number' && typeof range[1] === 'number'
    ? [range[0], range[1]]
    : undefined;
};

/** `import React from 'react'` and `import * as React from 'react'`; a type-only import is not one. */
const isReactImport = (node: unknown): boolean => {
  const source = AstNode.readField({
    node: AstNode.readField({ node, key: 'source' }),
    key: 'value',
  });
  const specifiers = AstNode.readField({ node, key: 'specifiers' });

  if (
    AstNode.getType({ node }) !== AstNodeTypes.IMPORT_DECLARATION ||
    source !== 'react' ||
    AstNode.readField({ node, key: 'importKind' }) === 'type' ||
    !Array.isArray(specifiers)
  ) {
    return false;
  }

  return specifiers.some((specifier) => {
    return (
      AstNode.getType({ node: specifier }) !== AstNodeTypes.IMPORT_SPECIFIER &&
      AstNode.readField({
        node: AstNode.readField({ node: specifier, key: 'local' }),
        key: 'name',
      }) === 'React'
    );
  });
};

/** An import from `'react'`, whatever it imports. */
const isReactSource = (node: unknown): boolean => {
  return (
    AstNode.getType({ node }) === AstNodeTypes.IMPORT_DECLARATION &&
    AstNode.readField({ node: AstNode.readField({ node, key: 'source' }), key: 'value' }) ===
      'react'
  );
};

const isSideEffectImport = (node: unknown): boolean => {
  const specifiers = AstNode.readField({ node, key: 'specifiers' });

  return (
    AstNode.getType({ node }) === AstNodeTypes.IMPORT_DECLARATION &&
    Array.isArray(specifiers) &&
    specifiers.length === 0
  );
};

/**
 * `@venizia/react-import-first`. In a file that imports React, `import React from 'react'` (or `import * as React`)
 * is the first statement after the directives, and one blank line follows it. In a test file, side-effect imports
 * (a DOM setup, `reflect-metadata`) may come before it. Other imports from `react` may sit beside it, as the formatter
 * keeps them together, and the blank line follows the last of them. The fix moves the import to the top; it does nothing
 * when a side-effect import in a non-test file comes first (moving React past it would change the load order), when a
 * comment stands above the first statement or the React import, or when the React line is shared with a comment or a
 * statement.
 */
export class ReactImportFirstRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/react-import-first`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'layout',
      fixable: 'code',
      schema: [],
      messages: {
        notFirst:
          "The first statement of a file that imports React is `import React from 'react'`.",
        noBlankLine: 'One blank line follows the React import.',
      },
    },
    create: (context) => {
      const { sourceCode } = context;
      const isTest = TEST_PATH.test(context.filename);

      /** The text after the node on its last line is empty: nothing shares the line. */
      const isAloneAtEnd = (node: unknown) => {
        const end = AstNode.readField({ node, key: 'loc' });
        const line = AstNode.readField({
          node: AstNode.readField({ node: end, key: 'end' }),
          key: 'line',
        });
        const column = AstNode.readField({
          node: AstNode.readField({ node: end, key: 'end' }),
          key: 'column',
        });

        return (
          typeof line === 'number' &&
          typeof column === 'number' &&
          (sourceCode.lines[line - 1]?.slice(column).trim() ?? '') === ''
        );
      };

      const startLineOf = (node: unknown) => {
        const loc = AstNode.readField({ node, key: 'loc' });
        const line = AstNode.readField({
          node: AstNode.readField({ node: loc, key: 'start' }),
          key: 'line',
        });

        return typeof line === 'number' ? line : undefined;
      };

      const endLineOf = (node: unknown) => {
        const loc = AstNode.readField({ node, key: 'loc' });
        const line = AstNode.readField({
          node: AstNode.readField({ node: loc, key: 'end' }),
          key: 'line',
        });

        return typeof line === 'number' ? line : undefined;
      };

      return {
        [AstNodeTypes.PROGRAM]: (
          program: Parameters<NonNullable<Rule.RuleListener['Program']>>[0],
        ) => {
          const body = program.body;
          const react = body.find(isReactImport);
          const reactRange = rangeOf(react);

          if (!react || !reactRange) {
            return;
          }

          const head = body.filter((node) => {
            return (
              AstNode.readField({ node, key: 'directive' }) === undefined &&
              !(isTest && isSideEffectImport(node))
            );
          });
          const first = head[0];
          // The formatter keeps the imports from 'react' together, in the order written, so one of them above React is fine.
          const firstOther = head.find((node) => {
            return !isReactSource(node);
          });
          const isFirst =
            firstOther === undefined || head.indexOf(react) < head.indexOf(firstOther);

          if (!isFirst) {
            const firstStart = rangeOf(first)?.[0];
            const previous = body[body.indexOf(react) - 1];
            const isMovable =
              firstStart !== undefined &&
              sourceCode.getCommentsBefore(react).length === 0 &&
              sourceCode.getCommentsBefore(first).length === 0 &&
              isAloneAtEnd(react) &&
              (previous === undefined || endLineOf(previous) !== startLineOf(react)) &&
              (isTest ||
                !head.slice(0, head.indexOf(react)).some((node) => {
                  return isSideEffectImport(node);
                }));

            context.report({
              node: react,
              messageId: 'notFirst',
              fix: isMovable
                ? (fixer) => {
                    const text = sourceCode.text;
                    let end = reactRange[1];

                    while (text[end] === ' ' || text[end] === '\t') {
                      end += 1;
                    }

                    if (text[end] === '\r') {
                      end += 1;
                    }

                    if (text[end] === '\n') {
                      end += 1;
                    }

                    const blank = /^[ \t]*\r?\n/.exec(text.slice(end));
                    const blankAbove = /\n[ \t]*\r?\n$/.test(text.slice(0, reactRange[0]));

                    end += blank && blankAbove ? blank[0].length : 0;

                    return [
                      fixer.insertTextBeforeRange(
                        [firstStart, firstStart],
                        `${text.slice(reactRange[0], reactRange[1])}${isReactSource(first) ? '\n' : '\n\n'}`,
                      ),
                      fixer.removeRange([reactRange[0], end]),
                    ];
                  }
                : null,
            });

            return;
          }

          // The blank line follows the last of the imports from 'react' that sit together from React on.
          let last = react;

          for (let index = body.indexOf(react) + 1; isReactSource(body[index]); index += 1) {
            last = body[index];
          }

          const lastEndLine = endLineOf(last);
          const next = lastEndLine === undefined ? undefined : sourceCode.lines[lastEndLine];

          if (next !== undefined && next.trim() !== '') {
            context.report({
              node: react,
              messageId: 'noBlankLine',
              fix: isAloneAtEnd(last)
                ? (fixer) => {
                    return fixer.insertTextAfter(last, '\n');
                  }
                : null,
            });
          }
        },
      };
    },
  });

  static build(opts: { severity?: TLintSeverity } = {}): TLintSeverity {
    return opts.severity ?? 'error';
  }
}
