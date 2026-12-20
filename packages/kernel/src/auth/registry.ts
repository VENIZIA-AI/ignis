import type { Container } from '#src/helpers/inversion/container';
import { Value } from '@venizia/ignis-helpers/common';
import type { TClass } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';
import { BindingKey, BindingScopes, type TBindingKey } from '@venizia/ignis-inversion';

/** A registered item: its class and the container that resolves it. */
export type TRegistryDescriptor<TItem> = {
  container: Container;
  targetClass: TClass<TItem>;
};

/** Base of the auth registries. Registers classes under a name as singletons in a container and resolves them by name. Subclasses supply the binding key prefix. */
export abstract class AbstractAuthRegistry<TItem> extends BaseHelper {
  protected descriptors: Map<string, TRegistryDescriptor<TItem>>;

  constructor(opts: { scope: string }) {
    super(opts);
    this.descriptors = new Map();
  }

  protected abstract getBindingPrefix(): string;

  getKey(opts: { name: string }): TBindingKey {
    if (!opts?.name || Value.isEmpty({ value: opts.name })) {
      throw getError({ message: `[getKey] Invalid name | name: ${opts.name}` });
    }

    return BindingKey.build<unknown>({ namespace: this.getBindingPrefix(), key: opts.name });
  }

  /**
   * Whether a name resolves. The registry is the only source of truth for that: the strategy type is
   * open (`TAuthStrategy` accepts any string), so nothing upstream can tell a registered name from a
   * typo. `AuthenticateStrategy.isValid` knows the two built-ins only and must not be used here.
   */
  has(opts: { name: string }): boolean {
    return this.descriptors.has(opts.name);
  }

  /** Every registered name, for a caller building its own startup check or an error message. */
  getNames(): string[] {
    return [...this.descriptors.keys()];
  }

  getDefaultName(): string {
    const firstName = this.descriptors.keys().next().value;

    if (!firstName) {
      throw getError({
        message: `[${this.constructor.name}] No items registered`,
      });
    }

    return firstName;
  }

  protected registerDescriptor(opts: {
    container: Container;
    target: TClass<TItem>;
    name: string;
  }): void {
    const { container, target, name } = opts;

    this.descriptors.set(name, { container, targetClass: target });
    container
      .bind({ key: this.getKey({ name }) })
      .toClass(target)
      .setScope(BindingScopes.SINGLETON);
  }

  reset(): void {
    this.descriptors.clear();
  }

  protected resolveDescriptor(opts: { name: string }): TItem {
    const { name } = opts;
    const metadata = this.descriptors.get(name);

    if (!metadata) {
      throw getError({
        message: `[${this.constructor.name}] Descriptor not found: ${name}`,
      });
    }

    const { container } = metadata;
    const instance = container.get<TItem>({
      key: this.getKey({ name }),
    });

    if (!instance) {
      throw getError({
        message: `[${this.constructor.name}] Failed to resolve: ${name}`,
      });
    }

    return instance;
  }
}
