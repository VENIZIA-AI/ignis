import type { Rule } from 'eslint';
import { dirname } from 'node:path';
import { LintRule } from '../lint-rule';
import type { ILintRule, TLintRuleEntry, TLintSeverity } from '../lint-types';
import { AstNode, AstNodeTypes, HOUSE_PLUGIN_NAMESPACE } from './common';
import { FrameworkExports } from './framework-exports';
import { ImportSupport } from './import-support';

/** What makes a string a place where an HTTP method is written, read from the syntax around it. */
class HTTPMethodSites {
  /** The values of `HTTP.Methods`, in any case. */
  static readonly VERB = /^(?:get|post|put|patch|delete|head|options|query)$/i;

  /** The names a method is held under. */
  static readonly NAMES: ReadonlySet<string> = new Set(['method', 'verb', 'httpMethod']);

  /** A property beside `method` that makes its object a route config or a request, not a table of method names. */
  static readonly REQUEST_KEYS: ReadonlySet<string> = new Set([
    'baseURL',
    'body',
    'configs',
    'data',
    'headers',
    'path',
    'paths',
    'query',
    'request',
    'responses',
    'signal',
    'url',
  ]);

  /** A call that takes a request init: `fetch`, `fetchFn`, a name ending in `Fetch`, `new Request`. */
  static readonly REQUEST_CALLEE = /^(?:fetch|fetchFn|Request)$|Fetch$/;

  /** The call names under which an object with a target is a request the framework sends, uppercasing its method. */
  static readonly SENDERS: ReadonlySet<string> = new Set(['execute', 'request', 'send']);

  /** The properties that say where a request goes. */
  static readonly TARGET_KEYS: ReadonlySet<string> = new Set(['baseURL', 'path', 'paths', 'url']);

  /** HTTP clients that send a method as written: in a file that imports one, a request call is not the framework's. */
  static readonly FOREIGN_CLIENTS: ReadonlySet<string> = new Set([
    'got',
    'http',
    'https',
    'ky',
    'node-fetch',
    'node:http',
    'node:http2',
    'node:https',
    'ofetch',
    'undici',
  ]);

  static field(node: unknown, key: string): unknown {
    return AstNode.readField({ node, key });
  }

  static nameOf(node: unknown): string | undefined {
    const name = HTTPMethodSites.field(node, 'name') ?? HTTPMethodSites.field(node, 'value');

    return typeof name === 'string' ? name : undefined;
  }

  /** The strings an expression writes out: itself, either branch of a conditional, either side of `??` and `||`. */
  static literalsOf(node: unknown): unknown[] {
    const type = AstNode.getType({ node });

    if (type === AstNodeTypes.LITERAL) {
      return [node];
    }

    if (type === AstNodeTypes.CONDITIONAL_EXPRESSION) {
      return ['consequent', 'alternate'].flatMap((key) => {
        return HTTPMethodSites.literalsOf(HTTPMethodSites.field(node, key));
      });
    }

    if (type === AstNodeTypes.LOGICAL_EXPRESSION) {
      return ['left', 'right'].flatMap((key) => {
        return HTTPMethodSites.literalsOf(HTTPMethodSites.field(node, key));
      });
    }

    const isWrapped =
      type === AstNodeTypes.AS_EXPRESSION || type === AstNodeTypes.SATISFIES_EXPRESSION;

    return isWrapped ? HTTPMethodSites.literalsOf(HTTPMethodSites.field(node, 'expression')) : [];
  }

  /** What a fix replaces: the literal, or its `as const`, which TypeScript refuses on a member reference (TS1355). */
  static replaced(node: Rule.Node): Rule.Node {
    const parent = HTTPMethodSites.field(node, 'parent');
    const annotation = HTTPMethodSites.field(parent, 'typeAnnotation');
    const asserted = HTTPMethodSites.nameOf(HTTPMethodSites.field(annotation, 'typeName'));

    return asserted === 'const' && AstNode.isNode(parent) ? parent : node;
  }

  static keysOf(object: unknown): string[] {
    const properties = HTTPMethodSites.field(object, 'properties');

    if (!Array.isArray(properties)) {
      return [];
    }

    return properties.flatMap((property) => {
      return HTTPMethodSites.nameOf(HTTPMethodSites.field(property, 'key')) ?? [];
    });
  }

  static importsForeignClient(context: Rule.RuleContext): boolean {
    return context.sourceCode.ast.body.some((statement) => {
      const source = HTTPMethodSites.field(HTTPMethodSites.field(statement, 'source'), 'value');

      return typeof source === 'string' && HTTPMethodSites.FOREIGN_CLIENTS.has(source);
    });
  }

  /** The call an object literal is written in as an argument, through the literals and type wrappers around it. */
  static enclosingCall(object: unknown): unknown {
    const wrappers: ReadonlySet<string> = new Set([
      'ConditionalExpression',
      'LogicalExpression',
      'ObjectExpression',
      'Property',
      'SpreadElement',
      'TSAsExpression',
      'TSSatisfiesExpression',
    ]);
    let current = HTTPMethodSites.field(object, 'parent');

    while (AstNode.isNode(current) && wrappers.has(current.type)) {
      current = HTTPMethodSites.field(current, 'parent');
    }

    return current;
  }

  static calleeName(call: unknown): string | undefined {
    const callee = HTTPMethodSites.field(call, 'callee');

    return HTTPMethodSites.nameOf(HTTPMethodSites.field(callee, 'property') ?? callee);
  }

  /** The `params` of a `send` that names a `resource`: how a data provider is told the method. */
  static isSendParams(object: unknown): boolean {
    const property = HTTPMethodSites.field(object, 'parent');

    if (HTTPMethodSites.nameOf(HTTPMethodSites.field(property, 'key')) !== 'params') {
      return false;
    }

    const argument = HTTPMethodSites.field(property, 'parent');
    const call = HTTPMethodSites.field(argument, 'parent');
    const callee = HTTPMethodSites.field(call, 'callee');

    return (
      HTTPMethodSites.nameOf(HTTPMethodSites.field(callee, 'property')) === 'send' &&
      HTTPMethodSites.keysOf(argument).includes('resource')
    );
  }

  /**
   * Whether the framework reads the method of this object, so its lowercase constant is what goes out. Never an
   * object written into a `fetch` or `new Request` call. Otherwise: a route config (`responses`, a `configs`
   * property, `satisfies IAuthRouteConfig`); a request with a target passed to an `execute`, `send` or `request`
   * method; or the `params` of a `send` that names a `resource`. The last two need a file that imports no other
   * HTTP client.
   */
  static isFrameworkRead(opts: { object: unknown; context: Rule.RuleContext }): boolean {
    const { object, context } = opts;
    const enclosing = HTTPMethodSites.calleeName(HTTPMethodSites.enclosingCall(object));

    if (enclosing !== undefined && HTTPMethodSites.REQUEST_CALLEE.test(enclosing)) {
      return false;
    }

    const keys = HTTPMethodSites.keysOf(object);
    const parent = HTTPMethodSites.field(object, 'parent');
    const annotation = HTTPMethodSites.field(parent, 'typeAnnotation');
    const typeName = HTTPMethodSites.nameOf(HTTPMethodSites.field(annotation, 'typeName'));
    const heldAs = HTTPMethodSites.nameOf(HTTPMethodSites.field(parent, 'key'));

    if (keys.includes('responses') || typeName === 'IAuthRouteConfig' || heldAs === 'configs') {
      return true;
    }

    if (HTTPMethodSites.importsForeignClient(context)) {
      return false;
    }

    if (HTTPMethodSites.isSendParams(object)) {
      return true;
    }

    const callee = HTTPMethodSites.field(parent, 'callee');
    const called = HTTPMethodSites.nameOf(HTTPMethodSites.field(callee, 'property'));

    return (
      called !== undefined &&
      HTTPMethodSites.SENDERS.has(called) &&
      keys.some((key) => {
        return HTTPMethodSites.TARGET_KEYS.has(key);
      })
    );
  }

  /** Whether an object literal is a route config or a request: by a sibling property, or by the call it is passed to. */
  static isRequest(object: unknown): boolean {
    const properties = HTTPMethodSites.field(object, 'properties');
    const hasSibling =
      Array.isArray(properties) &&
      properties.some((property) => {
        const key = HTTPMethodSites.nameOf(HTTPMethodSites.field(property, 'key'));

        return key !== undefined && HTTPMethodSites.REQUEST_KEYS.has(key);
      });

    if (hasSibling) {
      return true;
    }

    const parent = HTTPMethodSites.field(object, 'parent');
    const callee = HTTPMethodSites.field(parent, 'callee');
    const name = HTTPMethodSites.nameOf(HTTPMethodSites.field(callee, 'property') ?? callee);

    return name !== undefined && HTTPMethodSites.REQUEST_CALLEE.test(name);
  }
}

/**
 * `@venizia/prefer-http-method`. An HTTP method written by hand (`method: 'get'`) is `HTTP.Methods.GET`
 * (`@venizia/ignis-helpers/common`). Read where the syntax says it is one: `method`, `verb` or `httpMethod` in a route
 * config or a request, and a variable or parameter of those names.
 *
 * The fix is offered for a string that is exactly the constant's value (lowercase), so what is sent does not change,
 * and for an uppercase one where the framework reads it (see `isFrameworkRead`). Anything else is reported only:
 * the constants are lowercase, and the platform `fetch` does not uppercase `patch`.
 *
 * It reads syntax only. Another client reached through `require`, a dynamic `import()` or a sub-path of its package
 * is not seen, and neither is a `send` on a client socket that carries a `path`: check the diff `--fix` makes. It applies in a project that depends on an IGNIS
 * package. `source` is where `HTTP` is imported from; `null` turns the import, and so the fix, off.
 */
export class PreferHTTPMethodRule {
  static readonly NAME = `${HOUSE_PLUGIN_NAMESPACE}/prefer-http-method`;

  static readonly DEFAULT_SOURCE = '@venizia/ignis-helpers/common';

  static readonly RULE: ILintRule = LintRule.define({
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { source: { type: ['string', 'null'] } },
          additionalProperties: false,
        },
      ],
      messages: {
        constant:
          "Write `HTTP.Methods.{{member}}`, not `'{{written}}'`: `import { HTTP } from '{{source}}';`",
        spelling:
          "Write `HTTP.Methods.{{member}}`, not `'{{written}}'`: `import { HTTP } from '{{source}}';` The constant is lowercase: the framework's fetchers send it uppercased, a plain `fetch` sends `patch` as written, so uppercase it there.",
      },
    },
    create: (context) => {
      const manifest = FrameworkExports.manifestFor({ directory: dirname(context.filename) });
      const isIgnis = manifest?.dependencies.some((name) => {
        return name.startsWith('@venizia/ignis');
      });

      if (isIgnis !== true) {
        return {};
      }

      const configured = AstNode.readField({ node: context.options[0], key: 'source' });
      const source =
        typeof configured === 'string' ? configured : PreferHTTPMethodRule.DEFAULT_SOURCE;
      // A package does not import itself by name.
      const isOwner = source.startsWith(`${manifest?.name}/`);

      const check = (value: unknown, opts: { isFrameworkRead: boolean }) => {
        const literalNodes = HTTPMethodSites.literalsOf(value);

        for (const node of literalNodes) {
          const written = HTTPMethodSites.field(node, 'value');

          if (
            typeof written !== 'string' ||
            !HTTPMethodSites.VERB.test(written) ||
            !AstNode.isNode(node)
          ) {
            continue;
          }

          const member = written.toUpperCase();
          const isExact = written === written.toLowerCase();

          context.report({
            node,
            messageId: isExact ? 'constant' : 'spelling',
            data: { member, written, source },
            fix: (fixer) => {
              // An uppercase spelling is rewritten only where the framework sends it: a plain `fetch` sends the value.
              const isSafe = isExact || (written === member && opts.isFrameworkRead);

              if (!isSafe || isOwner || configured === null) {
                return null;
              }

              const imports = ImportSupport.ensure({
                context,
                fixer,
                name: 'HTTP',
                source,
                isType: false,
              });
              const local =
                ImportSupport.importedAs({ context, name: 'HTTP', asValue: true }) ?? 'HTTP';

              return imports
                ? [
                    fixer.replaceText(HTTPMethodSites.replaced(node), `${local}.Methods.${member}`),
                    ...imports,
                  ]
                : null;
            },
          });
        }
      };

      const checkNamed = (name: unknown, value: unknown, opts = { isFrameworkRead: false }) => {
        const held = HTTPMethodSites.nameOf(name);

        if (held !== undefined && HTTPMethodSites.NAMES.has(held)) {
          check(value, opts);
        }
      };

      return {
        [AstNodeTypes.PROPERTY]: (node: Rule.Node) => {
          const key = HTTPMethodSites.field(node, 'key');
          const held = HTTPMethodSites.nameOf(key);

          // The object checks read every key of the object: only a property that holds a method pays for them.
          if (held === undefined || !HTTPMethodSites.NAMES.has(held)) {
            return;
          }

          const object = HTTPMethodSites.field(node, 'parent');
          const isFrameworkRead = HTTPMethodSites.isFrameworkRead({ object, context });

          if (isFrameworkRead || HTTPMethodSites.isRequest(object)) {
            checkNamed(key, HTTPMethodSites.field(node, 'value'), { isFrameworkRead });
          }
        },
        [AstNodeTypes.VARIABLE_DECLARATOR]: (node: Rule.Node) => {
          checkNamed(HTTPMethodSites.field(node, 'id'), HTTPMethodSites.field(node, 'init'));
        },
        [AstNodeTypes.ASSIGNMENT_EXPRESSION]: (node: Rule.Node) => {
          checkNamed(HTTPMethodSites.field(node, 'left'), HTTPMethodSites.field(node, 'right'));
        },
        [AstNodeTypes.ASSIGNMENT_PATTERN]: (node: Rule.Node) => {
          checkNamed(HTTPMethodSites.field(node, 'left'), HTTPMethodSites.field(node, 'right'));
        },
      };
    },
  });

  static build(opts: { severity?: TLintSeverity; source?: string | null } = {}): TLintRuleEntry {
    const { severity = 'error', source } = opts;

    return source === undefined ? [severity] : [severity, { source }];
  }
}
