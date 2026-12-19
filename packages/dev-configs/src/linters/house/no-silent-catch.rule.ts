import type { Rule, SourceCode } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AwaitSupport } from './await-support';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { PromiseChainSupport } from './promise-chain-support';
import { LintRule } from '../lint-rule';
import type { ILintRule } from '../lint-types';

/** Whether a parameter of `owner` (a function or a catch clause) is read or written anywhere. */
const isParameterUsed = (opts: { owner: Rule.Node; sourceCode: SourceCode }): boolean => {
  return opts.sourceCode.getDeclaredVariables(opts.owner).some((variable) => {
    return (
      variable.defs.some((definition) => {
        return ['Parameter', AstNodeTypes.CATCH_CLAUSE].includes(definition.type);
      }) && variable.references.length > 0
    );
  });
};

/** A parameter that is not a plain name (`({ message }) =>`, `catch ({ message })`) reads the error by itself. */
const isPlainParameter = (opts: { parameter: unknown }): boolean => {
  return (
    opts.parameter === null ||
    opts.parameter === undefined ||
    AstNode.getType({ node: opts.parameter }) === AstNodeTypes.IDENTIFIER
  );
};

/**
 * `@venizia/no-silent-catch`. A handled error leaves a trace (V-C-06). Reported: a `.catch(h)` (also `?.catch`,
 * `['catch']`) whose handler is an arrow or function expression that ignores its parameter and whose body is empty
 * or only gives back a constant (`() => null`, `() => undefined`, `() => ({})`, `() => []`, `() => {}`,
 * `function () {}`), and a `catch` block that is empty, holds only a comment, or only assigns or returns a constant
 * without reading the error. Handled, and not reported: anything that reads the error (logs, wraps or rethrows
 * it), makes any call (a log, a cleanup, a fallback), throws, or reads another variable.
 *
 * It is not ESLint's `no-empty`: `no-empty` reports an empty block only, lets a block that holds a comment pass,
 * and never sees `.catch(() => null)`. Both report `catch {}`, each with its own message. There is no fix: what to
 * log is a decision. A deliberate silent catch carries an `eslint-disable-next-line` with its reason.
 */
export class NoSilentCatchRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/no-silent-catch`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'suggestion',
      schema: [],
      messages: {
        silentHandler:
          "This `.catch` handler swallows the error with no trace: rethrow it, wrap it or log it (V-C-06), as in `LoggerFactory.getLogger(['scope']).error('Failed | Error: %o', error)`: `import { LoggerFactory } from '@venizia/ignis-helpers/core';`",
        silentBlock:
          "This `catch` block swallows the error with no trace: rethrow it, wrap it or log it (V-C-06), as in `LoggerFactory.getLogger(['scope']).error('Failed | Error: %o', error)`: `import { LoggerFactory } from '@venizia/ignis-helpers/core';`",
      },
    },
    create: (context) => {
      const { sourceCode } = context;

      return {
        [AstNodeTypes.CALL_EXPRESSION]: (node: Rule.Node) => {
          if (PromiseChainSupport.chainMethodOf({ node }) !== 'catch') {
            return;
          }

          const args = AstNode.readField({ node, key: 'arguments' });
          const handler: unknown = Array.isArray(args) ? args[0] : undefined;
          const handlerType = AstNode.getType({ node: handler });

          if (
            !AwaitSupport.isNode(handler) ||
            (handlerType !== AstNodeTypes.ARROW_FUNCTION_EXPRESSION &&
              handlerType !== AstNodeTypes.FUNCTION_EXPRESSION)
          ) {
            return;
          }

          const params = AstNode.readField({ node: handler, key: 'params' });

          if (
            !Array.isArray(params) ||
            !params.every((parameter) => {
              return isPlainParameter({ parameter });
            }) ||
            isParameterUsed({ owner: handler, sourceCode })
          ) {
            return;
          }

          const body = AstNode.readField({ node: handler, key: 'body' });
          const isSilent =
            AstNode.getType({ node: body }) === AstNodeTypes.BLOCK_STATEMENT
              ? PromiseChainSupport.isSilentBlock({
                  statements: AstNode.readField({ node: body, key: 'body' }),
                })
              : PromiseChainSupport.isConstant({ node: body });

          if (isSilent) {
            context.report({ node: handler, messageId: 'silentHandler' });
          }
        },
        [AstNodeTypes.CATCH_CLAUSE]: (node: Rule.Node) => {
          if (
            !isPlainParameter({ parameter: AstNode.readField({ node, key: 'param' }) }) ||
            isParameterUsed({ owner: node, sourceCode })
          ) {
            return;
          }

          const body = AstNode.readField({ node, key: 'body' });

          if (
            PromiseChainSupport.isSilentBlock({
              statements: AstNode.readField({ node: body, key: 'body' }),
            })
          ) {
            context.report({ node, messageId: 'silentBlock' });
          }
        },
      };
    },
  });

  static build(opts: { severity?: TRuleSeverity } = {}): TRuleSeverity {
    return opts.severity ?? 'error';
  }
}
