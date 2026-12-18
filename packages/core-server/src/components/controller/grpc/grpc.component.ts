import { GRPCTimeoutGuard } from '#src/controllers/grpc/timeout.guard';
import type { BaseApplication } from '#src/applications/index';
import { BaseComponent, CoreBindings } from '@venizia/ignis-kernel';
import { ControllerTransports } from '@venizia/ignis-kernel';
import type { AbstractGRPCController } from '#src/controllers/grpc/index';
import { BindingNamespaces } from '@venizia/ignis-kernel';
import { Binding, BindingValueTypes, MetadataRegistry } from '@venizia/ignis-kernel';
import { ExecutionFrames, getError, Toggle } from '@venizia/ignis-helpers/core';
import { DurationMultipliers, HTTP, Value } from '@venizia/ignis-helpers/common';
import type { IGRPCComponentConfig, IGRPCNativeOptions } from './common/types.ts';
import { GRPCListenerHelper } from '#src/controllers/grpc/native/listener.helper';
import { ServerShutdown } from '#src/applications/common/shutdown';
import { GRPCBindingKeys } from './common/types.ts';

const DEFAULT_OPTIONS: IGRPCComponentConfig = {};

/** Mounts every controller declared with the gRPC transport onto the root router at its metadata `path`, and hands each the `IGRPCComponentConfig` interceptors and ConnectRPC module. A gRPC controller without a service definition is skipped with a warning. */
export class GRPCComponent extends BaseComponent {
  constructor(private application: BaseApplication) {
    super({
      scope: GRPCComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [GRPCBindingKeys.GRPC_COMPONENT_OPTIONS]: Binding.bind({
          key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS,
        }).toValue(DEFAULT_OPTIONS),
      },
    });
  }

  override async binding(): Promise<void> {
    const logger = this.logger.for(this.binding.name);
    const router = this.application.getRootRouter();

    const options = this.application.get({
      key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS,
      isOptional: true,
    });

    const native = Toggle.pick(options?.native, { name: '[GRPCComponent] native' });
    const shutdown = new AbortController();
    /** The application port's, apart from `shutdown`, which the native listener aborts only for calls of its own. */
    const httpShutdown = new AbortController();
    /** `/package.Service/Method` to where the application mounts it: what the native port serves. */
    const routes = new Map<string, string>();

    // Batch drained before re-scanning - see `RESTApplication.registerDynamicBindings` for why.
    const configured = new Set<string>();

    let bindings = this.application.findByTag({
      tag: BindingNamespaces.CONTROLLER,
      exclude: configured,
    });

    while (bindings.length > 0) {
      for (const binding of bindings) {
        if (configured.has(binding.key)) {
          continue;
        }

        const target = binding.getBindingMeta({ type: BindingValueTypes.CLASS });

        if (!target) {
          configured.add(binding.key);
          continue;
        }

        const metadata = MetadataRegistry.getInstance().controllers.metadata({ target });

        // Skip non-gRPC controllers — they are configured by RESTComponent
        if (metadata?.transport !== ControllerTransports.GRPC) {
          configured.add(binding.key);
          continue;
        }

        if (!metadata?.path || Value.isEmpty({ value: metadata.path })) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: `[registerControllers] key: '${binding.key}' | Invalid controller metadata, 'path' is required for gRPC controller metadata`,
          });
        }

        const instance = this.application.get<AbstractGRPCController>({
          key: binding.key,
          isOptional: false,
        });

        if (!instance) {
          logger.debug('No binding instance | key: %s', binding.key);
          configured.add(binding.key);
          continue;
        }

        if (!instance.service) {
          logger.warn('gRPC controller has no service definition, skipping | key: %s', binding.key);
          configured.add(binding.key);
          continue;
        }

        instance.connectRPCModule = options?.module;
        instance.interceptors = options?.interceptors;
        instance.limits = options?.limits;
        instance.native = native && { shutdownSignal: shutdown.signal };
        instance.shutdownTimeoutSignal = httpShutdown.signal;
        instance.idleTimeout = this.application.getProjectConfigs().server?.idleTimeout;
        await instance.configure();

        router.route(metadata.path, instance.getRouter());
        configured.add(binding.key);

        if (native) {
          this.collectRoutes({
            routes,
            controllerPath: metadata.path,
            rpcPaths: instance.rpcPaths,
          });
        }

        logger.info('Configured gRPC controller | key: %s | path: %s', binding.key, metadata.path);
      }

      // Re-fetch excluding already configured — picks up dynamically added controllers
      bindings = this.application.findByTag({
        tag: BindingNamespaces.CONTROLLER,
        exclude: configured,
      });
    }

    this.registerApplicationPortShutdown({
      shutdown: httpShutdown,
      timeoutMs: DurationMultipliers.requireMilliseconds({
        duration:
          this.application.getProjectConfigs().server?.shutdownTimeout ??
          ServerShutdown.DEFAULT_TIMEOUT,
        name: 'server.shutdownTimeout',
      }),
    });

    if (native) {
      this.registerNativeListener({ native, routes, shutdown });
    }
  }

  /**
   * `stop()` waits for the requests in flight on the application port, so an RPC still running after `timeoutMs` is
   * aborted. The time counts from the start of the stop, as the cut of its connection does, whatever hooks run
   * meanwhile; the timer alone keeps no process running.
   */
  private registerApplicationPortShutdown(opts: { shutdown: AbortController; timeoutMs: number }) {
    const { shutdown, timeoutMs } = opts;
    const stopping = this.application.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL });

    // The server aborts the signal in a root frame, which this listener runs in.
    stopping.addEventListener(
      'abort',
      () => {
        // A root frame: the `abort` listeners of a handler run inside this call.
        setTimeout(() => {
          return ExecutionFrames.root({
            task: () => {
              return shutdown.abort();
            },
          });
        }, timeoutMs).unref();
      },
      { once: true },
    );
  }

  /** gRPC clients call `/package.Service/Method` with no prefix, so each such path has one owner. */
  private collectRoutes(opts: {
    routes: Map<string, string>;
    controllerPath: string;
    rpcPaths: string[];
  }) {
    const { routes, controllerPath, rpcPaths } = opts;
    const basePath = this.application.getProjectConfigs().path.base;

    for (const rpcPath of rpcPaths) {
      const mounted = `/${basePath}/${controllerPath}${rpcPath}`.replace(/\/+/g, '/');
      const owner = routes.get(rpcPath);

      if (owner) {
        throw getError({
          message: `[GRPCComponent] The native gRPC port serves ${rpcPath} once: two controllers declare it (${owner}, ${mounted})`,
        });
      }

      routes.set(rpcPath, mounted);
    }
  }

  /** The port starts after the HTTP server and stops before it, and before the datasources close. */
  private registerNativeListener(opts: {
    native: IGRPCNativeOptions;
    routes: Map<string, string>;
    shutdown: AbortController;
  }) {
    const { native, routes, shutdown } = opts;
    const idleTimeout = this.application.getProjectConfigs().server?.idleTimeout;
    const listener = new GRPCListenerHelper({
      options: native,
      routes,
      shutdown,
      idleTimeout: idleTimeout ?? GRPCTimeoutGuard.DEFAULT_IDLE_TIMEOUT,
      fetch: (request, env) => {
        return this.application.getServer().fetch(request, env);
      },
    });

    this.application.bind({ key: GRPCBindingKeys.GRPC_NATIVE_LISTENER }).toValue(listener);
    this.application.registerPostStartHook({
      identifier: 'grpc.native.start',
      hook: async () => {
        await listener.start();

        // `stop()` may have run while the port opened, with the hook that closes it already over.
        if (this.application.get({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL }).aborted) {
          await listener.stop();
        }
      },
    });
    // Post-stop hooks run before the server and the datasources close.
    this.application.registerPostStopHook({
      identifier: 'grpc.native.stop',
      hook: () => {
        return listener.stop();
      },
    });
  }
}
