---
title: "@venizia/ignis-kernel/application"
description: "Every export of @venizia/ignis-kernel/application, from the built declarations (generated)."
---

# `@venizia/ignis-kernel/application`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

2 exports, 2 with TSDoc.

## `ArtifactApplication`

*class*

The registration flow of an application, with no router and no Hono: `component`, `configuration`,
`controller`, `service`, `repository` and `dataSource` bind a class under a derived or pinned key, and
the same-key guard runs on every one. `RESTApplication` inherits it; a browser host extends it directly.

```ts
export declare abstract class ArtifactApplication extends Container {
    protected configs: IArtifactApplicationConfigs;
    protected artifactOptions: Map<string, object>;
    private registeredBindings;
    /** `dataSourceCloseTimeout` checked once at construction, in milliseconds, so `stop()` never throws for a bad value. */
    protected readonly resolvedDataSourceCloseTimeout: IDuration;
    constructor(opts: {
        scope: string;
        config?: IArtifactApplicationConfigs;
    });
    /** The scope a registration takes when its class names none: a service and a repository are TRANSIENT, every other kind SINGLETON. Override it once to change a whole host (a React hook resolves on every render). */
    protected getDefaultScope(opts: {
        namespace: TBindingNamespace;
    }): TBindingScope;
    /** The application hook currently running, so `registerArtifact` can tell a hand registration inside `preConfigure`/`postConfigure` from one the index step made. */
    protected runningApplicationHook: string | undefined;
    protected runApplicationHook(opts: {
        name: string;
        hook: () => TValueOrPromise<void>;
    }): Promise<void>;
    /**
     * The class that last took each key, kept only under `bootChecks.allowHotReload`: a `Binding` does not
     * expose its class, and the registry maps a class to its key, not the other way.
     */
    private hotReloadOwners;
    /**
     * `bootChecks.allowHotReload`: answers whether this registration re-declares what already holds the
     * key (same name and same source text, the shape a re-evaluated module has), and throws when two
     * different classes end on one key and at least one pinned it. A subclass of the owner is the override
     * pattern and passes, and so does the parent registering again after its child took the key. An edited class (same
     * name, new source text) on a pinned key is refused: the source text is how a reload is told from a collision.
     */
    private trackHotReload;
    /** The same-key guard behind every artifact registration (`component`/`controller`/`service`/`repository`/`dataSource`). `allowOverride` defaults true to match `bind()`'s overwrite behavior; `allowOverride: false` on one registration, or `bootChecks.binding.allowOverride: false` for the whole application, opts into strict mode. */
    protected assertNoBindingCollision(opts: {
        key: TBindingKey;
        allowOverride?: boolean;
        caller: string;
    }): void;
    /** Resolution order for every registration: explicit `opts` > the class's `@injectable` defaults > the derived key and the kind's default scope. `order` and `when` are `registerArtifacts`' concern, not this one. */
    protected registerArtifact<Base>(opts: {
        target: TClass<Base>;
        namespace: TBindingNamespace;
        defaultScope: TBindingScope;
        caller: string;
        opts?: TMixinOpts;
    }): Binding<Base>;
    /** The options are checked against the ones a `BaseConfiguration` subclass declares. */
    configuration<Base extends BaseConfiguration<Options>, Options extends object = {}>(target: TClass<Base>, opts?: TMixinOpts<Options>): Binding<Base>;
    /** A plain class: no options, because nothing declares their type. */
    configuration<Base>(target: TClass<Base>, opts?: TMixinOpts<never>): Binding<Base>;
    /** The options are checked against the ones the class declares. */
    component<Base extends BaseComponent>(target: TClass<Base>, opts?: TMixinOpts<TOptionsOf<Base>>): Binding<Base>;
    /** A generic class or an explicit options type: the options decide the type argument. `TOptionsOf<Base>` types a callback in the literal that `Options` cannot (it is inferred from that literal). */
    component<Base extends BaseComponent<Options>, Options extends object = {}>(target: TClass<Base>, opts?: TMixinOpts<Options & TOptionsOf<Base>>): Binding<Base>;
    /** SINGLETON like `component()`: `RESTComponent` mounts the one instance it resolves, so a second resolution must be that instance, not an unmounted twin. */
    controller<Base>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
    service<Base extends IService>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
    repository<Base extends IBaseRepository>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
    dataSource<Base extends IDataSource>(target: TClass<Base>, opts?: TMixinOpts<TOptionsOf<Base>>): Binding<Base>;
    /**
     * `configured` is the drain's state, mutated in place: a fresh `Set` gives a one-shot complete
     * drain (`RESTComponent`); `registerDynamicBindings` passes its persistent per-namespace `Set`,
     * which is why a second sweep touches only what the first one missed.
     */
    drainByTag<T>(opts: {
        tag: string;
        configured: Set<string>;
        onEach: (opts: {
            binding: Binding<T>;
        }) => Promise<void>;
    }): Promise<void>;
    protected registerDynamicBindings<T extends IConfigurable = IConfigurable>(opts: IRegisterDynamicBindingsOptions<T>): Promise<void>;
    registerConfigurations(): Promise<void>;
    registerComponents(): Promise<void>;
    /**
     * Second DATASOURCE sweep, for datasources components contributed at any depth. Calls
     * `registerDynamicBindings` directly: `this.registerDataSources()` is polymorphic and an override
     * would run twice. Runs after every component, so a component a datasource registers is never configured.
     */
    registerContributedDataSources(): Promise<void>;
    registerDataSources(): Promise<void>;
    /**
     * Closes every datasource the boot configured, so a stopped application holds no pool, socket or
     * WASM instance. A failure, or a `close()` still pending after `dataSourceCloseTimeout`, is logged
     * and never stops the rest. A datasource configured by hand is closed by whoever configured it.
     */
    protected closeDataSources(): Promise<void>;
    /** The boot step body behind `configs.artifacts`, also callable by hand: registers every kind in dependency order across the given indexes. */
    registerArtifacts(index: TArtifactIndexInput): Promise<void>;
    /** Registers every class a stereotype decorated, with no `configs.artifacts` entry anywhere. `when` and `order` apply exactly as they do to a declared index - which is how one process running several applications keeps them apart. */
    registerDiscoveredArtifacts(): Promise<void>;
    /**
     * The artifact boot step. `configs.discoverArtifacts` adds every decorated class in the import
     * graph; `configs.artifacts` adds exactly what it lists. Both together register the union.
     *
     * An absent `artifacts` still registers nothing. Reading it as "register everything" would change
     * what an existing application boots with, silently, and the failure would surface as ten times
     * the bindings rather than as an error.
     */
    protected registerConfiguredArtifacts(): Promise<void>;
    /** Each `@provide` method becomes a lazy provider: the component is resolved (SINGLETON) and the method called on first `get`, so a provided value may depend on datasources or secrets that do not exist yet at registration time. */
    protected bindProvidedKeys(opts: {
        target: TClass<unknown>;
    }): void;
}

interface IRegisterDynamicBindingsOptions<T extends IConfigurable = IConfigurable> {
    namespace: TBindingNamespace;
    onBeforeConfigure?: (opts: {
        binding: Binding<T>;
    }) => Promise<void>;
    onAfterConfigure?: (opts: {
        binding: Binding<T>;
        instance: T;
    }) => Promise<void>;
}
```

Source: `packages/kernel/src/applications/artifact-application.ts`

## `IArtifactApplicationConfigs`

*interface*

What the registration flow reads: the generated indexes, discovery, the boot checks and the datasource close timeout.

```ts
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
```

Source: `packages/kernel/src/applications/artifact-application.ts`
