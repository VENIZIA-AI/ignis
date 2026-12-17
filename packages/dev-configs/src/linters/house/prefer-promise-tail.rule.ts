import type { Linter, Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AsyncFunctionSupport } from './async-function-support';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';

/**
 * `@venizia/prefer-promise-tail`. A function whose only `await` is its last step returns the promise:
 * `const user = await load(); return format(user);` is
 * `return load().then((user) => { return format(user); })`. Not reported: two or more awaits, an await inside
 * `try` or a loop, a `throw` statement in the function's own body (`async` turns it into a rejection), a `using` declaration anywhere in the body (the rewrite would dispose it before the promise settles), and any shape other than the await
 * being the statement right before the final `return`.
 *
 * It reports, and fixes nothing by default: `houseConfigs`, `devz lint --fix` and fix-on-save never touch a file.
 * The rewrite has a gap a lint rule cannot close. If the awaited call throws synchronously (a bad argument it
 * validates before it returns a promise), the original function rejects and the rewrite throws, past any `.catch`
 * of the caller; and a value that is not a promise (typed `any`) has no `.then`. A call that can throw is wrapped first in `new Promise((resolve) => { resolve(work()); })`, which runs on every engine (`Promise.try` only where the runtime has it; see `no-useless-async`). `devz codemod async-style --tail`
 * turns the fix on (option `isFixing`) and lists every site it rewrites, so the diff gets read. It rewrites only
 * when the await is the first statement, its operand is a call, no comment sits inside and the body does not read
 * `arguments`, and it drops `async`. A `return result` collapses to `return load()` only where the return type is
 * written down: otherwise the inferred type would change.
 */
export class PreferPromiseTailRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/prefer-promise-tail`;

  static readonly RULE: Rule.RuleModule = {
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { isFixing: { type: 'boolean' } },
          additionalProperties: false,
        },
      ],
      messages: {
        tail: 'The only await is the last step: return the promise with `return x.then(...)`, no `async` needed.',
      },
    },
    create: (context) => {
      const { sourceCode } = context;
      const isFixing = AstNode.readField({ node: context.options[0], key: 'isFixing' }) === true;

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
          own.hasThrow ||
          own.isAwaitInLoop
        ) {
          return;
        }

        const statements = AstNode.readField({ node: body, key: 'body' });
        const hasUsing =
          Array.isArray(statements) &&
          statements.some((statement: unknown) => {
            return String(AstNode.readField({ node: statement, key: 'kind' })).includes('using');
          });

        if (hasUsing) {
          return;
        }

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
          isFixing &&
          isFirst &&
          AwaitSupport.isNode(operand) &&
          AstNode.getType({ node: operand }) === AstNodeTypes.CALL_EXPRESSION &&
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

  /** The one declarator of `const x = await ...` (also `let` and `var`, never `using`), or `undefined`. */
  private static awaitedDeclarator(opts: { declaration: unknown }): unknown {
    const { declaration } = opts;
    const declarators = AstNode.readField({ node: declaration, key: 'declarations' });

    if (
      AstNode.getType({ node: declaration }) !== AstNodeTypes.VARIABLE_DECLARATION ||
      String(AstNode.readField({ node: declaration, key: 'kind' })).includes('using') ||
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
    const isIdentity =
      AstNode.getType({ node: name }) === AstNodeTypes.IDENTIFIER && returnedText === nameText;

    if (isIdentity && !AstNode.readField({ node, key: 'returnType' })) {
      return null;
    }

    const text = isIdentity
      ? `return ${operandText};`
      : `return ${operandText}.then((${nameText}) => {\n${indent}  return ${returnedText};\n${indent}});`;

    return [
      fixer.removeRange([asyncToken.range[0], after.range[0]]),
      fixer.replaceTextRange([declarationStart, lastEnd], text),
    ];
  }

  /** At error, report only; `isFixing` turns the fix on (the codemod does). */
  static build(opts: { severity?: TRuleSeverity; isFixing?: boolean } = {}): Linter.RuleEntry {
    const { severity = 'error', isFixing } = opts;

    return isFixing === undefined ? [severity] : [severity, { isFixing }];
  }
}
