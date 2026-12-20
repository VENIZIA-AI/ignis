import { FUNCTION_TYPES } from './await-support';
import { AstNode } from './common';

/** The part of the async rules that decides which functions are async. */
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
}
