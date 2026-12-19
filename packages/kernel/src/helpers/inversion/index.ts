// The DI symbols of `@venizia/ignis-inversion`, re-exported for the kernel's own code.
export {
  Binding,
  BindingKey,
  BindingScopes,
  BindingValueTypes,
  Resolver,
  type IProvider,
  type TBindingKey,
  type TBindingKeyValue,
  type TBindingScope,
  type TBindingValueType,
  type IBindingTag,
  type TInjectTarget,
} from '@venizia/ignis-inversion';

export * from './common/index.ts';
export * from './container.ts';
export * from './registries/index.ts';
export * from './registry.ts';
