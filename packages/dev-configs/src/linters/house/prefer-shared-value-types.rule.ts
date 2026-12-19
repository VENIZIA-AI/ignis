import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintRuleEntry } from '../lint-types';

/**
 * `@venizia/prefer-shared-value-types`. A hand-written union that the framework already names uses the name
 * (`@venizia/ignis-helpers/common`): `X | Promise<X>` is `TValueOrPromise<X>` (`void | Promise<void>` too), and
 * `X | (() => X)` is `TValueOrResolver<X>`. A union with other members next to the pair (`X | Promise<X> | null`) is
 * reported too. The declaration of a `TValueOr...` alias is not. `X | null | undefined` is `@venizia/prefer-tnullable`.
 */
export class PreferSharedValueTypesRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/prefer-shared-value-types`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'suggestion',
      schema: [],
      messages: {
        valueOrPromise:
          "Use `TValueOrPromise<{{type}}>` for `{{type}} | Promise<{{type}}>`: `import type { TValueOrPromise } from '@venizia/ignis-helpers/common';`",
        valueOrResolver:
          "Use `TValueOrResolver<{{type}}>` for `{{type}} | (() => {{type}})`: `import type { TValueOrResolver } from '@venizia/ignis-helpers/common';`",
      },
    },
    create: (context) => {
      const textOf = (node: unknown): string => {
        const range = AstNode.readField({ node, key: 'range' });

        return Array.isArray(range) ? context.sourceCode.text.slice(range[0], range[1]) : '';
      };

      const promised = (member: unknown): string | undefined => {
        if (AstNode.getType({ node: member }) !== AstNodeTypes.TYPE_REFERENCE) {
          return undefined;
        }

        const name = AstNode.readField({
          node: AstNode.readField({ node: member, key: 'typeName' }),
          key: 'name',
        });
        const args = AstNode.readField({
          node: AstNode.readField({ node: member, key: 'typeArguments' }),
          key: 'params',
        });

        return name === 'Promise' && Array.isArray(args) && args.length === 1
          ? textOf(args[0])
          : undefined;
      };

      /** The return type of a `() => X` member with no parameters. */
      const resolved = (member: unknown): string | undefined => {
        if (AstNode.getType({ node: member }) !== AstNodeTypes.FUNCTION_TYPE) {
          return undefined;
        }

        const params = AstNode.readField({ node: member, key: 'params' });
        const returned = AstNode.readField({
          node: AstNode.readField({ node: member, key: 'returnType' }),
          key: 'typeAnnotation',
        });

        return Array.isArray(params) && params.length === 0 ? textOf(returned) : undefined;
      };

      const isValueOrDeclaration = (node: unknown): boolean => {
        const parent = AstNode.readField({ node, key: 'parent' });
        const name = AstNode.readField({
          node: AstNode.readField({ node: parent, key: 'id' }),
          key: 'name',
        });

        return (
          AstNode.getType({ node: parent }) === AstNodeTypes.TYPE_ALIAS_DECLARATION &&
          typeof name === 'string' &&
          name.startsWith('TValueOr')
        );
      };

      return {
        [AstNodeTypes.UNION_TYPE]: (node: Rule.Node) => {
          const members: unknown = AstNode.readField({ node, key: 'types' });

          if (!Array.isArray(members) || isValueOrDeclaration(node)) {
            return;
          }

          const texts = members.map((member) => {
            return textOf(member);
          });

          for (const member of members) {
            const promise = promised(member);
            const resolver = resolved(member);

            if (promise !== undefined && texts.includes(promise)) {
              context.report({ node, messageId: 'valueOrPromise', data: { type: promise } });

              return;
            }

            if (resolver !== undefined && texts.includes(resolver)) {
              context.report({ node, messageId: 'valueOrResolver', data: { type: resolver } });

              return;
            }
          }
        },
      };
    },
  });

  static build(opts: { severity?: TRuleSeverity } = {}): TLintRuleEntry {
    return [opts.severity ?? 'error'];
  }
}
