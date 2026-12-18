import type {
  TAsyncResolver,
  TClass,
  TInjectTarget,
  TResolver,
  TValueOrAsyncResolver,
  TValueOrResolver,
} from './types.ts';

/** Readers for the value-or-resolver vocabulary the container branches on. */
export class Resolver {
  /** Tells a CONSTRUCTOR from a RESOLVER via source text - `prototype !== undefined` is true of every non-arrow function. Sound only on ES2020+ output (classes emit as `class`); ES5 bundling breaks it. A type guard, so it keeps its positional `target`. */
  static isClass<T>(target: unknown): target is TClass<T> {
    if (typeof target !== 'function' || target.prototype === undefined) {
      return false;
    }

    return /^class[\s{]/.test(Function.prototype.toString.call(target));
  }

  /** A resolver is anything callable that is not a class - a class is a value here, never a factory. */
  private static isResolver<T>(
    valueOrResolver: TValueOrResolver<T>,
  ): valueOrResolver is TResolver<T> {
    return typeof valueOrResolver === 'function' && !Resolver.isClass(valueOrResolver);
  }

  private static isAsyncResolver<T>(
    valueOrResolver: TValueOrAsyncResolver<T>,
  ): valueOrResolver is TAsyncResolver<T> {
    return typeof valueOrResolver === 'function' && !Resolver.isClass(valueOrResolver);
  }

  /** Reads a value-or-resolver. A class constructor is returned as-is; only a plain function is called. */
  static resolveValue<T>(opts: { value: TValueOrResolver<T> }): T {
    const { value } = opts;

    return Resolver.isResolver(value) ? value() : value;
  }

  /** `resolveValue` for a resolver that may answer a promise. */
  static async resolveValueAsync<T>(opts: { value: TValueOrAsyncResolver<T> }): Promise<T> {
    const { value } = opts;

    return Resolver.isAsyncResolver(value) ? value() : value;
  }

  /** Reads what `@inject({ target })` named. The function form is called HERE, never at decoration: that is what lets a class reached through an import cycle be named at all. Answers `undefined` when the function hands back something that is not a class. The container resolves synchronously, so there is no async form. */
  static resolveInjectTarget(opts: { target: TInjectTarget }): TClass<unknown> | undefined {
    const resolved = Resolver.resolveValue({ value: opts.target });

    return Resolver.isClass(resolved) ? resolved : undefined;
  }
}
