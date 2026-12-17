import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AsyncFunctionSupport } from './async-function-support';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

const FIXABLE_OPERANDS = new Set<string>([
  AstNodeTypes.CALL_EXPRESSION,
  AstNodeTypes.IDENTIFIER,
  AstNodeTypes.MEMBER_EXPRESSION,
]);

/**
 * `@venizia/prefer-promise-tail`. A function whose only `await` is its last step returns the promise:
 * `const result = await load(); return format(result);` is `return load().then((result) => format(result))`.
 * Not reported: two or more awaits, an await inside `try` or a loop, and any shape other than the await being the
 * statement right before the final `return`. The fixer runs only when the await is the first statement (a step
 * before it may throw, and dropping `async` would turn that rejection into a throw), the operand is a call, a
 * name or a member, no comment sits inside and the body does not read `arguments`. It drops `async` with the fix.
 */
export class PreferPromiseTailRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/prefer-promise-tail`;

  static readonly RULE: Rule.RuleModule = {
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [],
      messages: {
        tail: 'The only await is the last step: return the promise with `return x.then(...)`, no `async` needed.',
      },
    },
    create: (context) => {
      const { sourceCode } = context;

      const check = (node: Rule.Node) => {
        const body = AstNode.readField({ node, key: 'body' });
        const own = AsyncFunctionSupport.isAsyncFunction({ node })
          ? AsyncFunctionSupport.ownAsync({ fn: node, sourceCode })
          : undefined;

        if (
          !own ||
          !AwaitSupport.isNode(body) ||
          AstNode.getType({ node: body }) !== AstNodeTypes.BLOCK_STATEMENT ||
          own.awaits.length !== 1 ||
          own.hasTry ||
          own.isAwaitInLoop
        ) {
          return;
        }

        const statements = AstNode.readField({ node: body, key: 'body' });
        const last: unknown = Array.isArray(statements) ? statements.at(-1) : undefined;
        const declaration: unknown = Array.isArray(statements) ? statements.at(-2) : undefined;
        const declarator = PreferPromiseTailRule.awaitedDeclarator({ declaration });
        const returned = AstNode.readField({ node: last, key: 'argument' });

        if (
          !declarator ||
          !AwaitSupport.isNode(declaration) ||
          !AwaitSupport.isNode(last) ||
          AstNode.getType({ node: last }) !== AstNodeTypes.RETURN_STATEMENT ||
          !AwaitSupport.isNode(returned)
        ) {
          return;
        }

        const isFirst = Array.isArray(statements) && statements.length === 2;
        const operand = AstNode.readField({
          node: AstNode.readField({ node: declarator, key: 'init' }),
          key: 'argument',
        });
        const isFixable =
          isFirst &&
          AwaitSupport.isNode(operand) &&
          FIXABLE_OPERANDS.has(AstNode.getType({ node: operand }) ?? '') &&
          sourceCode.getCommentsInside(body).length === 0 &&
          !/\barguments\b/.test(sourceCode.getText(returned));

        context.report({
          node: declaration,
          messageId: 'tail',
          fix: isFixable
            ? (fixer) => {
                return PreferPromiseTailRule.rewrite({
                  fixer,
                  sourceCode,
                  node,
                  declaration,
                  last,
                  declarator,
                  operand,
                  returned,
                });
              }
            : null,
        });
      };

      return {
        [AstNodeTypes.FUNCTION_DECLARATION]: check,
        [AstNodeTypes.FUNCTION_EXPRESSION]: check,
        [AstNodeTypes.ARROW_FUNCTION_EXPRESSION]: check,
      };
    },
  };

  /** The one declarator of `const x = await ...`, or `undefined` for any other statement. */
  private static awaitedDeclarator(opts: { declaration: unknown }): unknown {
    const { declaration } = opts;
    const declarators = AstNode.readField({ node: declaration, key: 'declarations' });

    if (
      AstNode.getType({ node: declaration }) !== AstNodeTypes.VARIABLE_DECLARATION ||
      !Array.isArray(declarators) ||
      declarators.length !== 1
    ) {
      return undefined;
    }

    const init = AstNode.readField({ node: declarators[0], key: 'init' });

    return AstNode.getType({ node: init }) === AstNodeTypes.AWAIT_EXPRESSION
      ? declarators[0]
      : undefined;
  }

  private static rewrite(opts: {
    fixer: Rule.RuleFixer;
    sourceCode: Rule.RuleContext['sourceCode'];
    node: Rule.Node;
    declaration: Rule.Node;
    last: Rule.Node;
    declarator: unknown;
    operand: Rule.Node;
    returned: Rule.Node;
  }): Rule.Fix[] | null {
    const { fixer, sourceCode, node, declaration, last, declarator, operand, returned } = opts;
    const [declarationStart] = AwaitSupport.rangeOf({ node: declaration }) ?? [];
    const [, lastEnd] = AwaitSupport.rangeOf({ node: last }) ?? [];
    const asyncToken = AsyncFunctionSupport.asyncToken({ node, sourceCode });
    const after = asyncToken ? sourceCode.getTokenAfter(asyncToken) : undefined;
    const name = AstNode.readField({ node: declarator, key: 'id' });
    const nameText = AwaitSupport.isNode(name) ? sourceCode.getText(name) : '';

    if (
      !asyncToken ||
      !after ||
      !nameText ||
      declarationStart === undefined ||
      lastEnd === undefined
    ) {
      return null;
    }

    const operandText = sourceCode.getText(operand);
    const returnedText = sourceCode.getText(returned);
    const indent = AwaitSupport.indentOf({ node: declaration, sourceCode });
    const text =
      AstNode.getType({ node: name }) === AstNodeTypes.IDENTIFIER && returnedText === nameText
        ? `return ${operandText};`
        : `return ${operandText}.then((${nameText}) => {\n${indent}  return ${returnedText};\n${indent}});`;

    return [
      fixer.removeRange([asyncToken.range[0], after.range[0]]),
      fixer.replaceTextRange([declarationStart, lastEnd], text),
    ];
  }

  static build(opts: { severity?: TRuleSeverity } = {}): TRuleSeverity {
    return opts.severity ?? 'error';
  }
}
