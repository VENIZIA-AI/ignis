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
const MEMBER_TYPES = new Set<string>([
  AstNodeTypes.METHOD_DEFINITION,
  AstNodeTypes.PROPERTY,
  'PropertyDefinition',
]);

/** What an async function does with `await` in its own body, nested functions left out. */
export interface IOwnAsync {
  awaits: Rule.Node[];
  hasTry: boolean;
  isAwaitInLoop: boolean;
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

  /** The awaits, the `try` and the loop of `fn` itself: a nested function is another function's body. */
  static ownAsync(opts: { fn: Rule.Node; sourceCode: SourceCode }): IOwnAsync {
    const result: IOwnAsync = { awaits: [], hasTry: false, isAwaitInLoop: false };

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

    if (type === AstNodeTypes.AWAIT_EXPRESSION || isForAwait) {
      result.awaits.push(node);
      result.isAwaitInLoop = result.isAwaitInLoop || isInLoop || isForAwait;
    }

    result.hasTry = result.hasTry || type === AstNodeTypes.TRY_STATEMENT;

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

  /** The `async` keyword of a function, also when it is written on a method: `async run() {}`. */
  static asyncToken(opts: { node: Rule.Node; sourceCode: SourceCode }) {
    const { node, sourceCode } = opts;
    const parent = AwaitSupport.parentOf({ node });
    const isMember =
      MEMBER_TYPES.has(AstNode.getType({ node: parent }) ?? '') &&
      AstNode.readField({ node: parent, key: 'value' }) === node;
    const owner = isMember && AwaitSupport.isNode(parent) ? parent : node;

    const [start] = AwaitSupport.rangeOf({ node }) ?? [0];

    return sourceCode.getTokens(owner).find((token) => {
      return token.value === 'async' && (owner === node || token.range[1] <= start);
    });
  }

  /** Whether `node` is a member of a class that extends another class or implements an interface. */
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
}
