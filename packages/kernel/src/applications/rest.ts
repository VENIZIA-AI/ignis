import type { TBindingNamespace } from '@/common/bindings';
import { ArtifactNamespaces, BindingNamespaces, CoreBindings } from '@/common/bindings';
import { ArtifactTypes, BindingScopes, MetadataRegistry } from '@/helpers/inversion';
import { BindingVerifier } from '@venizia/ignis-inversion';
import type { TClass, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { PerformanceUtility, getError, RequestIdGenerator } from '@venizia/ignis-helpers/core';
import type { Env, Hono, MiddlewareHandler, Schema } from 'hono';
import { showRoutes as showApplicationRoutes } from 'hono/dev';
import { methodNotAllowed } from 'hono/method-not-allowed';
import { requestId } from 'hono/request-id';
import { ArtifactBindingKeys } from '../decorators/artifact-keys';
import { RestComponent } from '../controllers/rest/component';
import { ControllerTransports } from '../controllers/common/constants';
import { BaseAppErrorMiddleware } from '../middlewares/app-error/app-error.middleware';
import { notFoundHandler, notFoundLogger } from '../middlewares/not-found/not-found.middleware';
import { AbstractApplication } from './abstract';
import { BodyLimits } from './body-limit';
import { RouterFactories } from './router-factory';
import { CorsUtility } from './cors';
import { ArtifactIndexHelper } from './artifact-index';
import type { IBootSequenceStep } from './boot-sequence';
import { BootSteps } from './boot-sequence';
import type { IApplicationConfigs, IBodyLimitOptions, TArtifactIndexInput } from './common';

/** Adds the Hono router surface on top of `AbstractApplication` - no listening server, so this is the layer a browser Worker or gRPC-only host can extend without pulling in `Bun.serve`. */
export abstract class RestApplication<
  AppEnv extends Env = Env,
  AppSchema extends Schema = {},
  BasePath extends string = '/',
> extends AbstractApplication {
  /** The router, and nothing else. What runtime is underneath and what socket is bound are `ServerApplication`'s to know - a browser Worker has neither, and carrying the union here made `RuntimeModules.detect()` answer `'node'` inside a Worker. */
  protected server: { hono: Hono<AppEnv, AppSchema, BasePath> };

  protected rootRouter: Hono<AppEnv, AppSchema, BasePath>;
  protected readonly requestIdGenerator: RequestIdGenerator;

  /** A copy of the `bodyLimit` the default stack installed, absent until `registerDefaultMiddlewares()` ran. */
  private installedBodyLimit?: { options?: IBodyLimitOptions };

  constructor(opts: { scope: string; config: IApplicationConfigs }) {
    super(opts);

    // A config built from the environment can lose `path.base` at run time; the router would only fail later, inside `route()`, with a message that names nothing.
    if (typeof this.configs.path?.base !== 'string') {
      throw getError({
        message: `[${opts.scope}] configs.path.base must be a string | value: ${String(this.configs.path?.base)} | an empty string mounts the application at the root`,
      });
    }

    // The index signature accepts any key, so a leftover `strictPath` would compile and be ignored.
    if (this.configs.strictPath !== undefined) {
      throw getError({
        message: `[${opts.scope}] configs.strictPath was removed | value: ${String(this.configs.strictPath)} | Use configs.path.isStrict`,
      });
    }

    this.requestIdGenerator = new RequestIdGenerator({ scope: opts.scope });

    const strict = this.configs.path.isStrict ?? true;
    this.server = { hono: this.createRouter({ strict }) };
    this.rootRouter = this.createRouter({ strict });
  }

  /**
   * Builds one of the two routers: a plain `Hono`, or an `OpenAPIHono` once the REST controller layer is
   * loaded. Called from the constructor, so an override must not read its own instance fields.
   */
  protected createRouter(opts: { strict: boolean }): Hono<AppEnv, AppSchema, BasePath> {
    return RouterFactories.create<AppEnv, AppSchema, BasePath>({ strict: opts.strict });
  }

  getRootRouter(): Hono<AppEnv, AppSchema, BasePath> {
    return this.rootRouter;
  }

  getServer(): Hono<AppEnv, AppSchema, BasePath> {
    return this.server.hono;
  }

  protected override registerCoreBindings() {
    super.registerCoreBindings();

    this.bind<typeof this.server>({
      key: CoreBindings.APPLICATION_SERVER,
    }).toProvider((_) => this.server);
    this.bind<typeof this.rootRouter>({
      key: CoreBindings.APPLICATION_ROOT_ROUTER,
    }).toProvider((_) => this.rootRouter);
  }

  /** The correlation id every host stamps - see {@link RequestIdGenerator} for why `crypto.randomUUID` is refused. */
  protected generateRequestId(): string {
    return this.requestIdGenerator.nextId();
  }

  /** The error handler the default stack installs. `@venizia/ignis` overrides it to swap in the `ErrorPrettier`-backed formatter, which reaches `node:util` and so cannot live here. */
  protected buildErrorMiddleware(): BaseAppErrorMiddleware {
    const environment = this.configs.error?.environment;

    return new BaseAppErrorMiddleware({
      logger: this.logger,
      rootKey: this.configs.error?.rootKey ?? undefined,
      // Spread, not `environment: () => environment`: the option's PRESENCE is what claims this host
      // has an ambient environment at all, so an unset config must leave it absent.
      ...(environment === undefined ? {} : { environment: () => environment }),
    });
  }

  /**
   * The three registrations every host needs: request id, error envelope, JSON 404 - without them a
   * thrown `ApplicationError` is a generic 500, a 404 is `text/plain`, and no response carries a request id.
   * Registered before `initialize()`, so an application's own handlers still win.
   */
  protected registerDefaultMiddlewares(): TValueOrPromise<void> {
    const server = this.getServer();

    // First of all, so every response the framework produces on its own - a bodyLimit 413, a body the
    // request spy cannot parse, the error envelope - leaves with the headers a browser needs to read it.
    CorsUtility.registerCors({ server, options: this.configs.middlewares?.cors });

    server.use(requestId({ generator: () => this.generateRequestId() }));

    // Ahead of every middleware a host adds after this one, so none of them buffers a body over it.
    // Unset, every route gets BodyLimits.DEFAULT_MAX_SIZE; a configured bodyLimit replaces it, and `enable: false` removes it.
    const bodyLimitOptions = this.resolveBodyLimit({
      options: this.configs.middlewares?.bodyLimit,
    });
    this.installedBodyLimit = { options: this.toInstalledBodyLimit({ options: bodyLimitOptions }) };

    if (bodyLimitOptions && bodyLimitOptions.enable !== false) {
      const { maxSize, path, onError } = bodyLimitOptions;

      if (typeof maxSize !== 'number' || !Number.isFinite(maxSize) || maxSize < 0) {
        throw getError({
          message: `[registerDefaultMiddlewares] configs.middlewares.bodyLimit.maxSize must be a non-negative number of bytes | value: ${String(maxSize)}`,
        });
      }

      const defaultLimiter = BodyLimits.limiter({ maxSize, onError });

      // A route with its own limit (BodyLimits.route) is held to that one, not to this.
      const limiter: MiddlewareHandler = (context, next) =>
        BodyLimits.hasRouteLimit(context) ? next() : defaultLimiter(context, next);

      if (path) {
        server.use(path, limiter);
      } else {
        server.use(limiter);
      }
    }

    // The 404 is logged here, after the 405 check below had its say: a path another method serves is one 405 line, not a 404 and a 405.
    server.use(notFoundLogger({ logger: this.logger }));

    // A known path called with another method answers 405 and Allow, not 404. It wraps every route
    // registered later; the error handler renders the thrown error as the JSON envelope of every other framework error.
    server.use(
      methodNotAllowed({
        app: server,
        onMethodNotAllowed: (context, methods) => {
          context.header('Allow', methods.join(', '));

          throw getError({
            statusCode: HTTP.ResultCodes.RS_4.MethodNotAllowed,
            message: `Method ${context.req.method} is not allowed for ${context.req.path}`,
          });
        },
      }),
    );

    server.onError(this.buildErrorMiddleware().value());
    server.notFound(notFoundHandler());
  }

  /** The configured `bodyLimit`, or the default one when none is configured. */
  private resolveBodyLimit(opts: { options?: IBodyLimitOptions }): IBodyLimitOptions {
    return opts.options ?? { maxSize: BodyLimits.DEFAULT_MAX_SIZE };
  }

  /** What a `bodyLimit` config installs: nothing when absent or disabled, else a copy, so a later in-place edit shows. */
  private toInstalledBodyLimit(opts: {
    options?: IBodyLimitOptions;
  }): IBodyLimitOptions | undefined {
    const { options } = opts;

    if (!options || options.enable === false) {
      return undefined;
    }

    return { ...options };
  }

  private isSameBodyLimit(opts: { left?: IBodyLimitOptions; right?: IBodyLimitOptions }): boolean {
    const { left, right } = opts;

    if (!left || !right) {
      return left === right;
    }

    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);

    for (const key of keys) {
      if (!Object.is(left[key], right[key])) {
        return false;
      }
    }

    return true;
  }

  /**
   * `configs.middlewares` is read by `registerDefaultMiddlewares()`, which runs before `staticConfigure()`.
   * A limit assigned in a boot hook would read back as configured while every request ran unlimited.
   */
  private assertBodyLimitUnchanged(opts: { step: string }): void {
    if (!this.installedBodyLimit) {
      return;
    }

    const installed = this.installedBodyLimit.options;
    const current = this.toInstalledBodyLimit({
      options: this.resolveBodyLimit({ options: this.configs.middlewares?.bodyLimit }),
    });

    if (this.isSameBodyLimit({ left: installed, right: current })) {
      return;
    }

    throw getError({
      message: `[${opts.step}] configs.middlewares.bodyLimit changed after registerDefaultMiddlewares() installed it | installed maxSize: ${installed?.maxSize ?? 'none'} | now maxSize: ${current?.maxSize ?? 'none'} | Pass it through the constructor config: new Application({ config: { middlewares: { bodyLimit } } })`,
    });
  }

  /**
   * The artifact order, stated once: datasources before the repositories that auto-resolve them,
   * components before the controllers they may contribute. `BaseApplication` splices its server-only
   * steps around these by name instead of rewriting the list.
   */
  protected getBootSequence(): IBootSequenceStep[] {
    return [
      {
        name: BootSteps.STATIC_CONFIGURE,
        run: async () => {
          // Declared `void`, but an override may be async; the step has always waited on it.
          await Promise.resolve(this.staticConfigure());
          this.assertBodyLimitUnchanged({ step: BootSteps.STATIC_CONFIGURE });
        },
      },
      { name: BootSteps.REGISTER_ARTIFACTS, run: () => this.registerConfiguredArtifacts() },
      {
        name: BootSteps.PRE_CONFIGURE,
        run: async () => {
          await this.runApplicationHook({
            name: BootSteps.PRE_CONFIGURE,
            hook: () => this.preConfigure(),
          });
          this.assertBodyLimitUnchanged({ step: BootSteps.PRE_CONFIGURE });
        },
      },
      {
        name: BootSteps.REGISTER_CONFIGURATIONS,
        run: () => this.registerConfigurations(),
      },
      { name: BootSteps.REGISTER_DATA_SOURCES, run: () => this.registerDataSources() },
      { name: BootSteps.REGISTER_COMPONENTS, run: () => this.registerComponents() },
      {
        name: BootSteps.REGISTER_CONTRIBUTED_DATA_SOURCES,
        run: () => this.registerContributedDataSources(),
      },
      { name: BootSteps.REGISTER_CONTROLLERS, run: () => this.registerControllers() },
      {
        name: BootSteps.POST_CONFIGURE,
        run: () =>
          this.runApplicationHook({
            name: BootSteps.POST_CONFIGURE,
            hook: () => this.postConfigure(),
          }),
      },
      { name: BootSteps.VERIFY_BINDINGS, run: () => this.verifyBindings() },
    ];
  }

  async initialize(): Promise<void> {
    await this.runBootSequence({ steps: this.getBootSequence() });
  }

  /**
   * Bound keys carrying one of `tags` that nothing has resolved since the counts were last reset.
   * The counter answers "who was read", never "who is dead" - an unread binding may be an
   * allow-list entry or a technical floor, and only the application can tell those apart.
   *
   * Counting is off by default. Call `startResolutionCounting()` after `initialize()` and run the
   * traffic that exercises the application, then read this.
   */
  getUnresolvedBindings(opts?: { tags?: string[] }): string[] {
    if (!this.hasStartedResolutionCounting) {
      throw getError({
        message: `[${this.getUnresolvedBindings.name}] Resolution counting never started | Call startResolutionCounting() after initialize(), run the traffic that exercises the application, then read this - without it every binding would be reported unresolved`,
      });
    }

    const tags = opts?.tags ?? [BindingNamespaces.SERVICE, BindingNamespaces.REPOSITORY];
    const counts = this.getResolutionCounts();
    const unresolved: string[] = [];

    for (const tag of tags) {
      const bindings = this.findByTag({ tag });

      for (const binding of bindings) {
        if (counts.has(binding.key)) {
          continue;
        }

        unresolved.push(binding.key);
      }
    }

    return unresolved;
  }

  /** `bootChecks.binding.doVerify`: resolve every service and repository once, collect every failure, throw once with the whole list - a made-up `@inject` key or a dependency a `when` excluded then fails the boot, not the first request. */
  protected verifyBindings(): void {
    if (!this.configs.bootChecks?.binding?.doVerify) {
      return;
    }

    const logger = this.logger.for(this.verifyBindings.name);
    const { verified } = BindingVerifier.assertResolve({
      container: this,
      namespaces: [BindingNamespaces.SERVICE, BindingNamespaces.REPOSITORY],
      scope: this.verifyBindings.name,
    });

    logger.info('Every service and repository binding resolves | verified: %d', verified.length);
  }

  /** One measured log line per step, and a failure names its step before rethrowing, so a hung or failed boot is attributable without reading the sequence. */
  protected async runBootSequence(opts: { steps: IBootSequenceStep[] }): Promise<void> {
    const { steps } = opts;
    const logger = this.logger.for(this.initialize.name);
    const t = performance.now();

    const stepsEntries = steps.entries();

    for (const [index, step] of stepsEntries) {
      try {
        await PerformanceUtility.executeWithMeasure({
          logger: this.logger,
          scope: this.initialize.name,
          description: `Boot step ${index + 1}/${steps.length} ${step.name}`,
          task: () => step.run(),
        });
      } catch (error) {
        logger.error(
          'Boot step failed | step: %s (%d/%d) | error: %s',
          step.name,
          index + 1,
          steps.length,
          error,
        );
        throw error;
      }
    }

    logger.info(
      'Boot sequence complete | %d step(s) | Took: %s (ms) | %s',
      steps.length,
      performance.now() - t,
      steps.map((step) => step.name).join(' -> '),
    );
  }

  protected inspectRoutes() {
    const t = performance.now();
    const shouldShowRoutes = this.configs?.debug?.shouldShowRoutes ?? false;

    if (!shouldShowRoutes) {
      return;
    }

    this.logger.for(this.inspectRoutes.name).info('START | Inspect all application route(s)');
    showApplicationRoutes(this.getServer());
    this.logger
      .for(this.inspectRoutes.name)
      .info('DONE | Inspect all application route(s) | Took: %s (ms)', performance.now() - t);
  }

  /** REST only - the kernel has no gRPC (it reaches `node:module`). `BaseApplication` adds the gRPC branch on top. */
  async registerControllers(): Promise<void> {
    await PerformanceUtility.executeWithMeasure({
      logger: this.logger,
      description: 'Register application REST controllers',
      scope: this.registerControllers.name,
      task: async () => {
        const transports = this.configs.transports ?? [ControllerTransports.REST];

        if (!transports.includes(ControllerTransports.REST)) {
          return;
        }

        const restComponent = new RestComponent(this);
        await restComponent.configure();
      },
    });
  }

  /** The boot step body behind `configs.artifacts`, also callable by hand: registers every kind in dependency order across the given indexes. */
  async registerArtifacts(index: TArtifactIndexInput): Promise<void> {
    const resolved = await ArtifactIndexHelper.getInstance().resolve({
      input: index,
      application: this,
    });

    const registry = MetadataRegistry.getInstance();
    const categories: Array<[ReadonlyArray<TClass<unknown>>, TBindingNamespace]> = [
      [resolved.configurations, BindingNamespaces.CONFIGURATION],
      [resolved.dataSources, BindingNamespaces.DATASOURCE],
      [resolved.components, BindingNamespaces.COMPONENT],
      [resolved.repositories, BindingNamespaces.REPOSITORY],
      [resolved.services, BindingNamespaces.SERVICE],
      [resolved.controllers, BindingNamespaces.CONTROLLER],
    ];
    // An application's own types: each needs its definition loaded, or the class has no namespace and no default scope.
    const custom = Object.entries(resolved.custom).flatMap(([type, targets]) => {
      const definition = ArtifactTypes.definitionOf({ type });

      if (!definition) {
        throw getError({
          message: `[registerArtifacts] '${targets[0]?.name ?? type}' is listed under the artifact type '${type}', which is not defined | Import the module that calls ArtifactTypes.define({ type: '${type}', ... }) before the application boots`,
        });
      }

      return targets.map((target) => ({ target, definition }));
    });
    const collisions = ArtifactBindingKeys.findDerivedCollisions({
      entries: [
        ...categories.flatMap(([targets, namespace]) =>
          targets.map((target) => ({
            target,
            namespace,
            binding: registry.artifacts.get({ target })?.binding,
          })),
        ),
        ...custom.map(({ target, definition }) => ({
          target,
          namespace: definition.namespace,
          binding: registry.artifacts.get({ target })?.binding,
        })),
      ],
    });

    for (const key of collisions) {
      const message = ArtifactBindingKeys.describeCollision({ key, caller: 'registerArtifacts' });

      if (!this.configs.bootChecks?.allowDerivedKeyCollision) {
        throw getError({ message });
      }

      this.logger.warn('%s', message);
    }

    for (const target of resolved.configurations) {
      this.configuration(target);
      this.bindProvidedKeys({ target });
    }

    for (const target of resolved.dataSources) {
      this.dataSource(target);
    }

    for (const target of resolved.components) {
      this.component(target);
      this.bindProvidedKeys({ target });
    }

    for (const target of resolved.repositories) {
      this.repository(target);
    }

    for (const target of resolved.services) {
      this.service(target);
    }

    for (const { target, definition } of custom) {
      this.registerArtifact({
        target,
        namespace: definition.namespace,
        defaultScope: definition.scope,
        caller: definition.type,
      });
    }

    for (const target of resolved.controllers) {
      this.controller(target);
    }
  }

  /** Registers every class a stereotype decorated, with no `configs.artifacts` entry anywhere. `when` and `order` apply exactly as they do to a declared index - which is how one process running several applications keeps them apart. */
  async registerDiscoveredArtifacts(): Promise<void> {
    await this.registerArtifacts(ArtifactIndexHelper.getInstance().buildDiscoveredIndex());
  }

  /**
   * The artifact boot step. `configs.discoverArtifacts` adds every decorated class in the import
   * graph; `configs.artifacts` adds exactly what it lists. Both together register the union.
   *
   * An absent `artifacts` still registers nothing. Reading it as "register everything" would change
   * what an existing application boots with, silently, and the failure would surface as ten times
   * the bindings rather than as an error.
   */
  protected async registerConfiguredArtifacts(): Promise<void> {
    const inputs: TArtifactIndexInput[] = [];

    if (this.configs.discoverArtifacts) {
      inputs.push(ArtifactIndexHelper.getInstance().buildDiscoveredIndex());
    }

    if (this.configs.artifacts) {
      inputs.push(this.configs.artifacts);
    }

    if (inputs.length === 0) {
      return;
    }

    await this.registerArtifacts(inputs);
  }

  /** Each `@provide` method becomes a lazy provider: the component is resolved (SINGLETON) and the method called on first `get`, so a provided value may depend on datasources or secrets that do not exist yet at registration time. */
  private bindProvidedKeys(opts: { target: TClass<unknown> }): void {
    const { target } = opts;
    const registry = MetadataRegistry.getInstance();
    const provides = registry.artifacts.provides({ target });

    if (provides.length === 0) {
      return;
    }

    const declared = registry.artifacts.get({ target });
    const defaultNamespace = declared?.type
      ? ArtifactNamespaces.resolve({ type: declared.type })
      : BindingNamespaces.COMPONENT;
    // The key the registration actually bound - a call-site override included.
    const componentKey =
      registry.getBindingKey({ target }) ??
      ArtifactBindingKeys.resolve({
        target,
        namespace: defaultNamespace,
        binding: declared?.binding,
      }).key;

    for (const entry of provides) {
      this.bind({ key: entry.key })
        .toProvider((container) => {
          const instance = container.get<Record<string | symbol, () => unknown>>({
            key: componentKey,
          });

          return instance[entry.methodName]();
        })
        .setScope(entry.scope ?? BindingScopes.SINGLETON);
    }
  }
}
