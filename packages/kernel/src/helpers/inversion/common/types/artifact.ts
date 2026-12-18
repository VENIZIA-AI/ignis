import type { TClass, TConstValue, TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { TBindingKey, TBindingScope } from '@venizia/ignis-inversion';
import { type ArtifactTypes } from '../constants.ts';

/** Decorator target for any constructable class (includes Function for ClassDecorator). */
export type TDecoratorTarget<T = unknown> = TClass<T> | Function;

/** Valid `ArtifactTypes` values. */
export type TArtifactType = TConstValue<typeof ArtifactTypes>;

/** Decides at registration time whether the class is registered at all. Sync or async; runs before `preConfigure`, so it may read config and env, never another artifact's binding. */
export type TArtifactCondition<ApplicationType = unknown> = (opts: {
  application: ApplicationType;
}) => TValueOrPromise<boolean>;

/** Registration defaults a class carries for itself; an explicit `TMixinOpts` at the call site still wins. */
export interface IArtifactRegistrationOptions<ApplicationType = unknown> {
  binding?: { namespace: string; key: string };
  allowOverride?: boolean;
  scope?: TBindingScope;
  /**
   * Lower registers first within its kind; ties keep index order.
   *
   * @default 0
   */
  order?: number;
  when?: TArtifactCondition<ApplicationType>;
  /** Topological ordering for configurations: must run after these configuration classes. */
  after?: ReadonlyArray<TClass<unknown>>;
}

/** Registration options of an artifact plus its `type`: a built-in one (`TArtifactType`) or one `ArtifactTypes.define` declared. */
export interface IArtifactMetadata<
  ApplicationType = unknown,
> extends IArtifactRegistrationOptions<ApplicationType> {
  type: TArtifactType | (string & {});
}

/** One `@provide` method: the key it binds, and the binding scope of the value. */
export interface IProvideMetadata {
  methodName: string | symbol;
  key: TBindingKey;

  /** @default BindingScopes.SINGLETON */
  scope?: TBindingScope;
}
