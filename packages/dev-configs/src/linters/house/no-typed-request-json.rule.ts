import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { LintRule } from '../lint-rule';
import type { ILintRule } from '../lint-types';

/**
 * `@venizia/no-typed-request-json`. `req.json<T>()` types a body nobody checked: the type argument asserts a shape
 * the client never promised. Declare the body schema on the route and read `context.req.valid('json')`, or
 * validate what `req.json()` answers with zod. `req.json()` without a type argument is not reported.
 */
export class NoTypedRequestJSONRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/no-typed-request-json`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'problem',
      schema: [],
      messages: {
        typedJSON:
          "`req.json<T>()` asserts the shape of a body nobody checked: use `context.req.valid('json')` with the body schema on the route, or validate the answer of `req.json()` with zod.",
      },
    },
    create: (context) => {
      /** `req` or `<anything>.req`: the request of a Hono context. */
      const isRequest = (node: unknown): boolean => {
        return (
          (AstNode.getType({ node }) === AstNodeTypes.IDENTIFIER &&
            AstNode.readField({ node, key: 'name' }) === 'req') ||
          (AstNode.getType({ node }) === AstNodeTypes.MEMBER_EXPRESSION &&
            AstNode.readField({
              node: AstNode.readField({ node, key: 'property' }),
              key: 'name',
            }) === 'req')
        );
      };

      return {
        [AstNodeTypes.CALL_EXPRESSION]: (node: Rule.Node) => {
          const typeArguments =
            AstNode.readField({ node, key: 'typeArguments' }) ??
            AstNode.readField({ node, key: 'typeParameters' });
          const callee = AstNode.readField({ node, key: 'callee' });

          if (
            !typeArguments ||
            AstNode.getType({ node: callee }) !== AstNodeTypes.MEMBER_EXPRESSION ||
            AstNode.readField({ node: callee, key: 'computed' }) === true ||
            AstNode.readField({
              node: AstNode.readField({ node: callee, key: 'property' }),
              key: 'name',
            }) !== 'json' ||
            !isRequest(AstNode.readField({ node: callee, key: 'object' }))
          ) {
            return;
          }

          context.report({ node, messageId: 'typedJSON' });
        },
      };
    },
  });

  static build(opts: { severity?: TRuleSeverity } = {}): TRuleSeverity {
    return opts.severity ?? 'error';
  }
}
