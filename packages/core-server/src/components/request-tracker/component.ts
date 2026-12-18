import { type BaseApplication } from '#src/applications/index';
import { BaseComponent } from '@venizia/ignis-kernel';
import { inject } from '#src/metadata/index';
import { RequestSpyMiddleware } from '#src/middlewares/index';
import { BindingKey, BindingNamespaces, CoreBindings } from '@venizia/ignis-kernel';
import { Binding, BindingScopes } from '@venizia/ignis-kernel';
import { getError } from '@venizia/ignis-helpers/core';
import { type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { type MiddlewareHandler } from 'hono/types';

/** Installs the request spy middleware on the application server, which tracks each request. */
export class RequestTrackerComponent extends BaseComponent {
  static readonly REQUEST_TRACKER_MW_BINDING_KEY = BindingKey.build<MiddlewareHandler>({
    namespace: BindingNamespaces.MIDDLEWARE,
    key: RequestSpyMiddleware.name,
  });

  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({
      scope: RequestTrackerComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [RequestTrackerComponent.REQUEST_TRACKER_MW_BINDING_KEY]: Binding.bind({
          key: RequestTrackerComponent.REQUEST_TRACKER_MW_BINDING_KEY,
        })
          .toProvider(RequestSpyMiddleware)
          .setScope(BindingScopes.SINGLETON),
      },
    });
  }

  /** No `requestId()` here: the id is installed by `RESTApplication.registerDefaultMiddlewares()`, which runs first and uses `RequestIdGenerator`. Same UUID v4 shape hono's own default produces, but hono calls `crypto.randomUUID` unguarded, and a browser leaves that one `undefined` outside a secure context. */
  override binding(): TValueOrPromise<void> {
    const server = this.application.getServer();

    const mw = this.application.get<MiddlewareHandler>({
      key: RequestTrackerComponent.REQUEST_TRACKER_MW_BINDING_KEY,
    });

    if (!mw) {
      throw getError({
        message: `[RequestTrackerComponent][binding] Invalid middleware to init request tracker | Please check again binding value | key: ${RequestTrackerComponent.REQUEST_TRACKER_MW_BINDING_KEY}`,
      });
    }

    server.use(mw);
  }
}
