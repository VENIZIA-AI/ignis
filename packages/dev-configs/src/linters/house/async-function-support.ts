import type { Rule, SourceCode } from 'eslint';
import { AwaitSupport, FUNCTION_TYPES } from './await-support';
import { AstNode, AstNodeTypes } from './common';

const LOOP_TYPES = new Set<string>([
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
]);

/** The part of a TypeScript program `overridesPromise` calls: a checker that gives a type, its property and call signatures. */
interface ITypeLike {
  getProperty: (name: string) => unknown;
  getCallSignatures: () => ReadonlyArray<{ getReturnType: () => ITypeLike }>;
}
interface IProgram {
  getTypeChecker: () => {
    getTypeAtLocation: (node: unknown) => ITypeLike;
    getTypeOfSymbolAtLocation: (symbol: unknown, node: unknown) => ITypeLike;
  };
}

/** What an async function does with `await` in its own body, nested functions left out. */
export interface IOwnAsync {
  awaits: Rule.Node[];
  hasTry: boolean;
  isAwaitInLoop: boolean;
  /** A `throw` statement in the function's own body: `async` is what turns it into a rejection. */
  hasThrow: boolean;
}

/** The shared parts of the Promise style rules: which functions are async, and what each awaits itself. */
export class AsyncFunctionSupport {
  /** An async function that is not a generator: a declaration, a function expression or an arrow. */
  static isAsyncFunction(opts: { node: unknown }): boolean {
    const { node } = opts;

    return (
      FUNCTION_TYPES.has(AstNode.getType({ node }) ?? '') &&
      AstNode.readField({ node, key: 'async' }) === true &&
      AstNode.readField({ node, key: 'generator' }) !== true
    );
  }

  /** The awaits, the `try`, the loop and the `throw` of `fn` itself: a nested function is another function's body. */
  static ownAsync(opts: { fn: Rule.Node; sourceCode: SourceCode }): IOwnAsync {
    const result: IOwnAsync = { awaits: [], hasTry: false, isAwaitInLoop: false, hasThrow: false };

    AsyncFunctionSupport.collect({ ...opts, node: opts.fn, isInLoop: false, result });

    return result;
  }

  private static collect(opts: {
    fn: Rule.Node;
    node: unknown;
    sourceCode: SourceCode;
    isInLoop: boolean;
    result: IOwnAsync;
  }): void {
    const { fn, node, sourceCode, isInLoop, result } = opts;
    const type = AstNode.getType({ node }) ?? '';

    if (!AwaitSupport.isNode(node) || (node !== fn && FUNCTION_TYPES.has(type))) {
      return;
    }

    const isForAwait =
      type === 'ForOfStatement' && AstNode.readField({ node, key: 'await' }) === true;

    const isAwaitUsing =
      type === AstNodeTypes.VARIABLE_DECLARATION &&
      AstNode.readField({ node, key: 'kind' }) === 'await using';

    if (type === AstNodeTypes.AWAIT_EXPRESSION || isForAwait || isAwaitUsing) {
      result.awaits.push(node);
      result.isAwaitInLoop = result.isAwaitInLoop || isInLoop || isForAwait;
    }

    result.hasTry = result.hasTry || type === AstNodeTypes.TRY_STATEMENT;
    result.hasThrow = result.hasThrow || type === AstNodeTypes.THROW_STATEMENT;

    const isLoop = isInLoop || LOOP_TYPES.has(type);

    const keys = sourceCode.visitorKeys[type] ?? [];

    for (const key of keys) {
      const child: unknown = AstNode.readField({ node, key });

      const items: unknown[] = Array.isArray(child) ? child : [child];

      for (const item of items) {
        AsyncFunctionSupport.collect({ fn, node: item, sourceCode, isInLoop: isLoop, result });
      }
    }
  }

  /**
   * The `async` keyword of a function. A method has it between its decorators and its key; any other function,
   * a property value or a class field included, starts with it, so a key named `async` is never taken for it.
   */
  static asyncToken(opts: { node: Rule.Node; sourceCode: SourceCode }) {
    const { node, sourceCode } = opts;
    const parent = AwaitSupport.parentOf({ node });
    const isMethod =
      AstNode.readField({ node: parent, key: 'value' }) === node &&
      (AstNode.getType({ node: parent }) === AstNodeTypes.METHOD_DEFINITION ||
        AstNode.readField({ node: parent, key: 'method' }) === true);

    if (!isMethod || !AwaitSupport.isNode(parent)) {
      const first = sourceCode.getFirstToken(node);

      return first?.value === 'async' ? first : undefined;
    }

    const decorators = AstNode.readField({ node: parent, key: 'decorators' });
    const [, afterDecorators] = AwaitSupport.rangeOf({
      node: Array.isArray(decorators) ? decorators.at(-1) : undefined,
    }) ?? [0, 0];
    const [keyStart] = AwaitSupport.rangeOf({
      node: AstNode.readField({ node: parent, key: 'key' }),
    }) ?? [0];

    return sourceCode.getTokens(parent).find((token) => {
      return (
        token.value === 'async' && token.range[0] >= afterDecorators && token.range[1] <= keyStart
      );
    });
  }

  /** A static or private member (`#x` too): it can never fill in a base or interface member. */
  static isStaticOrPrivate(opts: { node: Rule.Node }): boolean {
    const member = AwaitSupport.parentOf({ node: opts.node });

    return (
      AstNode.readField({ node: member, key: 'static' }) === true ||
      AstNode.readField({ node: member, key: 'accessibility' }) === 'private' ||
      AstNode.getType({ node: AstNode.readField({ node: member, key: 'key' }) }) ===
        AstNodeTypes.PRIVATE_IDENTIFIER
    );
  }

  /**
   * Whether `node` can fill in a member of a base class or an interface, judged from the class heading alone: it is a
   * member of a class that extends another class or implements an interface. The fallback of `overridesPromise`,
   * which reads the types; the caller has already set aside a static or private member.
   */
  static isInheritingMember(opts: { node: Rule.Node }): boolean {
    const member = AwaitSupport.parentOf({ node: opts.node });
    const klass = AwaitSupport.parentOf({ node: AwaitSupport.parentOf({ node: member }) });
    const superClass = AstNode.readField({ node: klass, key: 'superClass' });
    const implemented = AstNode.readField({ node: klass, key: 'implements' });

    return (
      (superClass !== null && superClass !== undefined) ||
      (Array.isArray(implemented) && implemented.length > 0)
    );
  }

  /**
   * With type information, whether the member really overrides or implements a member whose return type is a
   * promise: `true` or `false`. `undefined` when the parser has no program, and the caller falls back to
   * `isInheritingMember`.
   */
  static overridesPromise(opts: { node: Rule.Node; sourceCode: SourceCode }): boolean | undefined {
    const { node, sourceCode } = opts;
    const services: unknown = sourceCode.parserServices;
    const program = AstNode.readField({ node: services, key: 'program' });
    const nodeMap = AstNode.readField({ node: services, key: 'esTreeNodeToTSNodeMap' });

    if (!AsyncFunctionSupport.isProgram(program) || !AsyncFunctionSupport.isNodeMap(nodeMap)) {
      return undefined;
    }

    const member = AwaitSupport.parentOf({ node });
    const klass = AwaitSupport.parentOf({ node: AwaitSupport.parentOf({ node: member }) });
    const name = AstNode.readField({
      node: AstNode.readField({ node: member, key: 'key' }),
      key: 'name',
    });
    const clauses = AstNode.readField({ node: nodeMap.get(klass), key: 'heritageClauses' });

    if (typeof name !== 'string' || !Array.isArray(clauses)) {
      return false;
    }

    const checker = program.getTypeChecker();
    const bases = clauses.flatMap((clause: unknown) => {
      const types = AstNode.readField({ node: clause, key: 'types' });

      return Array.isArray(types) ? types : [];
    });

    return bases.some((base: unknown) => {
      const symbol = checker.getTypeAtLocation(base).getProperty(name);
      const signatures = symbol
        ? checker.getTypeOfSymbolAtLocation(symbol, base).getCallSignatures()
        : [];

      return signatures.some((signature) => {
        return signature.getReturnType().getProperty('then') !== undefined;
      });
    });
  }

  private static isProgram(value: unknown): value is IProgram {
    return typeof AstNode.readField({ node: value, key: 'getTypeChecker' }) === 'function';
  }

  private static isNodeMap(value: unknown): value is { get: (node: unknown) => unknown } {
    return typeof AstNode.readField({ node: value, key: 'get' }) === 'function';
  }
}
