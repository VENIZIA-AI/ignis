import { BaseHelper } from '#src/common/base-helper';
import type { TBindingKey, TClass, TNullable } from '#src/common/types';
import type { IBinding } from '../binding/common/types.ts';
import type { MetadataRegistry } from '../registry/registry.ts';
import type { IContainer } from './common/types.ts';

/** Container CONTRACT as a class, typed against `IBinding` - implementations sharing no storage start here; ones that only vary resolution start at `BaseContainer`. */
export abstract class AbstractContainer extends BaseHelper implements IContainer {
  constructor(opts?: { scope: string }) {
    super({ scope: opts?.scope ?? AbstractContainer.name });
  }

  abstract getMetadataRegistry(): MetadataRegistry;

  abstract bind<T>(opts: { key: TBindingKey<T> }): IBinding<T>;
  abstract bind(opts: { key: TBindingKey }): IBinding;
  abstract isBound(opts: { key: TBindingKey }): boolean;
  abstract getBinding<T>(opts: { key: TBindingKey<T> }): TNullable<IBinding<T>>;
  abstract getBinding(opts: { key: TBindingKey }): TNullable<IBinding>;
  abstract unbind(opts: { key: TBindingKey }): boolean;
  abstract set<T>(opts: { binding: IBinding<T> }): void;

  abstract get<T>(
    opts:
      | { key: TBindingKey<T>; isOptional?: false }
      | { target: TClass<T>; key?: never; isOptional?: false },
  ): T;
  abstract get<T>(
    opts:
      | { key: TBindingKey<T>; isOptional?: boolean }
      | { target: TClass<T>; key?: never; isOptional?: boolean },
  ): T | undefined;
  abstract get(opts: { key: TBindingKey; isOptional?: boolean }): unknown;
  abstract gets<T extends unknown[]>(opts: {
    bindings: {
      [K in keyof T]: {
        key: TBindingKey<T[K]>;
        isOptional?: boolean;
      };
    };
  }): { [K in keyof T]: T[K] | undefined };

  abstract resolve<T>(cls: TClass<T>): T;
  abstract instantiate<T>(cls: TClass<T>): T;

  abstract findByTag<T = unknown>(opts: {
    tag: string;
    exclude?: Array<string> | Set<string>;
  }): IBinding<T>[];
  abstract startResolutionCounting(): void;
  abstract stopResolutionCounting(): void;
  abstract getResolutionCounts(): ReadonlyMap<string, number>;

  abstract clear(): void;
  abstract reset(): void;
}
