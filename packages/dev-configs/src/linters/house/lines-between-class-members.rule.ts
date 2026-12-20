// The blank-line logic follows `padding-line-between-statements` and `lines-between-class-members` of
// @stylistic/eslint-plugin, with the options of the house preset fixed in. Their notice is in LICENSE.md:
// Copyright OpenJS Foundation and other contributors, <www.openjsf.org>
// Copyright (c) 2023-PRESENT ESLint Stylistic contributors (MIT).
import type { Rule } from 'eslint';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintRuleEntry, TLintSeverity } from '../lint-types';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

const ABSTRACT_METHOD_DEFINITION = 'TSAbstractMethodDefinition';

const EMPTY_BODY_FUNCTION = 'TSEmptyBodyFunctionExpression';

/** What a token, a comment and a node share: a place in the source, which the token lookups take as a start. */
type TAnchor = Parameters<Rule.RuleContext['sourceCode']['getTokenAfter']>[0];

const startLine = (span: TAnchor): number => {
  return span.loc?.start.line ?? 0;
};

const endLine = (span: TAnchor): number => {
  return span.loc?.end.line ?? 0;
};

const readMembers = (node: unknown): Rule.Node[] => {
  const value = AstNode.readField({ node, key: 'body' });

  return Array.isArray(value) ? value.filter(AstNode.isNode) : [];
};

/**
 * `@venizia/lines-between-class-members`: a blank line between class members, except after a one-line member, so a
 * run of one-line properties stays together. Overload signatures stay together too. The options are fixed: the house
 * preset is the only one. The fix adds the blank line.
 */
export class LinesBetweenClassMembersRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/lines-between-class-members`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'layout',
      fixable: 'whitespace',
      schema: [],
      messages: { blankLine: 'Expected blank line between class members.' },
    },
    create: (context) => {
      const { sourceCode } = context;

      const isOverload = (member: Rule.Node) => {
        const type = AstNode.getType({ node: member });

        return (
          (type === AstNodeTypes.METHOD_DEFINITION || type === ABSTRACT_METHOD_DEFINITION) &&
          AstNode.getType({ node: AstNode.readField({ node: member, key: 'value' }) }) ===
            EMPTY_BODY_FUNCTION
        );
      };

      /** The last token or comment of the run that starts at `start` and has at most `max` lines between its steps, before `stop`. */
      const walkAfter = (opts: { start: TAnchor; stop: TAnchor; max: number }): TAnchor => {
        const { start, stop, max } = opts;
        const next = sourceCode.getTokenAfter(start, { includeComments: true });

        return next !== null && next !== stop && startLine(next) - endLine(start) <= max
          ? walkAfter({ start: next, stop, max })
          : start;
      };

      /** The first token or comment of the run that ends at `end`, going backwards the same way. */
      const walkBefore = (opts: { end: TAnchor; stop: TAnchor; max: number }): TAnchor => {
        const { end, stop, max } = opts;
        const previous = sourceCode.getTokenBefore(end, { includeComments: true });

        return previous !== null && previous !== stop && startLine(end) - endLine(previous) <= max
          ? walkBefore({ end: previous, stop, max })
          : end;
      };

      return {
        [AstNodeTypes.CLASS_BODY]: (node: unknown) => {
          const members = readMembers(node).filter((member) => {
            return !isOverload(member);
          });

          for (let index = 0; index < members.length - 1; index++) {
            const member = members[index];
            const semicolon = sourceCode.getLastToken(member);
            const nextFirst = sourceCode.getFirstToken(members[index + 1]);
            const memberFirst = sourceCode.getFirstToken(member);

            if (!semicolon || !nextFirst || !memberFirst) {
              continue;
            }

            const beforeSemicolon = sourceCode.getTokenBefore(semicolon);
            const isDangling =
              semicolon.value === ';' &&
              beforeSemicolon !== null &&
              endLine(beforeSemicolon) !== startLine(semicolon) &&
              endLine(semicolon) === startLine(nextFirst);
            const last = isDangling ? beforeSemicolon : semicolon;
            const upcoming = isDangling ? semicolon : nextFirst;

            if (endLine(last) === startLine(memberFirst)) {
              continue;
            }

            const runEnd = walkAfter({ start: last, stop: upcoming, max: 1 });
            const runStart = walkBefore({ end: upcoming, stop: last, max: 1 });

            if (startLine(runStart) - endLine(runEnd) > 1) {
              continue;
            }

            context.report({
              node: members[index + 1],
              messageId: 'blankLine',
              fix: (fixer) => {
                const between = sourceCode.getTokensBetween(runEnd, runStart, {
                  includeComments: true,
                });
                const tail = walkAfter({ start: last, stop: upcoming, max: 0 });

                return between.length > 0 || !tail.range
                  ? null
                  : fixer.insertTextAfterRange(tail.range, '\n');
              },
            });
          }
        },
      };
    },
  });

  static build(opts: { severity?: TLintSeverity } = {}): TLintRuleEntry {
    const { severity = 'error' } = opts;

    return [severity];
  }
}
