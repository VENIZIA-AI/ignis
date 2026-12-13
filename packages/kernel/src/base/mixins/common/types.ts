import type { Binding } from '@/helpers/inversion';
import type { TClass, TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IApplication, TArtifactIndexInput } from '../../applications';
import type { BaseComponent } from '../../components';
import type { BaseConfiguration } from '../../configurations';
import type { IDataSource } from '../../datasources';
import type { IBaseRepository } from '../../repositories';
import type { IService } from '../../services';

/** Options of the registration itself, never of the artifact - what the artifact needs goes on its class. */
export type TMixinOpts<Options extends object = {}> = {
  binding?: { namespace: string; key: string };
  /**
   * Matches `bind()`'s overwrite behavior; false makes a same-key re-registration throw. Unset, it
   * follows `bootChecks.binding.allowOverride`.
   *
   * @default true
   */
  allowOverride?: boolean;
  /** Options passed directly to `instance.configure(options)` during initialization. */
  options?: Options;
};

/** Mixin contract for registering configuration classes on the application. */
export interface IConfigurationMixin {
  configuration<Base extends BaseConfiguration<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options>,
  ): Binding<Base>;
  registerConfigurations(): TValueOrPromise<void>;
}

/** Mixin contract for registering components on the application. */
export interface IComponentMixin {
  component<Base extends BaseComponent<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options>,
  ): Binding<Base>;
  registerComponents(): TValueOrPromise<void>;
}

/** Mixin contract for the application lifecycle hooks of a server and its reported version. */
export interface IServerConfigMixin {
  staticConfigure(): TValueOrPromise<void>;
  preConfigure(): TValueOrPromise<void>;
  postConfigure(): TValueOrPromise<void>;
  getApplicationVersion(): TValueOrPromise<string>;
}

/** Mixin contract for registering controllers on the application. */
export interface IControllerMixin {
  controller<Base>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
  registerControllers(): TValueOrPromise<void>;
}

/** Mixin contract for registering datasources and repositories on the application. */
export interface IRepositoryMixin {
  dataSource<Base extends IDataSource<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options>,
  ): Binding<Base>;
  repository<Base extends IBaseRepository>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
}
/** Mixin contract for registering services on the application. */
export interface IServiceMixin {
  service<Base extends IService>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
}

/** Mixin contract for registering every discovered artifact from an artifact index in one call. */
export interface IArtifactRegistrationMixin {
  registerArtifacts(index: TArtifactIndexInput): Promise<void>;
}

/** Mixin contract for serving a static folder; `restPath` is the URL path it is served under. */
export interface IStaticServeMixin {
  static(opts: { restPath?: string; folderPath: string }): IApplication;
}
