import { BaseHelper } from '#src/common/base-helper';
import { type TBindingKey, type TClass, type TConstValue } from '#src/common/types';
import type { IContainer } from '../container/common/types.ts';
import { getError } from '../error/index.ts';
import { BindingScopes, BindingValueTypes, type TBindingScope } from './common/constants.ts';
import {
  type IBinding,
  type IProvider,
  type TBindingProvider,
  type TBindingResolverValue,
} from './common/types.ts';

/** One container entry under `key`, resolved to a class, a value or a provider (set with `toClass`, `toValue`, `toProvider`). Scope is transient unless `setScope` selects singleton; a key with a dot gets its first segment as a tag. */
export class Binding<T = unknown> extends BaseHelper implements IBinding<T> {
  key: TBindingKey<T>;

  private bindScope: TBindingScope = BindingScopes.TRANSIENT;
  private tags: Set<string>;
  /** Boxed: a singleton may legitimately be `null`, `false`, `0`, `''` or `undefined`. */
  private cached?: { value: T };

  private resolver:
    | { type: typeof BindingValueTypes.CLASS; value: TClass<T> }
    | { type: typeof BindingValueTypes.VALUE; value: T }
    | { type: typeof BindingValueTypes.PROVIDER; value: TBindingProvider<T> };

  constructor(opts: { key: TBindingKey<T> }) {
    super({ scope: opts.key });
    this.tags = new Set([]);

    this.key = opts.key;

    const keyParts = this.key.split('.');

    if (keyParts.length > 1) {
      const [namespace] = keyParts;
      this.setTags(namespace);
    }
  }

  static override bind<T = unknown>(opts: { key: TBindingKey<T> }): Binding<T> {
    return new Binding<T>(opts);
  }

  /** True for a function whose prototype has a `value` method, so a provider class is told apart from a plain provider function. A type guard, so it keeps its positional `target`. */
  static isClassProvider<T>(target: unknown): target is TClass<IProvider<T>> {
    return (
      typeof target === 'function' &&
      target.prototype &&
      typeof target.prototype.value === 'function'
    );
  }

  toClass(value: TClass<T>): this {
    this.resolver = { type: BindingValueTypes.CLASS, value };

    return this;
  }

  toValue(value: T): this {
    this.resolver = { type: BindingValueTypes.VALUE, value };

    return this;
  }

  toProvider(value: TBindingProvider<T>): this {
    this.resolver = { type: BindingValueTypes.PROVIDER, value };

    return this;
  }

  /** The class a `toClass` binding instantiates; `undefined` for a value or a provider. */
  boundClass(): TClass<T> | undefined {
    return this.resolver.type === BindingValueTypes.CLASS ? this.resolver.value : undefined;
  }

  getBindingMeta(opts: { type: TConstValue<typeof BindingValueTypes> }): TBindingResolverValue<T> {
    if (this.resolver.type !== opts.type) {
      throw getError({
        message: `[getBindingMeta] Invalid resolver type, only ${this.resolver.type} is allowd | resolverType: ${this.resolver.type} | optType: ${opts.type}`,
      });
    }

    return this.resolver.value;
  }

  setScope(scope: TBindingScope): this {
    this.bindScope = scope;

    return this;
  }

  setTags(...tags: string[]): this {
    tags.forEach((t) => {
      return this.tags.add(t);
    });

    return this;
  }

  hasTag(tag: string): boolean {
    return this.tags.has(tag);
  }

  getTags(): string[] {
    return Array.from(this.tags);
  }

  getScope(): TBindingScope {
    return this.bindScope;
  }

  /** True when `getValue` answers without building anything: a cached singleton or a plain value. Nothing it reads can form a cycle. */
  isSettled(): boolean {
    return (
      (this.bindScope === BindingScopes.SINGLETON && this.cached !== undefined) ||
      this.resolver.type === BindingValueTypes.VALUE
    );
  }

  getValue(container?: IContainer): T {
    if (this.bindScope === BindingScopes.SINGLETON && this.cached) {
      return this.cached.value;
    }

    let instance: T;

    const { type: resolverType } = this.resolver;

    switch (resolverType) {
      case BindingValueTypes.VALUE: {
        instance = this.resolver.value;
        break;
      }
      case BindingValueTypes.PROVIDER: {
        const provider = this.resolver.value;

        if (!container) {
          throw getError({
            message: `[getValue] Invalid context/container to get provider value | type: ${resolverType} | key: ${this.key}`,
          });
        }

        if (!Binding.isClassProvider<T>(provider)) {
          instance = provider(container);
          break;
        }

        const p = container.instantiate(provider);
        instance = p.value(container);
        break;
      }
      case BindingValueTypes.CLASS: {
        if (!container) {
          throw getError({
            message: `[getValue] Invalid context/container to instantiate class | type: ${resolverType} | key: ${this.key}`,
          });
        }

        instance = container.instantiate(this.resolver.value);
        break;
      }
      default: {
        throw getError({
          message: `[getValue] Invalid value type | valueType: ${resolverType}`,
        });
      }
    }

    if (this.bindScope === BindingScopes.SINGLETON) {
      this.cached = { value: instance };
    }

    return instance;
  }

  clearCache() {
    this.cached = undefined;
  }
}
