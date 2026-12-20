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
 * is the first statement after the directives, and one blank line follows it. In a test file, the side-effect imports
 * that open the file (a DOM setup, `reflect-metadata`) may come before it. The blank line follows the last of the imports from `react` that sit
 * together from React on, as the formatter keeps them together. The fix moves the import to the top; it does nothing
 * when any other side-effect import comes before React (moving React past it would change the load order), when a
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

      /** The line a node starts or ends on, 1-based. */
      const lineOf = (opts: { node: unknown; isEnd: boolean }) => {
        const loc = AstNode.readField({ node: opts.node, key: 'loc' });
        const line = AstNode.readField({
          node: AstNode.readField({ node: loc, key: opts.isEnd ? 'end' : 'start' }),
          key: 'line',
        });

        return typeof line === 'number' ? line : undefined;
      };

      /** Nothing but whitespace follows the node on its last line. */
      const isAloneAtEnd = (node: unknown) => {
        const line = lineOf({ node, isEnd: true });
        const column = AstNode.readField({
          node: AstNode.readField({ node: AstNode.readField({ node, key: 'loc' }), key: 'end' }),
          key: 'column',
        });

        return (
          line !== undefined &&
          typeof column === 'number' &&
          (sourceCode.lines[line - 1]?.slice(column).trim() ?? '') === ''
        );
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

          const statements = body.filter((node) => {
            return AstNode.readField({ node, key: 'directive' }) === undefined;
          });
          let leading = 0;

          while (isTest && isSideEffectImport(statements[leading])) {
            leading += 1;
          }

          const head = statements.slice(leading);
          const first = head[0];

          if (react !== first) {
            const firstStart = rangeOf(first)?.[0];
            const previous = body[body.indexOf(react) - 1];
            const isMovable =
              firstStart !== undefined &&
              sourceCode.getCommentsBefore(react).length === 0 &&
              sourceCode.getCommentsBefore(first).length === 0 &&
              isAloneAtEnd(react) &&
              (previous === undefined ||
                lineOf({ node: previous, isEnd: true }) !==
                  lineOf({ node: react, isEnd: false })) &&
              !head.slice(0, head.indexOf(react)).some((node) => {
                return isSideEffectImport(node);
              });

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

          const lastEndLine = lineOf({ node: last, isEnd: true });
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
