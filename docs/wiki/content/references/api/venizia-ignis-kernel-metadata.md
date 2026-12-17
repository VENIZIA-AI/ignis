---
title: "@venizia/ignis-kernel/metadata"
description: "Every export of @venizia/ignis-kernel/metadata, from the built declarations (generated)."
---

# `@venizia/ignis-kernel/metadata`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

33 exports, 33 with TSDoc. 2 more are re-exported from other entries (listed at the end).

## `ArtifactBindingKeys`

*class*

The one place a binding key is derived for an artifact class - shared by the decorators, the
registration path and any framework that registers artifacts itself, so no copy drifts.

```ts
export declare class ArtifactBindingKeys {
    /**
     * The key a class registers under: the `binding` it pins, or `<namespace>.<ClassName>`. Only the
     * second is `isDerived` - it follows the class name, which a minified build renames.
     */
    static resolve(opts: {
        target: Function;
        namespace: string;
        binding?: {
            namespace: string;
            key: string;
        };
    }): {
        key: TBindingKey;
        isDerived: boolean;
    };
    /**
     * The keys two DIFFERENT classes derive alike in one registration. A minified build gives classes
     * in different chunks the same short name; a module evaluated twice (hot reload) does too. A pinned
     * `binding` is a deliberate choice and is never counted, nor is a subclass registered after its
     * parent under the parent's name - the override pattern, where the subclass is meant to win.
     */
    static findDerivedCollisions(opts: {
        entries: Array<{
            target: Function;
            namespace: string;
            binding?: {
                namespace: string;
                key: string;
            };
        }>;
    }): Array<string>;
    /** Throws on the first derived collision - the second binding would silently replace the first. */
    static assertNoDerivedCollision(opts: {
        entries: Array<{
            target: Function;
            namespace: string;
            binding?: {
                namespace: string;
                key: string;
            };
        }>;
        caller: string;
    }): void;
    static describeCollision(opts: {
        key: string;
        caller: string;
    }): string;
}
```

Source: `packages/kernel/src/decorators/artifact-keys.ts`

## `ArtifactGroup`

*class*

A typed slice of a shared package's artifacts - every decorated class under a directory named `folder` in the package that defined it. A package declares one per domain, once; an application borrows it in `configs.artifacts`. The content is filled by `@venizia/ignis-boot`: inlined when the application is built, or resolved from source when artifacts are registered.

```ts
export declare class ArtifactGroup implements IArtifactGroup {
    /** A string brand, so the group protocol is structural: `@venizia/ignis-boot/auto` builds one without depending on the kernel. */
    static readonly BRAND_KEY = "isArtifactGroup";
    /** The realm slot `@venizia/ignis-boot` fills with the resolver for groups defined without content. */
    static readonly SINGLETON_REALM_KEY = "artifact-group-resolver";
    readonly isArtifactGroup: true;
    readonly resolve: (() => Promise<IArtifactIndex>) | undefined;
    readonly categories: ReadonlyArray<keyof IArtifactIndex> | undefined;
    private constructor();
    readonly folder: string | undefined;
    readonly site: string | undefined;
    readonly content: IArtifactIndex | undefined;
    readonly ignore: ReadonlyArray<string> | undefined;
    /** `content` is written by the build plugin; a hand-written group passes only `folder`. */
    static define(opts: {
        folder: string;
        content?: IArtifactIndex;
    }): ArtifactGroup;
    /** Every decorated class of the calling package - an application's own artifacts, picked by its call site, so several applications in one process each get their own. `ignore` takes the globs `ignis-artifacts --ignore` takes, relative to the package `src`. `content` is written by the build plugin. */
    static application(opts?: {
        ignore?: ReadonlyArray<string>;
        content?: IArtifactIndex;
    }): ArtifactGroup;
    /** A group carrying only `categories` - for a slicer that splits `configs.artifacts` by run mode. `custom` is one category for every type the application defined: a slice keeps all of them or none. The source group is resolved when artifacts are registered, never here. */
    static pick(opts: {
        group: IArtifactGroup;
        categories: ReadonlyArray<keyof IArtifactIndex>;
    }): ArtifactGroup;
    /** A group's classes: inlined by a build, else its own `resolve()`, else the resolver `@venizia/ignis-boot/auto` installs. */
    static resolveContent(opts: {
        group: IArtifactGroup;
    }): Promise<IArtifactIndex>;
    /** Positional on purpose: a type predicate narrows its own parameter, and an options object would narrow the wrapper instead of `value`. */
    static isGroup(value: unknown): value is IArtifactGroup;
    static setResolver(opts: {
        resolve: TGroupResolver | undefined;
    }): void;
    static getResolver(): TGroupResolver | undefined;
    /** The error a walker over `configs.artifacts` gets for reading a category off a group - loud, never an empty list. */
    static unreadCategoryError(opts: {
        folder: string | undefined;
    }): Error;
    get configurations(): never;
    get dataSources(): never;
    get components(): never;
    get repositories(): never;
    get services(): never;
    get controllers(): never;
    get custom(): never;
    private static holder;
    /** The module that declared the group, read from the call stack. */
    private static callSite;
    /** The first frame outside the kernel's own `artifact-group` file: POSIX and Windows paths, `file://` URLs (decoded, drive kept), parentheses inside a path. */
    static siteFromStack(opts: {
        stack: string;
    }): string | undefined;
}

type TGroupResolver = (opts: {
    group: IArtifactGroup;
}) => Promise<IArtifactIndex>;
```

Source: `packages/kernel/src/applications/artifact-group.ts`

## `ArtifactNamespaces`

*class*

Artifact type -> namespace. `registerArtifact` gets its namespace from the call site; `@injectable` has only the class.

```ts
export declare class ArtifactNamespaces {
    private static builtInByType?;
    /** Built on first use: `ArtifactTypes.define` reaches `BindingNamespaces`, so this module must not read `ArtifactTypes` while it loads. */
    private static builtIn;
    /** A built-in type's namespace, else the namespace its `ArtifactTypes.define` gave. */
    static resolve(opts: {
        type: string;
    }): TBindingNamespace;
}
```

Source: `packages/kernel/src/common/bindings.ts`

## `ArtifactRegistry`

*class*

The one place that knows what an artifact is: the classes a stereotype decorated, the registration options each
carries and the `@provide` methods. Built-in and custom (`ArtifactTypes.define`) types are queried the same way.

```ts
export declare class ArtifactRegistry {
    /** Every class a stereotype decorated, in decoration order - which is import order, and is identical in a bundle. Registration order still comes from `order` and the configuration sort. */
    private discovered;
    /** Records the options of a class and adds it to the discovery list, once. */
    register<Target extends object = object, ApplicationType = unknown>(opts: {
        target: Target;
        metadata: IArtifactMetadata<ApplicationType>;
    }): void;
    /** Own metadata only: a subclass of a decorated class is not itself an artifact. */
    get<Target extends object = object>(opts: {
        target: Target;
    }): IArtifactMetadata | undefined;
    has<Target extends object = object>(opts: {
        target: Target;
    }): boolean;
    /**
     * The discovered classes in decoration order, narrowed by `type` and/or `namespace` (the namespace a class binds
     * under: its own `binding.namespace`, else the one its type maps to). A type or namespace nothing uses gives `[]`.
     */
    list(opts?: {
        type?: string;
        namespace?: string;
    }): ReadonlyArray<object>;
    /** The built-in types followed by the ones the application declared with `ArtifactTypes.define`. */
    types(): string[];
    addProvide<Target extends object = object>(opts: {
        target: Target;
        metadata: IProvideMetadata;
    }): void;
    provides<Target extends object = object>(opts: {
        target: Target;
    }): IProvideMetadata[];
    /** Tests only: the list is process-wide and a suite that decorates classes would leak into the next one. */
    reset(): void;
    private namespaceOf;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/artifact.registry.ts`

## `ArtifactTypes`

*class*

What a decorated class is to the application - the one fact the artifact generator and the registration methods both read. The seven constants are the built-in types; an application adds its own with `define`.

````ts
export declare class ArtifactTypes extends ConstClass {
    #private;
    static readonly CONFIGURATION = "configuration";
    static readonly COMPONENT = "component";
    static readonly CONTROLLER = "controller";
    static readonly SERVICE = "service";
    static readonly REPOSITORY = "repository";
    static readonly DATASOURCE = "datasource";
    static readonly MODEL = "model";
    /**
     * Declares an artifact type of the application and returns its decorator: `@emitter()` registers the class like a
     * stereotype does, in `namespace`, bound with `scope`. Declaring the same type again with the same namespace and scope
     * (a module imported twice) changes nothing; with another one, it throws.
     *
     * @example
     * ```typescript
     * export const emitter = ArtifactTypes.define({
     *   type: 'emitter',
     *   namespace: 'emitters',
     *   scope: BindingScopes.SINGLETON,
     * });
     *
     * export @emitter()
     * class OrderEmitter {}
     * ```
     */
    static define(opts: IArtifactTypeDefinition): <ApplicationType = unknown>(registration?: IArtifactRegistrationOptions<ApplicationType>) => ClassDecorator;
    /** The names of the types `define` recorded, in the order they were defined. */
    static definedTypes(): string[];
    /** The definition `define` recorded for `type`; `undefined` for a built-in type and for a name nobody defined. */
    static definitionOf(opts: {
        type: string;
    }): IArtifactTypeDefinition | undefined;
}
````

Source: `packages/kernel/src/helpers/inversion/common/constants.ts`

## `BindingNamespaces`

*class*

Static binding namespaces for dependency injection.

```ts
export declare class BindingNamespaces {
    private static readonly NAME_PATTERN;
    static readonly COMPONENT: string;
    static readonly DATASOURCE: string;
    static readonly REPOSITORY: string;
    static readonly MODEL: string;
    static readonly SERVICE: string;
    static readonly MIDDLEWARE: string;
    static readonly PROVIDER: string;
    static readonly CONTROLLER: string;
    static readonly CONFIGURATION: string;
    /**
     * A namespace is the leading segment of a binding key, and a binding is tagged with that segment
     * alone - a name carrying '.' or whitespace yields a key no boot step can drain by tag.
     */
    static isValid(opts: {
        name: string;
    }): boolean;
    /** Whether `name` is the namespace of a built-in artifact type (or of the middlewares and providers the framework binds). */
    static isBuiltIn(opts: {
        name: string;
    }): boolean;
    static createNamespace(opts: {
        name: string;
    }): string;
    /** A namespace-less key is untagged: no boot step drains it and `doVerify` never sees it. */
    static assertArtifactNamespace(opts: {
        namespace: string;
        artifact: string;
        caller: string;
    }): string;
}
```

Source: `packages/kernel/src/common/bindings.ts`

## `component`

*const*

Class decorator that registers the class as a component artifact; accepts the same registration options as `injectable`.

**Example**
```typescript
import { BaseComponent, component } from '@venizia/ignis';

export @component()
class AuditComponent extends BaseComponent {
  constructor() {
    super({ scope: AuditComponent.name });
  }

  override binding(): void {}
}
```

```ts
export declare const component: <ApplicationType = unknown>(opts?: IArtifactRegistrationOptions<ApplicationType>) => ClassDecorator;
```

Source: `packages/kernel/src/decorators/injectable.ts`

## `configuration`

*const*

Class decorator that registers the class as a configuration artifact; `after` orders it behind other configuration classes.

**Example**
```typescript
import { BaseConfiguration, configuration } from '@venizia/ignis';

export @configuration()
class SeedConfiguration extends BaseConfiguration {}

export @configuration({ after: [SeedConfiguration] })
class IndexConfiguration extends BaseConfiguration {}
```

```ts
export declare const configuration: <ApplicationType = unknown>(opts?: IArtifactRegistrationOptions<ApplicationType>) => ClassDecorator;
```

Source: `packages/kernel/src/decorators/injectable.ts`

## `controller`

*const*

Class decorator that registers the class as a controller artifact and stores its tags, transport and, for REST and gRPC, its `path`.
The transport is REST by default, gRPC with a `service`, or IPC with a `contract` (no `path`; a server ignores it).

**Example**
```typescript
import { BaseRestController, controller } from '@venizia/ignis';

export @controller({ path: '/orders', tags: ['Order'] })
class OrderController extends BaseRestController {
  constructor() {
    super({ scope: OrderController.name, path: '/orders' });
  }

  override binding(): void {}
}
```

```ts
export declare const controller: (metadata: TControllerMetadata) => ClassDecorator;
```

Source: `packages/kernel/src/decorators/routes/controller.ts`

## `ControllerRegistry`

*class*

The controllers: what `@controller` declared, and the routes and rpcs of each transport.

```ts
export declare class ControllerRegistry {
    readonly rest: RestControllerRegistry;
    readonly grpc: GrpcControllerRegistry;
    /** Merged over what the class already reads, so a subclass keeps what its parent declared. */
    setMetadata(opts: {
        target: object;
        metadata: TControllerMetadata;
    }): void;
    /** Read along the prototype chain, so a subclass reads what its parent declared. */
    metadata(opts: {
        target: object;
    }): TControllerMetadata | undefined;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/controller.registry.ts`

## `ControllerTransports`

*class*

Transport protocol constants for controllers.

```ts
export declare class ControllerTransports extends ConstClass {
    static readonly REST = "rest";
    static readonly GRPC = "grpc";
    /** Served by the `IPCComponent` of ARDOR, never by an IGNIS server: a server ignores these controllers. */
    static readonly IPC = "ipc";
}
```

Source: `packages/kernel/src/controllers/common/constants.ts`

## `datasource`

*const*

Registers a datasource with driver and auto-discovery settings.

**Example**
```typescript
import { datasource } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { Pool } from 'pg';

export @datasource({ driver: NodePostgresDriver })
class AppDataSource extends BasePostgresDataSource<{ connectionString: string }> {
  constructor() { super({ name: AppDataSource.name, config: { connectionString: 'postgres://localhost/app' } }); }
  override configure(): void { this.client = new Pool(this.settings); }
  override getConnectionString(): string { return this.settings.connectionString; }
}
```

```ts
export declare const datasource: (metadata?: IDataSourceMetadata) => ClassDecorator;
```

Source: `packages/kernel/src/decorators/persistents/datasource.ts`

## `DatasourceRegistry`

*class*

The datasources: which models each owns, the schema they assemble and what `@datasource` declared.

```ts
export declare class DatasourceRegistry {
    private readonly modelRegistry;
    /**
     * The model classes each datasource owns, keyed by the datasource class - or by the string a
     * repository named it with (`dataSource: 'PgDataSource'`), which only a class of that name
     * can match. Never by class name alone: a minified build gives two datasources one name.
     */
    private modelsByDataSource;
    constructor(opts: {
        models: ModelRegistry;
    });
    /** Records that `modelClass` belongs to `dataSource`; the same model twice is one entry. */
    attach(opts: {
        dataSource: string | Function;
        modelClass: TClass<unknown>;
    }): void;
    /** A class finds what was attached under it, and under a string equal to its name. */
    modelClasses(opts: {
        dataSource: TDataSourceRef;
    }): Array<TClass<unknown>>;
    has(opts: {
        dataSource: TDataSourceRef;
    }): boolean;
    /**
     * Models of a datasource, relations resolved lazily. `schema`/`relations` stay `unknown`: the registry is
     * shared across connectors, so each connector narrows at its call site. A model with no schema is left out.
     */
    models(opts: {
        dataSource: TDataSourceRef;
    }): Array<{
        name: string;
        schema: unknown;
        relations?: unknown;
    }>;
    /** Assembles table schemas and relations for the models of a datasource. */
    schema(opts: {
        dataSource: TDataSourceRef;
    }): {
        schema: Record<string, unknown>;
        relations: Record<string, unknown>;
    };
    /** Stores what `@datasource` declared; `autoDiscovery` is on unless it says otherwise. */
    setMetadata(opts: {
        target: object;
        metadata?: IDataSourceMetadata;
    }): void;
    /** Read along the prototype chain, so a subclass reads what its parent declared. */
    metadata(opts: {
        target: object;
    }): IDataSourceMetadata | undefined;
    /** Drops every attachment. Tests only. */
    reset(): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/datasource.registry.ts`

## `GrpcControllerRegistry`

*class*

The gRPC side of the controllers: what a gRPC controller declared and its rpcs.

```ts
export declare class GrpcControllerRegistry {
    private readonly controllers;
    constructor(opts: {
        controllers: ControllerRegistry;
    });
    /** The metadata of a gRPC controller; `undefined` for any other. */
    metadata(opts: {
        target: object;
    }): IGrpcControllerMetadata | undefined;
    rpcs(opts: {
        target: object;
    }): Map<string | symbol, IRpcMetadata> | undefined;
    rpc(opts: {
        target: object;
        methodName: string | symbol;
    }): IRpcMetadata | undefined;
    has(opts: {
        target: object;
    }): boolean;
    addRpc(opts: {
        target: object;
        methodName: string | symbol;
        configs: IRpcMetadata;
    }): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/controller.registry.ts`

## `IArtifactGroup`

*interface*

A slice of artifacts whose classes are known only when they are registered: a shared package's `ArtifactGroup`, or `@venizia/ignis-boot/auto`. `content` is inlined by a build; otherwise `resolve` (or the resolver `@venizia/ignis-boot` installs) supplies it. The kind fields are typed never so a walker that destructures kinds still compiles - reading one throws.

```ts
export interface IArtifactGroup extends Partial<Record<keyof IArtifactIndex, never>> {
    readonly isArtifactGroup: true;
    /** The directory name the group covers; undefined for the application's own root. */
    readonly folder: string | undefined;
    /** The module that defined the group, for the resolver and the error messages. */
    readonly site: string | undefined;
    readonly content: IArtifactIndex | undefined;
    /** Globs relative to the package `src` whose classes the group leaves out (`ArtifactGroup.application`). */
    readonly ignore?: ReadonlyArray<string>;
    resolve?(): Promise<IArtifactIndex>;
    /** Set on a slice (`ArtifactGroup.pick`): only these categories are registered, and an empty slice is not an error. */
    readonly categories?: ReadonlyArray<keyof IArtifactIndex>;
}
```

Source: `packages/kernel/src/applications/common/types/artifacts.ts`

## `IArtifactIndex`

*interface*

The shape `@venizia/ignis-boot`'s generator emits and `registerArtifacts()` consumes. Fields are registered in this order.

```ts
export interface IArtifactIndex {
    configurations?: ReadonlyArray<TClass<BaseConfiguration>>;
    dataSources?: ReadonlyArray<TClass<IDataSource>>;
    components?: ReadonlyArray<TClass<BaseComponent>>;
    repositories?: ReadonlyArray<TClass<IBaseRepository>>;
    services?: ReadonlyArray<TClass<IService>>;
    controllers?: ReadonlyArray<TClass<unknown>>;
    /** The classes of the types the application declared with `ArtifactTypes.define`, by type name. Registered after the services and before the controllers; a type with no loaded definition is an error. */
    custom?: Readonly<Record<string, ReadonlyArray<TClass<unknown>>>>;
}
```

Source: `packages/kernel/src/applications/common/types/artifacts.ts`

## `IArtifactMetadata`

*interface*

Registration options of an artifact plus its `type`: a built-in one (`TArtifactType`) or one `ArtifactTypes.define` declared.

```ts
export interface IArtifactMetadata<ApplicationType = unknown> extends IArtifactRegistrationOptions<ApplicationType> {
    type: TArtifactType | (string & {});
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/artifact.ts`

## `IArtifactRegistrationOptions`

*interface*

Registration defaults a class carries for itself; an explicit `TMixinOpts` at the call site still wins.

```ts
export interface IArtifactRegistrationOptions<ApplicationType = unknown> {
    binding?: {
        namespace: string;
        key: string;
    };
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
```

Source: `packages/kernel/src/helpers/inversion/common/types/artifact.ts`

## `IIPCControllerMetadata`

*interface*

Metadata of an IPC controller, served by ARDOR's `IPCComponent`; `contract` is the contract it implements. It has no `path`:
an IPC controller is not mounted on a router, and an IGNIS server ignores it.

DRAFT: the type of `contract` may change when ARDOR's frame design lands.

```ts
export interface IIPCControllerMetadata<ContractType = unknown> extends IBaseControllerMetadata {
    transport: typeof ControllerTransports.IPC;
    contract: ContractType;
}

interface IBaseControllerMetadata extends IArtifactRegistrationOptions {
    tags?: string[];
    description?: string;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/controller.ts`

## `inject`

*const*

`@inject`, bound to the kernel's registry. The container reads
`MetadataRegistry.getInstance()` (`helpers/inversion/container.ts`), while inversion's own
`inject` writes to its module-level registry - metadata written there is never read back.

```ts
export declare const inject: (opts: TInjectOptions) => (target: object, propertyName: string | symbol | undefined, parameterIndex?: number) => void;
```

Source: `packages/kernel/src/decorators/injectors.ts`

## `injectable`

*const*

The root stereotype: marks a class as an artifact the application registers, with its registration defaults. Every other stereotype calls it.

```ts
export declare const injectable: <ApplicationType = unknown>(opts: IArtifactMetadata<ApplicationType>) => ClassDecorator;
```

Source: `packages/kernel/src/decorators/injectable.ts`

## `InjectableUtility`

*class*

Helpers of the stereotype decorators; the decorators themselves stay functions.

```ts
export declare class InjectableUtility {
    /** The registration defaults a stereotype forwards to `@injectable`, copied field by field so an absent option stays absent. */
    static pickRegistrationOptions<ApplicationType = unknown>(opts: {
        metadata: IArtifactRegistrationOptions<ApplicationType>;
    }): IArtifactRegistrationOptions<ApplicationType>;
}
```

Source: `packages/kernel/src/decorators/injectable.ts`

## `MetadataRegistry`

*class*

Central metadata registry: one property per concern, each the single home of its records.

```ts
export declare class MetadataRegistry extends _MetadataRegistry {
    static readonly SINGLETON_REAL_KEY = "metadata-registry";
    /** Every namespace a registry made by this copy carries; `getInstance` refuses a shared registry that lacks one. */
    static readonly NAMESPACES: readonly ["artifacts", "models", "datasources", "repositories", "controllers"];
    /** Every artifact a stereotype decorated: discovery, registration options and `@provide` methods, built-in and custom types alike. */
    readonly artifacts: ArtifactRegistry;
    /** Every registered model: entries by name and by table schema, shared schemas, `@model` metadata, relations and authorize settings. */
    readonly models: ModelRegistry;
    /** The model classes each datasource owns and what `@datasource` declared. */
    readonly datasources: DatasourceRegistry;
    /** Each repository's binding and what `@repository` declared. */
    readonly repositories: RepositoryRegistry;
    /** What `@controller` declared, and the routes and rpcs of each transport. */
    readonly controllers: ControllerRegistry;
    private constructor();
    static getInstance(): MetadataRegistry;
    clearAll(): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registry.ts`

## `model`

*const*

Registers a model class with its static schema and relations.

**Example**
```typescript
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';
import { pgTable, serial, text } from 'drizzle-orm/pg-core';

const noteTable = pgTable('Note', { id: serial('id').primaryKey(), body: text('body') });

export @model({ settings: { query: { limit: { default: 20 } } } })
class Note extends ModelFactory.defineEntity({ table: noteTable }) {}
```

```ts
export declare const model: (input?: IModelMetadata) => ClassDecorator;
```

Source: `packages/kernel/src/decorators/persistents/model.ts`

## `ModelRegistry`

*class*

The one place that knows the registered models: the entry of each name, the entry of each table schema, the
schemas two classes share, the `@model` metadata of a class and the relations of an entry.

```ts
export declare class ModelRegistry {
    private entries;
    private bySchema;
    /** Schemas two model classes have claimed: no model answers for them, and a later class cannot take the claim back. */
    private shared;
    readonly authorize: ModelAuthorization;
    /** Registers a model (called by @model) - relations are stored as a resolver, not resolved immediately, so circular references between models resolve lazily in `datasources.schema`. */
    register<Model extends AbstractEntity = AbstractEntity>(opts: {
        target: TDecoratorModelTarget<Model>;
        metadata: IModelMetadata;
    }): void;
    /** The entry registered under a model name. */
    get(opts: {
        name: string;
    }): IModelRegistryEntry | undefined;
    /** The model of a table schema; none when two classes share the table. */
    getBySchema(opts: {
        schema: object;
    }): IModelRegistryEntry | undefined;
    /** Whether two model classes claimed this table schema, so no model answers for it. */
    isShared(opts: {
        schema: object;
    }): boolean;
    /** Every registered model by name, in registration order. */
    list(): ReadonlyMap<string, IModelRegistryEntry>;
    /** The `@model` metadata of a class (inherited along the prototype chain, as the decorator metadata is). */
    metadata<Target extends object = object>(opts: {
        target: Target;
    }): IModelMetadata | undefined;
    setMetadata<Target extends object = object>(opts: {
        target: Target;
        metadata: IModelMetadata;
    }): void;
    /** The name a model class is registered under: its `@model({ name })`, or its class name when it has none. */
    keyOf(opts: {
        modelClass: {
            name: string;
        };
    }): string;
    /**
     * Resolves and caches the relations of an entry - called lazily when a datasource assembles its schema, so that
     * every `@model` class is registered first, which avoids circular-dependency ordering issues.
     */
    relations(opts: {
        entry: Pick<IModelRegistryEntry, 'schema' | 'relationsResolver' | '_builtRelations'>;
    }): unknown;
    /** Drops one model by name; its table claim stays, as a claim of a class that was loaded. Tests only. */
    remove(opts: {
        name: string;
    }): void;
    /** Tests only: the registry is process-wide and a suite that registers models would leak into the next one. */
    reset(): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/model.registry.ts`

## `provide`

*const*

Marks a component method as the provider of `key`. `registerArtifacts` binds the key to a lazy provider that resolves the component and calls the method; SINGLETON unless `scope` says otherwise.

```ts
export declare const provide: (opts: {
    key: TBindingKey;
    scope?: TBindingScope;
}) => MethodDecorator;
```

Source: `packages/kernel/src/decorators/injectable.ts`

## `repository`

*const*

Class decorator that registers a repository and binds it to a model (or, for a remote repository, only a datasource). Called without arguments on a subclass it reuses the type, model and datasource of its nearest decorated parent; registration options are not inherited.

**Example**
```typescript
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { AppDataSource } from './app.datasource';
import { Note, noteTable } from './note.model';

export @repository({ model: Note, dataSource: AppDataSource })
class NoteRepository extends DefaultCRUDRepository<typeof noteTable> {}
```

```ts
export declare const repository: <Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource>(metadata?: TRepositoryMetadata<Model, DataSource>) => ClassDecorator;
```

Source: `packages/kernel/src/decorators/persistents/repository/index.ts`

## `RepositoryRegistry`

*class*

The repositories: each one's model and datasource, and what `@repository` declared.

```ts
export declare class RepositoryRegistry {
    private readonly datasources;
    /** By repository class name, for the by-name API. Two classes may share a name; `bindingsByClass` cannot confuse them. */
    private bindingsByName;
    /** By repository class: a minified build renames classes, and two chunks may give two of them one name. */
    private bindingsByClass;
    constructor(opts: {
        datasources: DatasourceRegistry;
    });
    /** Links a repository to its model and datasource (called by `@repository`); the model joins the datasource's models. */
    bind<Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource>(opts: IRepositoryBinding<Model, DataSource>): void;
    /** By class, walking up to the nearest decorated parent; by name only for callers holding a name. */
    binding(opts: {
        target: Function;
    } | {
        name: string;
    }): IRepositoryBinding<AbstractEntity> | undefined;
    setMetadata<Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource>(opts: {
        target: object;
        metadata: TStoredRepositoryMetadata<Model, DataSource>;
    }): void;
    /** Read along the prototype chain, so a subclass reads what its parent declared. */
    metadata(opts: {
        target: object;
    }): TStoredRepositoryMetadata | undefined;
    /** Drops every binding; the datasource links are `datasources.reset`'s. Tests only. */
    reset(): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/repository.registry.ts`

## `RestControllerRegistry`

*class*

The REST side of the controllers: what a REST controller declared and its routes.

```ts
export declare class RestControllerRegistry {
    private readonly controllers;
    constructor(opts: {
        controllers: ControllerRegistry;
    });
    /** The metadata of a REST controller, or of one that names no transport; `undefined` for a gRPC or an IPC controller. */
    metadata(opts: {
        target: object;
    }): IRestControllerMetadata | undefined;
    routes(opts: {
        target: object;
    }): Map<string | symbol, IAuthRouteConfig> | undefined;
    route(opts: {
        target: object;
        methodName: string | symbol;
    }): IAuthRouteConfig | undefined;
    has(opts: {
        target: object;
    }): boolean;
    addRoute(opts: {
        target: object;
        methodName: string | symbol;
        configs: IAuthRouteConfig;
    }): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/controller.registry.ts`

## `service`

*const*

Class decorator that registers the class as a service artifact; accepts the same registration options as `injectable`.

**Example**
```typescript
import { BaseService, service } from '@venizia/ignis';

export @service()
class MailService extends BaseService {
  constructor() {
    super({ scope: MailService.name });
  }
}
```

```ts
export declare const service: <ApplicationType = unknown>(opts?: IArtifactRegistrationOptions<ApplicationType>) => ClassDecorator;
```

Source: `packages/kernel/src/decorators/injectable.ts`

## `TBindingNamespace`

*type*

Valid `BindingNamespaces` values.

```ts
export type TBindingNamespace = TConstValue<typeof BindingNamespaces>;
```

Source: `packages/kernel/src/common/bindings.ts`

## `TControllerMetadata`

*type*

Metadata accepted by `@controller`, discriminated on `transport`.

```ts
export type TControllerMetadata = IRestControllerMetadata | IGrpcControllerMetadata | IIPCControllerMetadata;
```

Source: `packages/kernel/src/helpers/inversion/common/types/controller.ts`

## `TControllerTransport`

*type*

Union of the `ControllerTransports` values.

```ts
export type TControllerTransport = TConstValue<typeof ControllerTransports>;
```

Source: `packages/kernel/src/controllers/common/constants.ts`

## Re-exported

- `BindingKeys` from [`@venizia/ignis-inversion`](/references/api/venizia-ignis-inversion)
- `TBindingScope` from [`@venizia/ignis-inversion`](/references/api/venizia-ignis-inversion)
