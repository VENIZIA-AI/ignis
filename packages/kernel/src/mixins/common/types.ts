import type { Binding } from '#src/helpers/inversion/index';
import type { TClass, TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IApplication } from '../../applications/index.ts';
import type { BaseComponent } from '../../components/index.ts';
import type { IDataSource } from '../../datasources/index.ts';
import type { IBaseRepository } from '../../repositories/index.ts';
import type { IService } from '../../services/index.ts';
import type { TMixinOpts, TOptionsOf } from './options.ts';

/** Mixin contract for registering components on the application. */
export interface IComponentMixin {
  /** The options are checked against the ones the class declares. */
  component<Base extends BaseComponent>(
    target: TClass<Base>,
    opts?: TMixinOpts<TOptionsOf<Base>>,
  ): Binding<Base>;
  /** A generic class or an explicit options type: the options decide the type argument. `TOptionsOf<Base>` types a callback in the literal that `Options` cannot (it is inferred from that literal). */
  component<Base extends BaseComponent<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options & TOptionsOf<Base>>,
  ): Binding<Base>;
  registerComponents(): TValueOrPromise<void>;
}

/** Mixin contract for registering controllers on the application. */
export interface IControllerMixin {
  controller<Base>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
  registerControllers(): TValueOrPromise<void>;
}

/** Mixin contract for registering datasources and repositories on the application. */
export interface IRepositoryMixin {
  /** The options are checked against the ones the class declares. */
  dataSource<Base extends IDataSource>(
    target: TClass<Base>,
    opts?: TMixinOpts<TOptionsOf<Base>>,
  ): Binding<Base>;
  repository<Base extends IBaseRepository>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
}

/** Mixin contract for registering services on the application. */
export interface IServiceMixin {
  service<Base extends IService>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
}

/** Mixin contract for serving a static folder; `restPath` is the URL path it is served under. */
export interface IStaticServeMixin {
  static(opts: { restPath?: string; folderPath: string }): IApplication;
}
