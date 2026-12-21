import type { TBindingNamespace } from '#src/common/bindings';
import { ArtifactNamespaces, BindingNamespaces } from '#src/common/bindings';
import type { BaseComponent } from '#src/components/base';
import type { BaseConfiguration } from '#src/configurations/base';
import type { IDataSource, IDataSourceOpening } from '#src/datasources/index';
import { DataSourceCloseDefaults, DataSourceOpenModes } from '#src/datasources/index';
import { OPENING_HANDLES } from '#src/datasources/opening-handles';
import { ArtifactBindingKey } from '#src/decorators/artifact-keys';
import { ArtifactTypes } from '#src/helpers/inversion/common/constants';
import { Container } from '#src/helpers/inversion/container';
import { MetadataRegistry } from '#src/helpers/inversion/registry';
import type { TMixinOpts, TOptionsOf } from '#src/mixins/common/options';
import type { IBaseRepository } from '#src/repositories/common/types/base-repository';
import type { IService } from '#src/services/common/types';
import type {
  IConfigurable,
  IDuration,
  TClass,
  TValueOrPromise,
} from '@venizia/ignis-helpers/common';
import { DurationMultipliers, DurationUnits } from '@venizia/ignis-helpers/common';
import { Execution, getError, Timing } from '@venizia/ignis-helpers/core';
import type { Binding, TBindingKey, TBindingScope } from '@venizia/ignis-inversion';
import { BindingScopes } from '@venizia/ignis-inversion';
import { ArtifactIndexHelper } from './artifact-index.ts';
import type { TArtifactIndexInput } from './common/types/artifacts.ts';

/** The longest delay a timer takes: a larger one fires at once. The same limit `Execution.withTimeout` enforces. */
const MAX_TIMER_MS = 2_147_483_647;

interface IRegisterDynamicBindingsOptions<T extends IConfigurable = IConfigurable> {
  namespace: TBindingNamespace;

  onBeforeConfigure?: (opts: { binding: Binding<T> }) => Promise<void>;
  onAfterConfigure?: (opts: { binding: Binding<T>; instance: T }) => Promise<void>;
}

/**
 * Runtime checks that narrow a bound instance to the members the boot calls on it. Positional: a type predicate narrows
 * its own parameter.
 */
class BootTargets {
  private static isObjectLike(value: unknown): value is object {
    return (typeof value === 'object' && value !== null) || typeof value === 'function';
  }

  /** Has `isOpenDeferred()`, so the boot can ask whether its open waits for the first use. */
  static canDeferOpen(
    value: unknown,
  ): value is Pick<IDataSource, 'deferOpen'> & Required<Pick<IDataSource, 'isOpenDeferred'>> {
    return (
      BootTargets.isObjectLike(value) &&
      'isOpenDeferred' in value &&
      typeof value.isOpenDeferred === 'function'
    );
  }

  /** Has `configure()`; a datasource's takes the opening handles in its second argument. */
  static isConfigurable(value: unknown): value is Pick<IDataSource, 'configure'> {
    return (
      BootTargets.isObjectLike(value) &&
      'configure' in value &&
      typeof value.configure === 'function'
    );
  }

  /** Carries the opening handles every datasource root defines. */
  static hasOpeningHandles(
    value: unknown,
  ): value is { [OPENING_HANDLES]: () => IDataSourceOpening } {
    return (
      BootTargets.isObjectLike(value) &&
      OPENING_HANDLES in value &&
      typeof value[OPENING_HANDLES] === 'function'
    );
  }
}

/** What the registration flow reads: the generated indexes, discovery, the boot checks and the datasource close timeout. */
export interface IArtifactApplicationConfigs {
  /** Generated indexes to register before `preConfigure` - one, or an array composed from several packages. */
  artifacts?: TArtifactIndexInput;

  /**
   * Registers every class a stereotype decorated, so an application lists none of its own. An absent
   * `artifacts` keeps meaning "register nothing", never "register everything". Both together
   * register the union, de-duplicated - which is how an application discovers its own classes and
   * still composes a library index.
   *
   * @default false
   */
  discoverArtifacts?: boolean;

  /** Boot-time checks. Without `binding`, nothing is verified, and hand registration and same-key override stay allowed. */
  bootChecks?: {
    binding?: {
      doVerify: boolean;
      allowManual: boolean;

      /** @default true */
      allowOverride: boolean;
    };

    /**
     * Two different classes deriving one binding key from their class name fail registration: in a
     * minified build the second would silently replace the first. A development setup that
     * re-registers after a hot reload re-evaluates modules, which looks the same; `true` there turns
     * the failure into a warning.
     */
    allowDerivedKeyCollision?: boolean;

    /**
     * For a development setup that re-evaluates modules (hot reload). A class declared again with the
     * same name and the same source, on the same key, registers again even with `allowOverride: false`;
     * and two different classes that end on one key throw when at least one of them pinned it - a
     * subclass pinning its parent's key is the override pattern and passes (and so does its parent registering
     * again). A class edited between two evaluations has new source text, so on a pinned key it is refused as a
     * different class. Off, behaviour is unchanged.
     *
     * @default false
     */
    allowHotReload?: boolean;
  };

  /**
   * How long `stop()` waits for one datasource's `close()` before it logs and moves on; a `value` of `0`
   * waits without limit.
   *
   * @default { value: 10, unit: DurationUnits.SECOND }
   */
  dataSourceCloseTimeout?: IDuration;

  /** Renamed `dataSourceCloseTimeout`: the old key is refused at compile time only. */
  dataSourceCloseTimeoutMs?: never;
}

/**
 * The registration flow of an application, with no router and no Hono: `component`, `configuration`,
 * `controller`, `service`, `repository` and `dataSource` bind a class under a derived or pinned key, and
 * the same-key guard runs on every one. `RESTApplication` inherits it; a browser host extends it directly.
 */
export abstract class ArtifactApplication extends Container {
  protected configs: IArtifactApplicationConfigs;
  protected artifactOptions = new Map<string, object>();
  private registeredBindings: Record<string, Set<TBindingKey>> = {};

  /** `dataSourceCloseTimeout` checked once at construction, in milliseconds, so `stop()` never throws for a bad value. */
  protected readonly resolvedDataSourceCloseTimeout: IDuration;

  constructor(opts: { scope: string; config?: IArtifactApplicationConfigs }) {
    super({ scope: opts.scope });

    this.configs = Object.assign({}, opts.config);
    this.resolvedDataSourceCloseTimeout = {
      value: DurationMultipliers.requireMilliseconds({
        duration: this.configs.dataSourceCloseTimeout ?? DataSourceCloseDefaults.TIMEOUT,
        name: 'configs.dataSourceCloseTimeout',
      }),
      unit: DurationUnits.MILLISECOND,
    };
  }

  /** The scope a registration takes when its class names none: a service and a repository are TRANSIENT, every other kind SINGLETON. Override it once to change a whole host (a React hook resolves on every render). */
  protected getDefaultScope(opts: { namespace: TBindingNamespace }): TBindingScope {
    const { namespace } = opts;

    return namespace === BindingNamespaces.SERVICE || namespace === BindingNamespaces.REPOSITORY
      ? BindingScopes.TRANSIENT
      : BindingScopes.SINGLETON;
  }

  /** The application hook currently running, so `registerArtifact` can tell a hand registration inside `preConfigure`/`postConfigure` from one the index step made. */
  protected runningApplicationHook: string | undefined;

  protected async runApplicationHook(opts: {
    name: string;
    hook: () => TValueOrPromise<void>;
  }): Promise<void> {
    this.runningApplicationHook = opts.name;

    try {
      await opts.hook();
    } finally {
      this.runningApplicationHook = undefined;
    }
  }

  /**
   * The class that last took each key, kept only under `bootChecks.allowHotReload`: a `Binding` does not
   * expose its class, and the registry maps a class to its key, not the other way.
   */
  private hotReloadOwners = new Map<string, { target: Function; isPinned: boolean }>();

  /**
   * `bootChecks.allowHotReload`: answers whether this registration re-declares what already holds the
   * key (same name and same source text, the shape a re-evaluated module has), and throws when two
   * different classes end on one key and at least one pinned it. A subclass of the owner is the override
   * pattern and passes, and so does the parent registering again after its child took the key. An edited class (same
   * name, new source text) on a pinned key is refused: the source text is how a reload is told from a collision.
   */
  private trackHotReload(opts: {
    key: TBindingKey;
    target: Function;
    isPinned: boolean;
    caller: string;
  }): { isSameDeclaration: boolean; isKept: boolean } {
    const { key, target, isPinned, caller } = opts;
    const owner = this.hotReloadOwners.get(key);

    if (!owner || owner.target === target) {
      this.hotReloadOwners.set(key, { target, isPinned });

      return { isSameDeclaration: owner !== undefined, isKept: false };
    }

    const isSameDeclaration = (pair: { left: Function; right: Function }) => {
      return pair.left.name === pair.right.name && String(pair.left) === String(pair.right);
    };

    const extendsDeclaration = (pair: { subclass: Function; base: Function }) => {
      let ancestor: unknown = Object.getPrototypeOf(pair.subclass);

      while (typeof ancestor === 'function' && ancestor !== Function.prototype) {
        if (ancestor === pair.base || isSameDeclaration({ left: ancestor, right: pair.base })) {
          return true;
        }

        ancestor = Object.getPrototypeOf(ancestor);
      }

      return false;
    };

    if (isSameDeclaration({ left: owner.target, right: target })) {
      this.hotReloadOwners.set(key, { target, isPinned });

      return { isSameDeclaration: true, isKept: false };
    }

    // The parent arriving after its child took the key: the child stays the owner and stays bound.
    if (extendsDeclaration({ subclass: owner.target, base: target })) {
      return { isSameDeclaration: false, isKept: true };
    }

    const isOverride = extendsDeclaration({ subclass: target, base: owner.target });

    if ((isPinned || owner.isPinned) && !isOverride) {
      throw getError({
        message: `[${caller}] '${target.name}' and '${owner.target.name}' both end on '${key}', and at least one of them pins it | Two different classes must not share a pinned binding key; a subclass may pin its parent's key to override it`,
      });
    }

    this.hotReloadOwners.set(key, { target, isPinned });

    return { isSameDeclaration: false, isKept: false };
  }

  /** The same-key guard behind every artifact registration (`component`/`controller`/`service`/`repository`/`dataSource`). `allowOverride` defaults true to match `bind()`'s overwrite behavior; `allowOverride: false` on one registration, or `bootChecks.binding.allowOverride: false` for the whole application, opts into strict mode. */
  protected assertNoBindingCollision(opts: {
    key: TBindingKey;
    allowOverride?: boolean;
    caller: string;
  }): void {
    const { key, caller } = opts;
    const allowOverride =
      opts.allowOverride ?? this.configs.bootChecks?.binding?.allowOverride ?? true;

    if (allowOverride || !this.isBound({ key })) {
      return;
    }

    const reason =
      opts.allowOverride === false
        ? `'allowOverride: false' was set and this key collides with an existing binding | Use a distinct 'opts.binding' key, or drop 'allowOverride: false' if overriding is intentional`
        : `'bootChecks.binding.allowOverride' is false and this key collides with an existing binding | Use a distinct 'opts.binding' key, or set 'allowOverride: true' on this registration if overriding is intentional`;

    throw getError({
      message: `[${caller}] Binding key already registered: '${key}' | ${reason}`,
    });
  }

  /** Resolution order for every registration: explicit `opts` > the class's `@injectable` defaults > the derived key and the kind's default scope. `order` and `when` are `registerArtifacts`' concern, not this one. */
  protected registerArtifact<Base>(opts: {
    target: TClass<Base>;
    namespace: TBindingNamespace;
    defaultScope: TBindingScope;
    caller: string;
    opts?: TMixinOpts;
  }): Binding<Base> {
    const { target, namespace, defaultScope, caller } = opts;
    const declared = MetadataRegistry.getInstance().artifacts.get({ target });

    if (
      this.runningApplicationHook &&
      this.configs.artifacts &&
      this.configs.bootChecks?.binding?.allowManual === false
    ) {
      throw getError({
        message: `[${caller}] '${target.name}' is registered by hand inside ${this.runningApplicationHook}() while 'configs.artifacts' is set and 'bootChecks.binding.allowManual' is false | Move the class into the generated index (or an explicit entry of 'configs.artifacts'), or allow manual registration`,
      });
    }

    const pinned = opts.opts?.binding ?? declared?.binding;
    BindingNamespaces.assertArtifactNamespace({
      namespace: pinned?.namespace ?? namespace,
      artifact: target.name,
      caller,
    });

    const { key } = ArtifactBindingKey.resolve({ target, namespace, binding: pinned });

    const hotReload = this.configs.bootChecks?.allowHotReload
      ? this.trackHotReload({ key, target, isPinned: pinned !== undefined, caller })
      : { isSameDeclaration: false, isKept: false };
    const kept = hotReload.isKept ? this.getBinding<Base>({ key }) : undefined;

    if (kept) {
      return kept;
    }

    // What `@inject({ target })` reads back. Only here knows the call site's `binding`, and a
    // class registered by hand has no stereotype metadata to derive one from.
    MetadataRegistry.getInstance().setBindingKey({ target, key });

    if (opts.opts?.options !== undefined) {
      this.artifactOptions.set(key, opts.opts.options);
    }

    this.assertNoBindingCollision({
      key,
      allowOverride: hotReload.isSameDeclaration
        ? true
        : (opts.opts?.allowOverride ?? declared?.allowOverride),
      caller,
    });

    return this.bind<Base>({ key })
      .toClass(target)
      .setScope(declared?.scope ?? defaultScope);
  }

  /** The options are checked against the ones a `BaseConfiguration` subclass declares. */
  configuration<Base extends BaseConfiguration<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options>,
  ): Binding<Base>;
  /** A plain class: no options, because nothing declares their type. */
  configuration<Base>(target: TClass<Base>, opts?: TMixinOpts<never>): Binding<Base>;
  configuration<Base>(target: TClass<Base>, opts?: TMixinOpts<object>): Binding<Base> {
    // Any other stereotype (a `@service()` class) would be bound here and lose its own binding key.
    const declared = MetadataRegistry.getInstance().artifacts.get({ target });
    const isConfiguration = declared?.type === ArtifactTypes.CONFIGURATION;

    if (!isConfiguration && !BootTargets.isConfigurable(target.prototype)) {
      throw getError({
        message: `[configuration] '${target.name}' is not a configuration | Decorate it with @configuration(), give it a configure(), or remove it from the list`,
      });
    }

    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.CONFIGURATION,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.CONFIGURATION }),
      caller: this.configuration.name,
      opts,
    });
  }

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
  component<Base extends BaseComponent<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options>,
  ): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.COMPONENT,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.COMPONENT }),
      caller: this.component.name,
      opts,
    });
  }

  /** SINGLETON like `component()`: `RESTComponent` mounts the one instance it resolves, so a second resolution must be that instance, not an unmounted twin. */
  controller<Base>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.CONTROLLER,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.CONTROLLER }),
      caller: this.controller.name,
      opts,
    });
  }

  service<Base extends IService>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.SERVICE,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.SERVICE }),
      caller: this.service.name,
      opts,
    });
  }

  repository<Base extends IBaseRepository>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.REPOSITORY,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.REPOSITORY }),
      caller: this.repository.name,
      opts,
    });
  }

  dataSource<Base extends IDataSource>(
    target: TClass<Base>,
    opts?: TMixinOpts<TOptionsOf<Base>>,
  ): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.DATASOURCE,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.DATASOURCE }),
      caller: this.dataSource.name,
      opts,
    });
  }

  /**
   * `configured` is the drain's state, mutated in place: a fresh `Set` gives a one-shot complete
   * drain (`RESTComponent`); `registerDynamicBindings` passes its persistent per-namespace `Set`,
   * which is why a second sweep touches only what the first one missed.
   */
  async drainByTag<T>(opts: {
    tag: string;
    configured: Set<string>;
    onEach: (opts: { binding: Binding<T> }) => Promise<void>;
  }): Promise<void> {
    const { tag, configured, onEach } = opts;

    // A whole batch is drained before re-scanning: the re-scan exists only to pick up bindings a
    // `configure()` added, and asking after every single item makes boot N+1 full scans of the
    // binding map - 3.5ms at 200 controllers, against 0.04ms for this shape.
    let bindings = this.findByTag<T>({ tag, exclude: configured });

    while (bindings.length > 0) {
      for (const binding of bindings) {
        // Within a batch a nested `configure()` may already have taken this one.
        if (configured.has(binding.key)) {
          continue;
        }

        await onEach({ binding });
        configured.add(binding.key);
      }

      // Re-fetch excluding already configured - picks up dynamically added bindings
      bindings = this.findByTag<T>({ tag, exclude: configured });
    }
  }

  protected async registerDynamicBindings<T extends IConfigurable = IConfigurable>(
    opts: IRegisterDynamicBindingsOptions<T>,
  ): Promise<void> {
    const logger = this.logger.for(this.registerDynamicBindings.name);
    const { namespace, onBeforeConfigure, onAfterConfigure } = opts;

    if (!this.registeredBindings[namespace]) {
      this.registeredBindings[namespace] = new Set<TBindingKey>();
    }

    const configured = this.registeredBindings[namespace];

    await this.drainByTag<T>({
      tag: namespace,
      configured,
      onEach: async ({ binding }) => {
        if (onBeforeConfigure) {
          await onBeforeConfigure({ binding });
        }

        const instance = this.get<T>({ key: binding.key, isOptional: false });

        if (!instance) {
          logger.debug('No binding instance | namespace: %s | key: %s', namespace, binding.key);

          return;
        }

        // A family on `DataSourceRoot` does not read `@datasource` metadata, so the boot reads the declaration itself: `first-use` on a family that cannot honour it is refused by `deferOpen`, never ignored.
        const isDeclaredDeferred =
          namespace === BindingNamespaces.DATASOURCE &&
          MetadataRegistry.getInstance().datasources.metadata({ target: instance.constructor })
            ?.open?.on === DataSourceOpenModes.FIRST_USE;

        if (
          namespace === BindingNamespaces.DATASOURCE &&
          BootTargets.canDeferOpen(instance) &&
          (instance.isOpenDeferred() === true || isDeclaredDeferred)
        ) {
          // Opens at the first call that needs it; the application starts, and listens, without it.
          instance.deferOpen?.({ options: this.artifactOptions.get(binding.key) });
          logger.info('Datasource opens on first use | key: %s', binding.key);
        } else if (BootTargets.isConfigurable(instance)) {
          const options = this.artifactOptions.get(binding.key);
          // A datasource also gets the handles of its open (the same body works at start and on first use).
          const opening =
            namespace === BindingNamespaces.DATASOURCE && BootTargets.hasOpeningHandles(instance)
              ? instance[OPENING_HANDLES]()
              : undefined;

          await instance.configure(options, opening);
        }

        // Marked before the after-hook runs, so the hook sees its own binding as configured.
        configured.add(binding.key);

        if (onAfterConfigure) {
          await onAfterConfigure({ binding, instance });
        }
      },
    });
  }

  async registerConfigurations(): Promise<void> {
    await Timing.measure({
      logger: this.logger,
      scope: this.registerConfigurations.name,
      description: 'Register application configurations',
      task: async () => {
        await this.registerDynamicBindings({ namespace: BindingNamespaces.CONFIGURATION });
      },
    });
  }

  async registerComponents(): Promise<void> {
    await Timing.measure({
      logger: this.logger,
      scope: this.registerComponents.name,
      description: 'Register application components',
      task: async () => {
        await this.registerDynamicBindings({ namespace: BindingNamespaces.COMPONENT });
      },
    });
  }

  /**
   * Second DATASOURCE sweep, for datasources components contributed at any depth. Calls
   * `registerDynamicBindings` directly: `this.registerDataSources()` is polymorphic and an override
   * would run twice. Runs after every component, so a component a datasource registers is never configured.
   */
  async registerContributedDataSources(): Promise<void> {
    await Timing.measure({
      logger: this.logger,
      scope: this.registerContributedDataSources.name,
      description: 'Register application contributed data sources',
      task: async () => {
        await this.registerDynamicBindings({ namespace: BindingNamespaces.DATASOURCE });
      },
    });
  }

  async registerDataSources(): Promise<void> {
    await Timing.measure({
      logger: this.logger,
      scope: this.registerDataSources.name,
      description: 'Register application data sources',
      task: async () => {
        await this.registerDynamicBindings({ namespace: BindingNamespaces.DATASOURCE });
      },
    });
  }

  /**
   * Closes every datasource the boot configured, so a stopped application holds no pool, socket or
   * WASM instance. A failure, or a `close()` still pending after `dataSourceCloseTimeout`, is logged
   * and never stops the rest. A datasource configured by hand is closed by whoever configured it.
   */
  protected async closeDataSources(): Promise<void> {
    const keys = this.registeredBindings[BindingNamespaces.DATASOURCE] ?? new Set<TBindingKey>();
    const timeoutMs = this.resolvedDataSourceCloseTimeout.value;
    const logger = this.logger.for(this.closeDataSources.name);

    for (const key of keys) {
      const timeoutMessage = `[closeDataSources] Timed out after ${timeoutMs}ms | key: ${String(key)}`;

      try {
        const dataSource = this.get<IDataSource>({ key, isOptional: true });

        if (!dataSource?.close) {
          logger.debug('Nothing to close | key: %s', key);
          continue;
        }

        const closing = dataSource.close();

        // No limit when `timeoutMs` is 0 or beyond the longest timer: `Execution.withTimeout` refuses those, and `closing` must still be awaited.
        await (timeoutMs > 0 && timeoutMs <= MAX_TIMER_MS
          ? Execution.withTimeout({
              call: () => {
                return closing;
              },
              timeout: { value: timeoutMs, unit: DurationUnits.MILLISECOND },
              message: timeoutMessage,
            })
          : closing);
      } catch (error) {
        if (error instanceof Error && error.message === timeoutMessage) {
          logger.error('Close timed out | key: %s | timeoutMs: %d', key, timeoutMs);
          continue;
        }

        logger.error('Failed to close datasource | key: %s | error: %s', key, error);
        continue;
      }

      logger.info('Closed datasource | key: %s', key);
    }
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

      return targets.map((target) => {
        return { target, definition };
      });
    });
    const collisions = ArtifactBindingKey.findDerivedCollisions({
      entries: [
        ...categories.flatMap(([targets, namespace]) => {
          return targets.map((target) => {
            return {
              target,
              namespace,
              binding: registry.artifacts.get({ target })?.binding,
            };
          });
        }),
        ...custom.map(({ target, definition }) => {
          return {
            target,
            namespace: definition.namespace,
            binding: registry.artifacts.get({ target })?.binding,
          };
        }),
      ],
    });

    for (const key of collisions) {
      const message = ArtifactBindingKey.describeCollision({ key, caller: 'registerArtifacts' });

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
  protected bindProvidedKeys(opts: { target: TClass<unknown> }): void {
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
      ArtifactBindingKey.resolve({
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
