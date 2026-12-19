import type { Rule } from 'eslint';
import type { TRuleSeverity } from '../rules/common';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintRuleEntry } from '../lint-types';

/** A bare unit word (`ms`; `seconds`, `minutes` and `days` are also the parts of a calendar duration, so only the suffixed forms are caught), a camelCase suffix (`timeoutMs`) or a SCREAMING_CASE one (`GRACE_MS`). */
const UNIT_NAMES = [
  /^(ms|millis|secs)$/i,
  /[a-z0-9](Ms|Millis|Milliseconds|Seconds|Secs|Minutes|Hours|Days|Bytes)$/,
  /(^|_)(MS|MILLIS|MILLISECONDS|SECONDS|SECS|MINUTES|HOURS|DAYS|BYTES)$/,
];

const UNIT_LESS =
  /(timeout|delay|interval|ttl|maxage|expiresin|duration|lifetime|cooldown|backoff|debounce|throttle|grace|latency|elapsed|window)$/i;

/** A point in time or a count of things, not a quantity with a unit: `atEpochSec`, `expireAt`, `offsetMinutes`. A project adds its own with `allowed`. */
const DEFAULT_ALLOWED = /^(offset|atEpoch|expireAt)|EpochSec$/;

const NUMBER_TYPES: ReadonlySet<string> = new Set([
  AstNodeTypes.NUMBER_KEYWORD,
  AstNodeTypes.UNDEFINED_KEYWORD,
  AstNodeTypes.NULL_KEYWORD,
]);

/**
 * `@venizia/no-unit-suffixed-quantity` (V-C09-005). A duration or a size in an exported option or public member is
 * `{ value, unit }` (`IDuration`, `ISize`) and its name has no unit: `timeout`, not `timeoutMs`, and not a bare number
 * named `timeout` either. It reports a `number` (or `number[]`) property of an exported interface, type alias or class
 * (a `protected` one too) whose name ends in `Ms`, `Seconds`, `Minutes`, `Hours`, `Days`, `Bytes` and the like, or is a
 * time word (`timeout`, `delay`, `interval`, `ttl`, `maxAge`, `expiresIn`, `duration`...). Not reported: a `private` member, a
 * declaration that is not exported, a type inside a function body, and a name that is a point in time or a count (the
 * default `allowed` pattern: `offset*`, `atEpoch*`, `expireAt`, `*EpochSec`). `allowed` replaces that pattern. A member with no
 * annotation is read from a numeric literal value (`protected readonly delayMs = 1`).
 */
export class NoUnitSuffixedQuantityRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/no-unit-suffixed-quantity`;

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'suggestion',
      schema: [{ type: 'object', properties: { allowed: { type: 'string' } } }],
      messages: {
        quantity:
          '`{{name}}` is a quantity with a unit: type it `IDuration` (or `ISize` for bytes) from `@venizia/ignis-helpers/common`, as `{ value, unit }`, and drop the unit from the name.',
      },
    },
    create: (context) => {
      const options: unknown = context.options[0];
      const configured = AstNode.readField({ node: options, key: 'allowed' });
      const allowed = typeof configured === 'string' ? new RegExp(configured) : DEFAULT_ALLOWED;

      const nameOf = (node: unknown): string | undefined => {
        const key = AstNode.readField({ node, key: 'key' });
        const name = AstNode.readField({ node: key, key: 'name' });

        return typeof name === 'string' ? name : undefined;
      };

      const isNumberType = (annotation: unknown): boolean => {
        const type = AstNode.getType({ node: annotation });

        if (type === AstNodeTypes.NUMBER_KEYWORD) {
          return true;
        }

        if (type === AstNodeTypes.ARRAY_TYPE) {
          return isNumberType(AstNode.readField({ node: annotation, key: 'elementType' }));
        }

        if (type === AstNodeTypes.TYPE_OPERATOR) {
          return isNumberType(AstNode.readField({ node: annotation, key: 'typeAnnotation' }));
        }

        const members = AstNode.readField({ node: annotation, key: 'types' });

        if (type !== AstNodeTypes.UNION_TYPE || !Array.isArray(members)) {
          return false;
        }

        return (
          members.some((member) => {
            return isNumberType(member);
          }) &&
          members.every((member) => {
            return (
              NUMBER_TYPES.has(String(AstNode.getType({ node: member }))) || isNumberType(member)
            );
          })
        );
      };

      /** Reachable from outside: an exported top-level declaration, and no `private` member or function body on the way up. */
      const isPublic = (node: unknown): boolean => {
        let current: unknown = node;

        while (current) {
          const type = AstNode.getType({ node: current });
          const parent = AstNode.readField({ node: current, key: 'parent' });

          if (
            type === AstNodeTypes.BLOCK_STATEMENT ||
            AstNode.readField({ node: current, key: 'accessibility' }) === 'private' ||
            AstNode.getType({ node: AstNode.readField({ node: current, key: 'key' }) }) ===
              AstNodeTypes.PRIVATE_IDENTIFIER
          ) {
            return false;
          }

          if (AstNode.getType({ node: parent }) === AstNodeTypes.PROGRAM) {
            return (
              type === AstNodeTypes.EXPORT_NAMED_DECLARATION ||
              type === AstNodeTypes.EXPORT_DEFAULT_DECLARATION
            );
          }

          current = parent;
        }

        return false;
      };

      const check = (node: Rule.Node) => {
        const name = nameOf(node);
        const annotation = AstNode.readField({
          node: AstNode.readField({ node, key: 'typeAnnotation' }),
          key: 'typeAnnotation',
        });

        const value = AstNode.readField({ node, key: 'value' });
        const isNumber = annotation
          ? isNumberType(annotation)
          : typeof AstNode.readField({ node: value, key: 'value' }) === 'number';

        if (
          name === undefined ||
          allowed.test(name) ||
          !(
            UNIT_NAMES.some((pattern) => {
              return pattern.test(name);
            }) || UNIT_LESS.test(name)
          ) ||
          !isNumber ||
          !isPublic(node)
        ) {
          return;
        }

        context.report({ node, messageId: 'quantity', data: { name } });
      };

      return {
        [AstNodeTypes.PROPERTY_SIGNATURE]: check,
        [AstNodeTypes.PROPERTY_DEFINITION]: check,
      };
    },
  });

  static build(opts: { severity?: TRuleSeverity; allowed?: string } = {}): TLintRuleEntry {
    const { severity = 'error', allowed } = opts;

    return allowed === undefined ? [severity] : [severity, { allowed }];
  }
}
