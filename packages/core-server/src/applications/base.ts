import { EnvironmentKeys } from '#src/common/environments';
import { GRPCComponent } from '#src/components/controller/grpc/index';
import { RequestTrackerComponent } from '#src/components/index';
import { serveStatic } from '@hono/bun';
import { ScopeFilter } from '@venizia/ignis-connectors';
import type {
  ISecretHelper,
  ISecretHydrateEntry,
  ISecretRotatable,
  TSecretRegistration,
} from '@venizia/ignis-helpers';
import {
  AppEnvs,
  Environment,
  SecretHelperFactory,
  SecretProviders,
  Timing,
} from '@venizia/ignis-helpers';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { HTTP, Value } from '@venizia/ignis-helpers/common';
import type { ILogger } from '@venizia/ignis-helpers/core';
import { getError, Parser } from '@venizia/ignis-helpers/core';
import { DEFAULT_TEMPORAL_TZ } from '@venizia/ignis-helpers/temporal';
import {
  BindingKey,
  BindingNamespaces,
  BindingScopes,
  BindingValueTypes,
  BootSequence,
  ControllerTransports,
  CoreBindings,
  MetadataRegistry,
} from '@venizia/ignis-kernel';
import type { IBootSequenceStep, IRESTApplication } from '@venizia/ignis-kernel';
import { RequestFrameMiddleware } from '../execution/index.ts';
import { AppErrorMiddleware, EmojiFaviconMiddleware } from '../middlewares/index.ts';
import { ServerBootSteps } from './boot-steps.ts';
import { ServerLoggerStartup } from './common/index.ts';
import { ServerApplication } from './server.ts';

/** Maps a secret bundle to env names: the explicit `keys` mapping when present, otherwise every bundle key under `prefix`. */
const selectSecretEnvKeys = (opts: {
  bundle: Record<string, string>;
  entry: ISecretHydrateEntry;
}): Record<string, string> => {
  const { bundle, entry } = opts;
  const merged: Record<string, string> = {};

  if (!entry.keys) {
    const bundleEntries = Object.entries(bundle);

    for (const [rawKey, value] of bundleEntries) {
      merged[`${entry.prefix ?? ''}${rawKey}`] = value;
    }

    return merged;
  }

  const entryKeysEntries = Object.entries(entry.keys);

  for (const [rawKey, envKey] of entryKeysEntries) {
    const value = bundle[rawKey];

    if (value === undefined) {
      continue;
    }

    merged[envKey] = value;
  }

  return merged;
};

/**
 * The IGNIS server application: a `ServerApplication` that adds secrets hydration, env validation, start-up info and the gRPC controller branch. Extend it to build an application.
 *
 * @example
 * ```typescript
 * import { BaseApplication, type IApplicationInfo } from '@venizia/ignis';
 *
 * class App extends BaseApplication {
 *   getAppInfo(): IApplicationInfo { return { name: 'app', version: '1.0.0', description: 'Demo' }; }
 *   staticConfigure(): void {}
 *   preConfigure(): void {}
 *   postConfigure(): void {}
 *   setupMiddlewares(): void {}
 * }
 * const app = new App({ scope: 'App', config: { host: '0.0.0.0', port: 3000, path: { base: '/api', isStrict: true } } });
 * app.init();
 * await app.start();
 * ```
 */
export abstract class BaseApplication extends ServerApplication implements IRESTApplication {
  protected secretsProvider?: ISecretHelper;
  protected secretsRegistration?: TSecretRegistration;

  protected normalizePath(...segments: string[]): string {
    const joined = segments.join('/').replace(/\/+/g, '/').replace(/\/$/, '');

    return joined || '/';
  }

  /** Adds the gRPC branch the kernel cannot own: `GRPCComponent` needs `AbstractGRPCController`, core-only code that reaches `node:module`. */
  override async registerControllers(): Promise<void> {
    await super.registerControllers();

    await Timing.measure({
      logger: this.logger,
      description: 'Register application gRPC controllers',
      scope: this.registerControllers.name,
      task: async () => {
        const transports = this.configs.transports ?? [ControllerTransports.REST];

        for (const transport of transports) {
          // IPC controllers belong to ARDOR's IPCComponent, so a server has nothing to configure for them.
          if (transport === ControllerTransports.REST || transport === ControllerTransports.IPC) {
            continue;
          }

          if (transport !== ControllerTransports.GRPC) {
            throw getError({
              statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
              message: `[registerControllers] Unsupported transport: '${transport}'`,
            });
          }

          const grpcComponent = new GRPCComponent(this);
          await grpcComponent.configure();
        }

        // Warn if gRPC controllers exist but gRPC transport is not enabled
        if (transports.includes(ControllerTransports.GRPC)) {
          return;
        }

        const allBindings = this.findByTag({ tag: BindingNamespaces.CONTROLLER });

        for (const binding of allBindings) {
          const target = binding.getBindingMeta({ type: BindingValueTypes.CLASS });

          if (!target) {
            continue;
          }

          const metadata = MetadataRegistry.getInstance().controllers.metadata({ target });

          if (metadata?.transport !== ControllerTransports.GRPC) {
            continue;
          }

          this.logger
            .for(this.registerControllers.name)
            .error(
              'gRPC controller "%s" discovered but gRPC transport is not enabled. Add "%s" to transports config.',
              binding.key,
              ControllerTransports.GRPC,
            );
        }
      },
    });
  }

  registerSecrets(): TValueOrPromise<TSecretRegistration> {
    return { provider: SecretProviders.SYSTEM_ENVS };
  }

  /** A failed or empty secret load continues only when `NODE_ENV` names a development environment; unset does not. */
  private isSecretFallbackAllowed(opts: { env: string | undefined }): boolean {
    return opts.env !== undefined && Environment.DEVELOPMENT_ENVS.has(opts.env.toLowerCase());
  }

  /** Stops a provider the boot gives up on, so its renewal timers die with it. A failed shutdown is logged, never thrown. */
  private async shutdownFailedSecretProvider(opts: {
    provider: ISecretHelper | undefined;
    logger: ILogger;
  }): Promise<void> {
    try {
      await opts.provider?.shutdown();
    } catch (error) {
      opts.logger.error('Failed to shut down the secret provider | error: %s', error);
    }
  }

  async hydrateSecrets(): Promise<void> {
    const logger = this.logger.for(this.hydrateSecrets.name);
    const registration = await this.registerSecrets();

    let provider: ISecretHelper | undefined;
    const emptyHydrations: string[] = [];

    try {
      const result = await SecretHelperFactory.create({ ...registration, identifier: 'app' });
      provider = result;
      await provider.configure();

      await this.hydrateSecretEntries({ provider, registration, emptyHydrations, logger });

      const registrationLease = registration.lease ?? [];

      for (const entry of registrationLease) {
        await provider.lease({ path: entry.path, key: entry.key });
      }
    } catch (error) {
      const env = Environment.ambient;

      if (!this.isSecretFallbackAllowed({ env })) {
        // Logged, not attached as `cause`: the logger drops a transport error's request and response, where tokens ride.
        logger.error(
          'Secret provider failed | env: %s | error: %s',
          env || 'NODE_ENV is unset',
          error,
        );
        await this.shutdownFailedSecretProvider({ provider, logger });

        throw getError({
          message: `[hydrateSecrets] Secret provider failed in non-development environment | env: ${env || 'NODE_ENV is unset'}`,
        });
      }

      logger.warn(
        'Secret provider failed; falling back to system-envs | env: %s | error: %s',
        env,
        error,
      );

      await this.shutdownFailedSecretProvider({ provider, logger });

      const result2 = await SecretHelperFactory.create({
        provider: SecretProviders.SYSTEM_ENVS,
        identifier: 'app',
      });
      provider = result2;
    }

    if (!provider) {
      throw getError({ message: '[hydrateSecrets] No secrets provider resolved' });
    }

    if (emptyHydrations.length > 0) {
      const env = Environment.ambient;

      if (!this.isSecretFallbackAllowed({ env })) {
        await this.shutdownFailedSecretProvider({ provider, logger });

        throw getError({
          message: `[hydrateSecrets] Hydrate entries resolved to an empty secret bundle in non-development environment | env: ${env || 'NODE_ENV is unset'} | paths: ${emptyHydrations.join(', ')}`,
        });
      }

      logger.warn(
        'Hydrate entries resolved to an empty secret bundle; continuing in development | env: %s | paths: %s',
        env,
        emptyHydrations.join(', '),
      );
    }

    this.bind<ISecretHelper>({ key: CoreBindings.APPLICATION_CONFIG })
      .toProvider(() => {
        return provider;
      })
      .setScope(BindingScopes.SINGLETON);

    this.registerPostStopHook({
      identifier: 'secrets.shutdown',
      hook: () => {
        return provider.shutdown();
      },
    });
    this.secretsProvider = provider;
    this.secretsRegistration = registration;
  }

  /** Applies each hydrate entry in declaration order; paths that resolve empty while declaring an expectation are collected in `emptyHydrations` rather than failing here. */
  protected async hydrateSecretEntries(opts: {
    provider: ISecretHelper;
    registration: TSecretRegistration;
    emptyHydrations: string[];
    logger: ILogger;
  }): Promise<void> {
    const { provider, registration, emptyHydrations, logger } = opts;

    const registrationHydrate = registration.hydrate ?? [];

    for (const entry of registrationHydrate) {
      const bundle = await provider.getBundle({ path: entry.path });
      const merged = this.mergeSecretsIntoEnv({ bundle, entry });

      if (Object.keys(merged).length > 0) {
        continue;
      }

      if (this.hydrateEntryDeclaresExpectation({ entry })) {
        emptyHydrations.push(entry.path);
        continue;
      }

      logger.warn(
        'Hydrate entry resolved to an empty bundle and declares no expected keys | path: %s',
        entry.path,
      );
    }
  }

  protected mergeSecretsIntoEnv(opts: {
    bundle: Record<string, string>;
    entry: ISecretHydrateEntry;
  }): Record<string, string> {
    const { bundle, entry } = opts;
    const merged = selectSecretEnvKeys({ bundle, entry });

    const mergedEntries = Object.entries(merged);

    for (const [key, value] of mergedEntries) {
      process.env[key] = value;
    }

    AppEnvs.merge({ envs: merged });

    return merged;
  }

  /** A hydrate entry declares an expectation only via explicit `keys` or a non-empty `prefix`; such an entry resolving to zero env values is a misconfiguration boot must not silently absorb. */
  protected hydrateEntryDeclaresExpectation(opts: { entry: ISecretHydrateEntry }): boolean {
    const { entry } = opts;

    if (entry.keys && Object.keys(entry.keys).length > 0) {
      return true;
    }

    return typeof entry.prefix === 'string' && entry.prefix.length > 0;
  }

  async wireSecretRotatables(): Promise<void> {
    const logger = this.logger.for(this.wireSecretRotatables.name);
    const provider = this.secretsProvider;
    const registration = this.secretsRegistration;

    if (!provider || !registration?.lease?.length) {
      return;
    }

    for (const entry of registration.lease) {
      const instance = this.get({
        key: BindingKey.build<ISecretRotatable>({ key: entry.key }),
        isOptional: true,
      });

      if (instance && typeof instance.onSecretRotated === 'function') {
        provider.registerRotatable({ key: entry.key, target: instance });
        logger.info('Wired rotatable | key: %s', entry.key);
        continue;
      }

      logger.debug('Lease key has no rotatable consumer | key: %s', entry.key);
    }
  }

  static(opts: { restPath?: string; folderPath: string }) {
    const { restPath = '*', folderPath } = opts;
    const server = this.getServer();

    server.use(restPath, serveStatic({ root: folderPath }));

    this.logger
      .for(this.static.name)
      .debug(
        'Registered static files | runtime: %s | path: %s | folder: %s',
        this.runtime,
        restPath,
        folderPath,
      );

    return this;
  }

  /**
   * Every value is read HERE, not destructured at module load: an application that loads its
   * `.env` in its own entrypoint does so after this module is imported, and a module-load snapshot
   * would print the defaults for a host that configured everything correctly.
   */
  protected printStartUpInfo(opts: { scope: string }) {
    const { scope } = opts;

    const read = (key: string, fallback: string): string => {
      return Parser.blankToUndefined({ input: process.env[key] }) ?? fallback;
    };

    const divider = '------------------------------------------------------------------------';

    this.logger.for(scope).info(divider);
    this.logger
      .for(scope)
      .info(
        'Starting application... | Name: %s | Env: %s | Runtime: %s',
        read(EnvironmentKeys.APP_ENV_APPLICATION_NAME, 'PNT'),
        Environment.ambient,
        this.runtime,
      );
    this.logger
      .for(scope)
      .info(
        'AllowEmptyEnv: %s | Prefix: %s',
        read('ALLOW_EMPTY_ENV_VALUE', 'true'),
        read('APPLICATION_ENV_PREFIX', 'APP_ENV'),
      );
    this.logger.for(scope).info('RunMode: %s', process.env.RUN_MODE);
    this.logger
      .for(scope)
      .info(
        'Timezone: %s',
        read(EnvironmentKeys.APP_ENV_APPLICATION_TIMEZONE, DEFAULT_TEMPORAL_TZ),
      );
    this.logger
      .for(scope)
      .info('LogPath: %s', read(EnvironmentKeys.APP_ENV_LOGGER_FOLDER_PATH, './'));
    this.logger.for(scope).info(divider);
  }

  /** Swaps in the `ErrorPrettier`-backed formatter - `node:util`, so the kernel cannot build it. */
  protected override buildErrorMiddleware(): AppErrorMiddleware {
    return new AppErrorMiddleware({
      logger: this.logger,
      rootKey: this.configs.error?.rootKey ?? undefined,
    });
  }

  /** Adds what only a listening server has, on top of the kernel's three - which stay in `RESTApplication` so a browser Worker answers with the same envelope. */
  protected override async registerDefaultMiddlewares() {
    await Timing.measure({
      logger: this.logger,
      scope: this.registerDefaultMiddlewares.name,
      description: 'Register default application server handler',
      task: async () => {
        const server = this.getServer();

        // First of all: every request starts in its own frame. Without it, what runs ahead would keep the frame the
        // server was started in, which `Bun.serve` carries into each request.
        server.use(RequestFrameMiddleware.create());
        // A request sent straight to the root router, as a test does, skips the server's middleware.
        this.getRootRouter().use(RequestFrameMiddleware.create());

        await super.registerDefaultMiddlewares();

        // Request-body parsing and the access log; the request id it reads is already installed
        // above (also works around the Bun + Hono body-parsing bug: https://github.com/honojs/middleware/issues/81).
        this.component(RequestTrackerComponent);

        server.use(EmojiFaviconMiddleware.create({ icon: this.configs.favicon ?? '🔥' }));
      },
    });
  }

  /** Lives here rather than on `AbstractApplication` - `AppEnvs` reads `process.env` at module load, so a kernel-pure ancestor cannot carry it; this is the layer that already depends on it. */
  protected validateEnvs() {
    const t = performance.now();
    const envKeys = AppEnvs.keys();

    // Permissive by DEFAULT: a name a host leaves empty is the host's business, and an empty value
    // already falls back to `defaultValue` at read time, so refusing to boot over one fights the
    // reader rather than helping it. Set ALLOW_EMPTY_ENV_VALUE to a false word (see
    // `Parser.toBoolean`) to turn the check on; a value that is no boolean word stops the boot.
    // Read once rather than per key, and a blank value reads as unset, as every other env read does.
    const configured = Parser.blankToUndefined({ input: process.env.ALLOW_EMPTY_ENV_VALUE });
    const allowsEmpty =
      configured === undefined ||
      Parser.toBoolean({ input: configured, name: 'ALLOW_EMPTY_ENV_VALUE' });

    this.logger
      .for(this.initialize.name)
      .info(
        'Envs: %s | START Validating application environments | Empty values: %s',
        envKeys.length,
        allowsEmpty ? 'ALLOWED (default)' : 'REJECTED',
      );

    if (allowsEmpty) {
      this.logger
        .for(this.validateEnvs.name)
        .info(
          'Envs: %s | SKIPPED - set ALLOW_EMPTY_ENV_VALUE=false to reject empty values',
          envKeys.length,
        );

      return;
    }

    for (const argKey of envKeys) {
      const argValue = AppEnvs.get(argKey);

      if (!Value.isEmpty({ value: argValue })) {
        continue;
      }

      throw getError({
        message: `[validateEnvs] Invalid Application Environment! Key: ${argKey} | Value: ${argValue}`,
      });
    }

    this.logger
      .for(this.validateEnvs.name)
      .info(
        'Envs: %s | DONE Validating application environments | Took: %s (ms)',
        envKeys.length,
        performance.now() - t,
      );
  }

  /**
   * Version tripwire, body identical to `RESTApplication.initialize()`: a stale kernel without
   * `getBootSequence()`/`runBootSequence()` throws here before any socket binds.
   */
  override async initialize(): Promise<void> {
    await ServerLoggerStartup.selectDefault();
    await this.runBootSequence({ steps: this.getBootSequence() });
  }

  protected override getBootSequence(): IBootSequenceStep[] {
    const steps: IBootSequenceStep[] = [
      {
        name: ServerBootSteps.PRINT_START_UP_INFO,
        run: () => {
          return this.printStartUpInfo({ scope: this.initialize.name });
        },
      },
      {
        name: ServerBootSteps.VALIDATE_ENVS,
        run: () => {
          return this.validateEnvs();
        },
      },
      {
        name: ServerBootSteps.REGISTER_DEFAULT_MIDDLEWARES,
        run: () => {
          return this.registerDefaultMiddlewares();
        },
      },
      ...super.getBootSequence(),
    ];

    const withHydrate = BootSequence.insertAfter({
      steps,
      target: ServerBootSteps.PRE_CONFIGURE,
      step: {
        name: ServerBootSteps.HYDRATE_SECRETS,
        run: () => {
          return this.hydrateSecrets();
        },
      },
    });

    // Components can contribute datasources, so wire rotatables only after the contributed sweep -
    // a lease key pointing at a component-contributed datasource would otherwise resolve to nothing.
    const withRotatables = BootSequence.insertAfter({
      steps: withHydrate,
      target: ServerBootSteps.REGISTER_CONTRIBUTED_DATA_SOURCES,
      step: {
        name: ServerBootSteps.WIRE_SECRET_ROTATABLES,
        run: () => {
          return this.wireSecretRotatables();
        },
      },
    });

    return [
      ...withRotatables,
      // Last, so a model registered by a component is covered too.
      {
        name: ServerBootSteps.VALIDATE_SCOPE_FILTER_SUPPORT,
        run: () => {
          return this.validateScopeFilterSupport();
        },
      },
    ];
  }

  /**
   * Refuses to start when a model's `settings.access` cannot take effect. Both failures are
   * silent at runtime and opposite: a search-backed model returns too many rows, a context-less one none.
   */
  protected validateScopeFilterSupport(): void {
    ScopeFilter.assertSupported({ logger: this.logger });
  }
}
