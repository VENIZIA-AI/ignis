---
title: "@venizia/ignis-kernel (5 of 9)"
description: "Every export of @venizia/ignis-kernel, from the built declarations (generated)."
---

# `@venizia/ignis-kernel (5 of 9)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 5 of 9 of [`@venizia/ignis-kernel`](/references/api/venizia-ignis-kernel).

## `IModelQuerySettings`

*interface*

What a query runs with when it names nothing (`@model` settings.query).

```ts
export interface IModelQuerySettings {
    /** Default filter auto-applied to all repository operations. Bypassable via shouldSkipDefaultFilter. */
    filter?: TFilter;
    limit?: {
        /**
         * Row limit when a query omits `limit`. Must be a positive integer.
         *
         * @default DEFAULT_LIMIT
         */
        default?: number;
        /**
         * Largest `limit` a CALLER may ask for. Must be a positive integer.
         *
         * Policy, not capacity - the engine's own ceiling sits far above it. The number is chosen so
         * that reaching it means the caller is doing something unusual, and raising it is how a model
         * says so deliberately.
         *
         * @default DEFAULT_MAX_LIMIT
         */
        max?: number;
    };
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/model.ts`

## `IModelRegistryEntry`

*interface*

One model as stored in the metadata registry: class, metadata and schema, with lazily resolved relations.

```ts
export interface IModelRegistryEntry<Model extends AbstractEntity = AbstractEntity> {
    target: TValueOrResolver<TClass<Model>>;
    metadata: IModelMetadata;
    schema: unknown;
    /** The table of the entity, read once when the model registers; undefined when the entity has no Drizzle table. */
    table?: IModelTable;
    /** Lazy resolver to avoid circular deps. Resolved when DataSource builds schema. */
    relationsResolver?: TValueOrResolver<Array<unknown>>;
    /** Cache populated on first `datasources.schema()` call. */
    _builtRelations?: unknown;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/model.ts`

## `IModelSettings`

*interface*

Per-model settings passed to `@model` as `settings`.

```ts
export interface IModelSettings {
    properties?: IModelProperties;
    /** Default filter and limits of a query: `filter`, `limit.default`, `limit.max`. */
    query?: IModelQuerySettings;
    /**
     * Row access: the scope ANDed into every read and write whose scope is expressible as a filter
     * clause, NOT removable by `shouldSkipDefaultFilter`, and the guard that holds writes to it.
     * Ownership resolved per row or through a polymorphic reference is NOT expressible here - that
     * check is still the application's to perform.
     *
     * Relational repositories only - a search-backed model (Typesense, Meilisearch) never reads
     * this setting, so mirroring a scoped entity into a search index needs its own query-time scope.
     */
    access?: TModelAccessSettings;
    /** Authorization settings for this model (principal name, etc.). */
    authorize?: IModelAuthorizeSettings;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/model.ts`

## `IModelTable`

*interface*

The table a model reads, as its entity states it: the SQL name and the schema (undefined for the default one).

```ts
export interface IModelTable {
    readonly name: string;
    readonly schema?: string;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/model.ts`

## `InclusionSchema`

*const*

Relations to include: an array of `{ relation, scope? }` where `scope` is a nested filter.

```ts
export declare const InclusionSchema: z.ZodOptional<z.ZodArray<z.ZodObject<{
    relation: z.ZodString;
    scope: z.ZodOptional<z.ZodLazy<z.ZodType<import("@venizia/ignis-filter").TFilter | undefined, unknown, z.core.$ZodTypeInternals<import("@venizia/ignis-filter").TFilter | undefined, unknown>>>>;
}, z.core.$strict>>>;
```

Source: `packages/kernel/src/repositories/query-schemas/index.ts`

## `Injection`

*class*

Dependencies of a factory's callbacks. A factory takes `inject: { products: ProductRepository }`, records each class
as a constructor parameter of the controller it generates, and hands the resolved instances to every callback as
`injected`. The container resolves them once, when it builds the controller at boot, so a class that is not
registered fails the boot and not a request. A callback never looks anything up in the container.

```ts
export declare class Injection {
    /**
     * Records each declared class as constructor parameter `offset + n` of `target`: the metadata `@inject({ target })`
     * writes, and the metadata `CRUDControllerFactory.registerRepositoryInjection` writes for parameter 0. Recorded as
     * metadata rather than a parameter decorator, which Bun drops in some configurations.
     */
    static register(opts: {
        target: TClass<unknown>;
        inject: TInjectMap;
        offset: number;
    }): void;
    /** The one trust boundary: the container hands instances positionally and untyped; this checks that every name got one. */
    private static isComplete;
    /**
     * Zips the declared names with the instances the container passed to the constructor, in declaration order. A subclass
     * with a constructor of its own must pass every argument on to `super`; one that does not is refused here, at boot.
     */
    static collect<Inject extends TInjectMap>(opts: {
        scope: string;
        /** `undefined` when the options declare none: nothing is collected. */
        inject: Inject | undefined;
        instances: unknown[];
    }): TInjected<Inject>;
}
```

Source: `packages/kernel/src/controllers/factory/injection.ts`

## `IPayloadFieldCodec`

*interface*

Converts one payload field, found under `key`, to a string and back around the AES envelope.

```ts
export interface IPayloadFieldCodec<T = unknown> {
    key: string;
    serialize(opts: {
        value: T;
    }): string;
    deserialize(opts: {
        raw: string;
    }): T;
}
```

Source: `packages/kernel/src/auth/authenticate/common/types/jwt.ts`

## `IPostgresError`

*interface*

A Postgres error as every driver reports it, under one set of names. Only `code` is always there; the rest is what the server sent for that error.

```ts
export interface IPostgresError {
    /** The 5-character SQLSTATE (`23505`, `40P01`, ...); compare it with `PostgresErrorCodes`. */
    code: string;
    constraint?: string;
    detail?: string;
    table?: string;
    column?: string;
    schema?: string;
    message?: string;
}
```

Source: `packages/kernel/src/middlewares/app-error/common/types.ts`

## `IProvideMetadata`

*interface*

One `@provide` method: the key it binds, and the binding scope of the value.

```ts
export interface IProvideMetadata {
    methodName: string | symbol;
    key: TBindingKey;
    /** @default BindingScopes.SINGLETON */
    scope?: TBindingScope;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/artifact.ts`

## `IQueryHandlerOptions`

*interface*

Options passed to query operator handler functions. `column` is a `Column` or, on the JSON-path branch, a raw `#>>` extraction expression: both are `SQLWrapper`.

```ts
export interface IQueryHandlerOptions<T = unknown> {
    column: SQLWrapper;
    value: T;
}
```

Source: `packages/kernel/src/repositories/common/types/query.ts`

## `IRawRepositoryMetadata`

*interface*

`RepositoryTypes.RAW` - the datasource's own queries, such as SQL on a SQL-only engine: a datasource and no model.

```ts
export interface IRawRepositoryMetadata<DataSource extends IDataSource = IDataSource> extends IBaseRepositoryMetadata<DataSource> {
    type: typeof RepositoryTypes.RAW;
    model?: never;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/persistence.ts`

## `IReadPermissionChecker`

*interface*

What a read asks before it runs: may the current caller read the models named by these subjects? Throws when not.

```ts
export interface IReadPermissionChecker {
    assertRead(opts: {
        subjects: ReadonlyArray<string>;
    }): Promise<void>;
}
```

Source: `packages/kernel/src/helpers/inversion/common/read-permission.registry.ts`

## `IReadRetryOptions`

*interface*

Read-after-write retry for read verbs behind a replicated pool. The read re-executes while
`until(result)` returns false; on exhaustion the last result is returned as-is.

```ts
export interface IReadRetryOptions<TResult> {
    /** @default 3 */
    maxAttempts?: number;
    /** Total budget across attempts AND sleeps. Unlimited when omitted. */
    maxTotal?: IDuration;
    /** Renamed `maxTotal`: the old key is refused at compile time only. */
    maxTotalMs?: never;
    /**
     * Aborts between attempts and during backoff sleeps - pass the request signal so a cancelled
     * request stops retrying.
     */
    signal?: AbortSignal;
    /**
     * Backoff between attempts, tuned for replica lag.
     *
     * @default { strategy: RetryBackoffStrategies.EXPONENTIAL, initialDelay: { value: 50, unit: DurationUnits.MILLISECOND }, maxDelay: { value: 500, unit: DurationUnits.MILLISECOND }, jitter: RetryJitterModes.EQUAL }
     */
    backoff?: IRetryBackoffOptions;
    /**
     * Retry while false. With none given, `findOne` and `findById` retry on a null row and `find` on an empty list.
     */
    until?: (result: TResult) => boolean;
}
```

Source: `packages/kernel/src/repositories/common/types/options.ts`

## `IRemoteRepositoryMetadata`

*interface*

`RepositoryTypes.REMOTE` - data behind another service's API: a datasource and no model.

```ts
export interface IRemoteRepositoryMetadata<DataSource extends IDataSource = IDataSource> extends IBaseRepositoryMetadata<DataSource> {
    type: typeof RepositoryTypes.REMOTE;
    model?: never;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/persistence.ts`

## `IRepositoryBinding`

*interface*

Links a model to the repository and datasource that serve it, each given as a value or a resolver.

```ts
export interface IRepositoryBinding<Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource> {
    model: TValueOrResolver<TClass<Model>>;
    repository: TValueOrResolver<TDecoratorTarget<IRepository>>;
    dataSource: TValueOrResolver<string | TDecoratorTarget<DataSource>>;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/persistence.ts`

## `IRepositoryMetadata`

*interface*

`RepositoryTypes.MODEL` - a model this application declares.

```ts
export interface IRepositoryMetadata<Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource> extends IBaseRepositoryMetadata<DataSource> {
    /** @default RepositoryTypes.MODEL */
    type?: typeof RepositoryTypes.MODEL;
    model: TValueOrResolver<TClass<Model>>;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/persistence.ts`

## `IRepositoryMixin`

*interface*

Mixin contract for registering datasources and repositories on the application.

```ts
export interface IRepositoryMixin {
    /** The options are checked against the ones the class declares. */
    dataSource<Base extends IDataSource>(target: TClass<Base>, opts?: TMixinOpts<TOptionsOf<Base>>): Binding<Base>;
    repository<Base extends IBaseRepository>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
}
```

Source: `packages/kernel/src/mixins/common/types.ts`

## `IRequestedExtra`

*interface*

One entry of `x-request-extra`: `name`, `-name` (a default switched off), `-*` (every default off) or `name(key,key)`.

```ts
export interface IRequestedExtra {
    name: string;
    isExcluded: boolean;
    keys?: Array<string>;
}
```

Source: `packages/kernel/src/controllers/rest/extras.ts`

## `IResolvedRepositoryMetadata`

*interface*

Resolved repository metadata after lazy evaluation.

```ts
export interface IResolvedRepositoryMetadata<Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource> {
    type?: TRepositoryType;
    model?: TClass<Model>;
    dataSource?: string | TClass<DataSource>;
    operationScope?: TRepositoryOperationScope;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/persistence.ts`

## `IRESTApplication`

*interface*

The REST application contract: `IApplication` plus the component, controller, repository, service and static-serve registration mixins.

```ts
export interface IRESTApplication extends IApplication, IComponentMixin, IControllerMixin, IRepositoryMixin, IServiceMixin, IStaticServeMixin {
}
```

Source: `packages/kernel/src/applications/common/types/application.ts`

## `IRESTControllerMetadata`

*interface*

Metadata of a REST controller; `transport` may be left out.

```ts
export interface IRESTControllerMetadata extends IBaseControllerMetadata {
    path: string;
    transport?: typeof ControllerTransports.REST;
}

interface IBaseControllerMetadata extends IArtifactRegistrationOptions {
    tags?: string[];
    description?: string;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/controller.ts`

## `IRestorableRepository`

*interface*

Interface for a repository that can undo a soft delete.

```ts
export interface IRestorableRepository<TDataObject extends object = object, ExtraOptions extends IExtraOptions = IExtraOptions> extends IBaseRepository {
    restoreById<R = TDataObject>(opts: {
        id: IdType;
        options?: ExtraOptions & {
            shouldReturn?: boolean;
        };
    }): Promise<TCount & {
        data: TNullable<R>;
    }>;
    restoreBy<R = TDataObject>(opts: {
        where: TWhere<TDataObject>;
        options?: ExtraOptions & {
            shouldReturn?: boolean;
            force?: boolean;
        };
    }): Promise<TCount & {
        data: TNullable<Array<R>>;
    }>;
}
```

Source: `packages/kernel/src/repositories/common/types/contracts.ts`

## `IRPCMetadata`

*interface*

Metadata of one gRPC method on a controller.

```ts
export interface IRPCMetadata {
    /** Proto method name. */
    name: string;
    /** RPC method type (unary, server_streaming, etc.). */
    method: TGRPCMethod;
    /** Authentication config for this RPC method. */
    authenticate?: {
        strategies?: TAuthStrategy[];
        mode?: TAuthMode;
    };
    /** Authorization spec(s) for this RPC method. */
    authorize?: IAuthorizationSpec | IAuthorizationSpec[];
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/controller.ts`

## `ISearchableDataSourceCapabilities`

*interface*

Capabilities of a search datasource. Each `search` flag tells whether the engine supports that feature.

```ts
export interface ISearchableDataSourceCapabilities extends IDataSourceCapabilities {
    search?: {
        /** Vector / semantic / hybrid search (search engines). */
        vector?: boolean;
        /** Batched multi-query search across collections. */
        multi?: boolean;
        /** Merged (union) result set across a multi-search. */
        union?: boolean;
        /** Synonym sets (multi-way / one-way). */
        synonyms?: boolean;
    };
}
```

Source: `packages/kernel/src/datasources/common/types.ts`

## `IServiceAssertionClaims`

*interface*

The request binding, following RFC 9449's `htm`/`htu`. A captured assertion cannot be replayed
against a different method or path.

`htu` is the percent-ENCODED pathname on both ends. Compare it against
`new URL(context.req.url).pathname`, never `context.req.path` - Hono hands that one back DECODED,
so any route carrying a space or a non-ASCII slug would never match what the caller signed.

```ts
export interface IServiceAssertionClaims extends JWTPayload {
    htm: string;
    htu: string;
}
```

Source: `packages/kernel/src/auth/authenticate/common/types/service.ts`

## `IServiceAuthOptions`

*interface*

Service-to-service authentication: an Ed25519 assertion per request, verified against the caller's JWKS.

```ts
export interface IServiceAuthOptions<E extends Env = Env> {
    /** What this service calls itself: the `iss` it stamps, and the `aud` it demands. */
    name: string;
    /**
     * Present only on a service that CALLS OUT. Absent means verify-only, and no certs route is
     * mounted - which is the common case, since most services are called and never call.
     */
    keys?: {
        driver: TJWKSKeyDriver;
        format: TJWKSKeyFormat;
        /** PEM or JWK by `format`; content for the `text` driver, a path for `file`. */
        private: string;
        public: string;
        kid?: string;
    };
    /**
     * Caller name to its JWKS url. THIS IS ALSO THE ALLOWLIST - a name absent from the map cannot
     * call, and an empty map correctly allows nobody.
     *
     * The bare-string form is the common case. The object form exists to widen the accepted age for
     * ONE caller: a nightly batch may legitimately need more slack than an interactive service, and
     * granting it per caller keeps the concession named and visible in config.
     */
    callers?: Record<string, TServiceCallerEntry>;
    /** Where the certs route is mounted. */
    rest?: {
        /** @default '/svc-certs' */
        path: string;
    };
    /**
     * How long the assertions this service MINTS stay valid. Only meaningful where `keys` is set.
     *
     * @default { value: 60, unit: DurationUnits.SECOND }
     */
    signLifetime?: IDuration;
    /** Renamed `signLifetime`: the old key is refused at compile time only. */
    signLifetimeSeconds?: never;
    /**
     * The oldest assertion this service ACCEPTS, measured from `iat`.
     *
     * Deliberately separate from `signLifetime`, and deliberately not requestable by the
     * caller. The caller already controls `exp` - it signs the token - so this is the only bound that
     * survives a compromised caller. A per-caller override belongs in {@link callers}, never in the
     * assertion.
     *
     * Composes with `clockTolerance`: the real acceptance window is the sum of the two.
     *
     * @default { value: 60, unit: DurationUnits.SECOND }
     */
    acceptMaxAge?: IDuration;
    /** Renamed `acceptMaxAge`: the old key is refused at compile time only. */
    acceptMaxAgeSeconds?: never;
    /**
     * Clock skew allowance. A SECURITY knob, not an operational one.
     *
     * Its job is the future case: two machines never agree to the second, and without it a caller one
     * second ahead is refused outright. But it also widens the REPLAY window second for second - a
     * callee accepting an `iat` 5s in its own future keeps accepting that token for the rest of the
     * window too. Measured at the defaults: 65s accepted on our clock, 70s of wall-clock life for a
     * capture minted by a caller running the full tolerance fast.
     *
     * @default { value: 5, unit: DurationUnits.SECOND }
     */
    clockTolerance?: IDuration;
    /** Renamed `clockTolerance`: the old key is refused at compile time only. */
    clockToleranceSeconds?: never;
    jwks?: {
        /** @default { value: 10, unit: DurationUnits.MINUTE } */
        cacheMaxAge?: IDuration;
        /** Renamed `cacheMaxAge`: the old key is refused at compile time only. */
        cacheMaxAgeMs?: never;
        /** @default { value: 30, unit: DurationUnits.SECOND } */
        cooldown?: IDuration;
        /** Renamed `cooldown`: the old key is refused at compile time only. */
        cooldownMs?: never;
        /** Exact origins (`http://identity-service`, `http://10.0.0.5:8080`) that may serve a caller's key set over `http:`. Unset means `https:` or loopback only. */
        trusted?: TTrustedOrigin[];
    };
    /**
     * WHO a verified assertion acts as. The framework has already proven the caller; this only maps a
     * caller name onto an application principal. Return `null` to refuse a caller the allowlist
     * admits but the application does not recognise.
     */
    resolvePrincipal: (opts: {
        issuer: string;
        context: TContext<E, string>;
    }) => TValueOrPromise<TNullable<IAuthUser>>;
}
```

Source: `packages/kernel/src/auth/authenticate/common/types/service.ts`

## `IServiceMixin`

*interface*

Mixin contract for registering services on the application.

```ts
export interface IServiceMixin {
    service<Base extends IService>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base>;
}
```

Source: `packages/kernel/src/mixins/common/types.ts`

## `IStaticServeMixin`

*interface*

Mixin contract for serving a static folder; `restPath` is the URL path it is served under.

```ts
export interface IStaticServeMixin {
    static(opts: {
        restPath?: string;
        folderPath: string;
    }): IApplication;
}
```

Source: `packages/kernel/src/mixins/common/types.ts`

## `ITransaction`

*interface*

Neutral transaction handle - the minimum shape every connector's transaction satisfies.

```ts
export interface ITransaction {
    isActive: boolean;
    commit(): Promise<void>;
    rollback(): Promise<void>;
}
```

Source: `packages/kernel/src/datasources/common/types.ts`

## `ITransactionOptions`

*interface*

Neutral transaction options - isolation levels are engine vocabulary, so `isolationLevel` stays
a loose string here and connectors narrow it in their own `ITransactionOptions` extension.

```ts
export interface ITransactionOptions {
    isolationLevel?: string;
}
```

Source: `packages/kernel/src/datasources/common/types.ts`

## `IVirtualColumn`

*interface*

A column the server computes: named by a client in `fields`, read only, never selected unless named.

```ts
export interface IVirtualColumn {
    /** The expression, built with the model's own table; it is evaluated inside the query that reads the row. */
    sql: (opts: {
        table: Readonly<Record<string, unknown>>;
    }) => unknown;
    /** How the value is decoded; any other type is refused at boot. */
    type: TVirtualColumnType;
}
```

Source: `packages/kernel/src/helpers/inversion/common/types/model.ts`

## `IWithReadRetry`

*interface*

Intersected into READ verb signatures only - a write verb's options type has no `retry`, so an
inline `{ retry }` fails to compile and a pre-built object carrying it is inert.

```ts
export interface IWithReadRetry<TResult> {
    retry?: IReadRetryOptions<TResult>;
}
```

Source: `packages/kernel/src/repositories/common/types/options.ts`

## `IWithTransaction`

*interface*

Neutral transaction association - postgres narrows to its own `IDatabaseTransaction` (via `AbstractPostgresDataSource.isDatabaseTransaction`) where it needs `.connector`.

```ts
export interface IWithTransaction {
    transaction?: ITransaction;
}
```

Source: `packages/kernel/src/repositories/common/types/options.ts`

## `JOSEStandards`

*class*

The token standards the JWT service can use: `JWS` (shared-secret signing) or `JWKS` (key-pair signing, published or fetched as a key set).

```ts
export declare class JOSEStandards extends ConstClass {
    static readonly JWS = "JWS";
    static readonly JWKS = "JWKS";
}
```

Source: `packages/kernel/src/auth/authenticate/common/constants/jose.ts`

## `JWKSAlgorithms`

*class*

The signing algorithms a JWKS issuer supports.

```ts
export declare class JWKSAlgorithms extends ConstClass {
    static readonly ES256 = "ES256";
    static readonly RS256 = "RS256";
    static readonly EDDSA = "EdDSA";
}
```

Source: `packages/kernel/src/auth/authenticate/common/constants/jose.ts`

## `JWKSKeyDrivers`

*class*

Where JWKS key material comes from: inline `text` content or a `file` path.

```ts
export declare class JWKSKeyDrivers extends ConstClass {
    static readonly TEXT = "text";
    static readonly FILE = "file";
}
```

Source: `packages/kernel/src/auth/authenticate/common/constants/jose.ts`

## `JWKSKeyFormats`

*class*

Encoding of JWKS key material: `pem` or `jwk`.

```ts
export declare class JWKSKeyFormats extends ConstClass {
    static readonly PEM = "pem";
    static readonly JWK = "jwk";
}
```

Source: `packages/kernel/src/auth/authenticate/common/constants/jose.ts`

## `JWKSModes`

*class*

The role a JWKS setup plays: `issuer` signs tokens, `verifier` checks them against a remote key set.

```ts
export declare class JWKSModes extends ConstClass {
    static readonly ISSUER = "issuer";
    static readonly VERIFIER = "verifier";
}
```

Source: `packages/kernel/src/auth/authenticate/common/constants/jose.ts`

## `LimitSchema`

*const*

Maximum number of rows; a non-negative integer.

```ts
export declare const LimitSchema: z.ZodOptional<z.ZodNumber>;
```

Source: `packages/kernel/src/repositories/query-schemas/index.ts`

## `LockStrengths`

*class*

PostgreSQL row-level lock strengths for SELECT ... FOR &lt;strength>.

```ts
export declare class LockStrengths extends ConstClass {
    static readonly UPDATE = "update";
    static readonly NO_KEY_UPDATE = "no key update";
    static readonly SHARE = "share";
    static readonly KEY_SHARE = "key share";
}
```

Source: `packages/kernel/src/repositories/common/constants.ts`

## `MetadataKeys`

*const*

Reflect metadata keys: the inversion package keys plus the IGNIS keys for controllers, routes, models, datasources, repositories, artifacts and `@provide` methods.

```ts
export declare const MetadataKeys: {
    PROPERTIES: symbol;
    INJECT: symbol;
    BINDING_KEY: symbol;
} & {
    CONTROLLER: symbol;
    CONTROLLER_REST_ROUTE: symbol;
    CONTROLLER_GRPC_ROUTE: symbol;
    MODEL: symbol;
    DATASOURCE: symbol;
    REPOSITORY: symbol;
    ARTIFACT: symbol;
    PROVIDES: symbol;
};
```

Source: `packages/kernel/src/helpers/inversion/common/keys.ts`

## `MigrationStatuses`

*class*

Database migration statuses.

```ts
export declare class MigrationStatuses {
    static readonly UNKNOWN = "000_UNKNOWN";
    static readonly SUCCESS = "302_SUCCESS";
    static readonly FAIL = "500_FAIL";
    static readonly SCHEME_SET: Set<string>;
    static isValid(scheme: string): boolean;
}
```

Source: `packages/kernel/src/common/statuses/migration.ts`

## `ModelAuthorization`

*class*

The authorize settings of the registered models: which model declares which principal.

```ts
export declare class ModelAuthorization {
    private readonly models;
    constructor(opts: {
        models: {
            list(): ReadonlyMap<string, IModelRegistryEntry>;
        };
    });
    /** Principals across all models that declare an authorize setting, in registry order. */
    principals(opts: {
        format: typeof AuthorizeModelFormats.ARRAY;
    }): string[];
    principals(opts: {
        format: typeof AuthorizeModelFormats.RECORD;
    }): Record<string, string>;
    /** A format read from config: refused with an error when it is neither `array` nor `record`. */
    principals(opts: {
        format: TAuthorizeModelFormat;
    }): string[] | Record<string, string>;
    /** The authorize setting of every model that declares one, with its registry entry, in registry order. */
    settings(opts: {
        format: typeof AuthorizeModelFormats.ARRAY;
    }): Array<{
        name: string;
        authorize: IModelAuthorizeSettings;
        entry: IModelRegistryEntry;
    }>;
    settings(opts: {
        format: typeof AuthorizeModelFormats.RECORD;
    }): Record<string, {
        authorize: IModelAuthorizeSettings;
        entry: IModelRegistryEntry;
    }>;
    settings(opts: {
        format: TAuthorizeModelFormat;
    }): Array<{
        name: string;
        authorize: IModelAuthorizeSettings;
        entry: IModelRegistryEntry;
    }> | Record<string, {
        authorize: IModelAuthorizeSettings;
        entry: IModelRegistryEntry;
    }>;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/model.registry.ts`

## `ModelTypes`

*class*

What `@model` declares. Only ENTITY (a table-backed model) exists; `type` may be left out.

```ts
export declare class ModelTypes extends ConstClass {
    static readonly ENTITY = "entity";
}
```

Source: `packages/kernel/src/models/common/constants.ts`

## `notFoundHandler`

*const*

Builds the application not-found handler: a 404 JSON body carrying the request id, path and url. It does not log; install {@link notFoundLogger}.

```ts
export declare const notFoundHandler: () => NotFoundHandler;
```

Source: `packages/kernel/src/middlewares/not-found/not-found.middleware.ts`

## `notFoundLogger`

*const*

Logs, at warn level on `logger` (console when omitted), a request that matched no route and whose final answer is still a 404.
Install it before a middleware that may replace the 404 (a 405), so one request leaves one line.

```ts
export declare const notFoundLogger: (opts: {
    logger?: ILogger;
}) => MiddlewareHandler;
```

Source: `packages/kernel/src/middlewares/not-found/not-found.middleware.ts`

## `NumberIdType`

*type*

Numeric entity id.

```ts
export type NumberIdType = number;
```

Source: `packages/kernel/src/models/common/types/id.ts`

## `OffsetSchema`

*const*

Number of rows to offset; a non-negative integer.

```ts
export declare const OffsetSchema: z.ZodOptional<z.ZodNumber>;
```

Source: `packages/kernel/src/repositories/query-schemas/index.ts`

## `OpenAPIResponse`

*class*

OpenAPI response builders: the JSON and HTML bodies of a route, and the error bodies every route shares.

```ts
export declare class OpenAPIResponse {
    /** Creates HTML content configuration for OpenAPI documentation. */
    static htmlContent(opts: {
        description: string;
        required?: boolean;
    }): {
        description: string;
        content: {
            'text/html': {
                schema: z.ZodString;
            };
        };
        required: boolean;
    };
    /** Creates HTML response configuration for OpenAPI documentation. */
    static html(opts: {
        description: string;
        required?: boolean;
    }): {
        200: {
            description: string;
            content: {
                'text/html': {
                    schema: z.ZodString;
                };
            };
            required: boolean;
        };
        '4XX': {
            description: string;
            content: {
                "application/json": {
                    schema: z.ZodObject<{
                        statusCode: z.ZodOptional<z.ZodNumber>;
                        message: z.ZodString;
                        normalized: z.ZodOptional<z.ZodObject<{
                            text: z.ZodString;
                            code: z.ZodString;
                            args: z.ZodRecord<z.ZodString, z.ZodAny>;
                        }, z.core.$strip>>;
                        extra: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                        requestId: z.ZodOptional<z.ZodString>;
                        details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                    }, z.core.$strip>;
                };
            };
            required: boolean | undefined;
        };
        '5XX': {
            description: string;
            content: {
                "application/json": {
                    schema: z.ZodObject<{
                        statusCode: z.ZodOptional<z.ZodNumber>;
                        message: z.ZodString;
                        normalized: z.ZodOptional<z.ZodObject<{
                            text: z.ZodString;
                            code: z.ZodString;
                            args: z.ZodRecord<z.ZodString, z.ZodAny>;
                        }, z.core.$strip>>;
                        extra: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                        requestId: z.ZodOptional<z.ZodString>;
                        details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                    }, z.core.$strip>;
                };
            };
            required: boolean | undefined;
        };
    };
    static jsonContent<T extends z.ZodType>(opts: {
        schema: T;
        description: string;
        required?: boolean;
    }): {
        description: string;
        content: {
            "application/json": {
                schema: T;
            };
        };
        required: boolean | undefined;
    };
    /** The JSON error body of a route, under `4XX` and `5XX` - the range keys OpenAPI accepts. */
    static errors(): {
        '4XX': {
            description: string;
            content: {
                "application/json": {
                    schema: z.ZodObject<{
                        statusCode: z.ZodOptional<z.ZodNumber>;
                        message: z.ZodString;
                        normalized: z.ZodOptional<z.ZodObject<{
                            text: z.ZodString;
                            code: z.ZodString;
                            args: z.ZodRecord<z.ZodString, z.ZodAny>;
                        }, z.core.$strip>>;
                        extra: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                        requestId: z.ZodOptional<z.ZodString>;
                        details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                    }, z.core.$strip>;
                };
            };
            required: boolean | undefined;
        };
        '5XX': {
            description: string;
            content: {
                "application/json": {
                    schema: z.ZodObject<{
                        statusCode: z.ZodOptional<z.ZodNumber>;
                        message: z.ZodString;
                        normalized: z.ZodOptional<z.ZodObject<{
                            text: z.ZodString;
                            code: z.ZodString;
                            args: z.ZodRecord<z.ZodString, z.ZodAny>;
                        }, z.core.$strip>>;
                        extra: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                        requestId: z.ZodOptional<z.ZodString>;
                        details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                    }, z.core.$strip>;
                };
            };
            required: boolean | undefined;
        };
    };
    static json<ContentSchema extends z.ZodType, HeaderSchema extends TResponseHeaders | undefined = undefined>(opts: TJSONResponseOpts<ContentSchema, HeaderSchema>): {
        '4XX': {
            description: string;
            content: {
                "application/json": {
                    schema: z.ZodObject<{
                        statusCode: z.ZodOptional<z.ZodNumber>;
                        message: z.ZodString;
                        normalized: z.ZodOptional<z.ZodObject<{
                            text: z.ZodString;
                            code: z.ZodString;
                            args: z.ZodRecord<z.ZodString, z.ZodAny>;
                        }, z.core.$strip>>;
                        extra: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                        requestId: z.ZodOptional<z.ZodString>;
                        details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                    }, z.core.$strip>;
                };
            };
            required: boolean | undefined;
        };
        '5XX': {
            description: string;
            content: {
                "application/json": {
                    schema: z.ZodObject<{
                        statusCode: z.ZodOptional<z.ZodNumber>;
                        message: z.ZodString;
                        normalized: z.ZodOptional<z.ZodObject<{
                            text: z.ZodString;
                            code: z.ZodString;
                            args: z.ZodRecord<z.ZodString, z.ZodAny>;
                        }, z.core.$strip>>;
                        extra: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                        requestId: z.ZodOptional<z.ZodString>;
                        details: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>;
                    }, z.core.$strip>;
                };
            };
            required: boolean | undefined;
        };
        200: {
            description: string;
            content: {
                "application/json": {
                    schema: ContentSchema;
                };
            };
            required: boolean | undefined;
        } | {
            description: string;
            content: {
                "application/json": {
                    schema: ContentSchema;
                };
            };
            required: boolean | undefined;
            headers: NonNullable<HeaderSchema>;
        };
    };
}

/** Map of header names to Header Objects */
type TResponseHeaders = Record<string, THeaderObject>;

/** OpenAPI Header Object format */
type THeaderObject = {
    description?: string;
    schema: {
        type: string;
        examples?: Array<string>;
    };
};

type TJSONResponseOpts<T extends z.ZodType, H extends TResponseHeaders | undefined> = {
    schema: T;
    description?: string;
    required?: boolean;
    headers?: H;
};
```

Source: `packages/kernel/src/models/common/schemas.ts`

## `OpenAPISchema`

*class*

OpenAPI schema builders for the parts of a route that every controller repeats.

```ts
export declare class OpenAPISchema {
    /** The path params `{ id }` of a route; `idType` types `id`. */
    static idParams<T extends keyof typeof ID_SCHEMAS>(opts: {
        idType: T;
    }): z.ZodObject<{
        id: {
            readonly string: z.ZodString;
            readonly number: z.ZodCoercedNumber<unknown>;
        }[T];
    }, z.core.$strip>;
    static requiredString(opts?: {
        min?: number;
        max?: number;
        fixed?: number;
    }): z.ZodString;
}

/** The `id` path param of each id type. */
declare const ID_SCHEMAS: {
    readonly string: z.ZodString;
    readonly number: z.ZodCoercedNumber<unknown>;
};
```

Source: `packages/kernel/src/models/common/schemas.ts`

## `OrderBySchema`

*const*

Sort order: an array of strings such as `'createdAt ASC'`.

```ts
export declare const OrderBySchema: z.ZodOptional<z.ZodArray<z.ZodString>>;
```

Source: `packages/kernel/src/repositories/query-schemas/index.ts`

## `patch`

*const*

PATCH route decorator. Equivalent to @api but automatically sets method to 'patch'.

```ts
export declare const patch: <RESTRouteConfigType extends Omit<IAuthRouteConfig, 'method'>>(opts: {
    configs: RESTRouteConfigType;
}) => (target: object, propertyKey: string | symbol, _descriptor: PropertyDescriptor) => void;
```

Source: `packages/kernel/src/decorators/routes/rest.ts`

## `PersistableCRUDController`

*class*

Write tier: create / updateById / updateBy / deleteById / deleteBy, and the restore verbs for a repository that has them. Inherits the read verbs.

```ts
export declare abstract class PersistableCRUDController<TEntity extends AbstractEntity<TAnyObjectSchema> = AbstractEntity<TAnyObjectSchema>, RouteEnv extends Env = Env, RouteSchema extends Schema = {}, BasePath extends string = '/', ConfigurableOptions extends object = {}, TDataObject extends object = TEntityDataObject<TEntity>, TPersistObject extends object = TEntityPersistObject<TEntity>> extends ReadableCRUDController<TEntity, RouteEnv, RouteSchema, BasePath, ConfigurableOptions, TDataObject, TPersistObject> {
    /** POST / */
    create(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<import("../../index.ts").TJSONResponse<unknown, 201>>;
    /**
     * 400 when the validated body leaves no field to write - `{}`, or only keys the body schema drops.
     * The repository would otherwise fail with a 500.
     */
    assertNonEmptyUpdate(opts: {
        scope: string;
        data: object;
    }): void;
    /** PATCH /:id */
    updateById(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<import("../../index.ts").TJSONResponse<unknown, 200>>;
    /** PATCH / */
    updateBy(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<Response>;
    /** DELETE /:id */
    deleteById(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<import("../../index.ts").TJSONResponse<unknown, 200>>;
    /** DELETE / */
    deleteBy(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<Response>;
    /** POST /:id/restore */
    restoreById(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<import("../../index.ts").TJSONResponse<unknown, 200>>;
    /** POST /restore */
    restoreBy(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<Response>;
}
```

Source: `packages/kernel/src/controllers/factory/crud/persistable.ts`

## `post`

*const*

POST route decorator. Equivalent to @api but automatically sets method to 'post'.

```ts
export declare const post: <RESTRouteConfigType extends Omit<IAuthRouteConfig, 'method'>>(opts: {
    configs: RESTRouteConfigType;
}) => (target: object, propertyKey: string | symbol, _descriptor: PropertyDescriptor) => void;
```

Source: `packages/kernel/src/decorators/routes/rest.ts`

## `PostgresErrorCodes`

*const*

PostgreSQL SQLSTATE codes representing a CLIENT error (HTTP 400) - caused by the request/data, not a server fault. @see https://www.postgresql.org/docs/current/errcodes-appendix.html

```ts
export declare const PostgresErrorCodes: {
    readonly DATA_EXCEPTION: '22000';
    readonly STRING_DATA_TOO_LONG: '22001';
    readonly NUMERIC_VALUE_OUT_OF_RANGE: '22003';
    readonly NULL_VALUE_NOT_ALLOWED: '22004';
    readonly INVALID_DATETIME_FORMAT: '22007';
    readonly DATETIME_FIELD_OVERFLOW: '22008';
    readonly INVALID_TIME_ZONE_DISPLACEMENT_VALUE: '22009';
    readonly SUBSTRING_ERROR: '22011';
    readonly DIVISION_BY_ZERO: '22012';
    readonly INVALID_PARAMETER_VALUE: '22023';
    readonly INVALID_ESCAPE_SEQUENCE: '22025';
    readonly STRING_DATA_LENGTH_MISMATCH: '22026';
    readonly DUPLICATE_JSON_OBJECT_KEY_VALUE: '22030';
    readonly INVALID_JSON_TEXT: '22032';
    readonly FLOATING_POINT_EXCEPTION: '22P01';
    readonly INVALID_TEXT_REPRESENTATION: '22P02';
    readonly INVALID_BINARY_REPRESENTATION: '22P03';
    readonly UNTRANSLATABLE_CHARACTER: '22P05';
    readonly INTEGRITY_CONSTRAINT_VIOLATION: '23000';
    readonly RESTRICT_VIOLATION: '23001';
    readonly NOT_NULL_VIOLATION: '23502';
    readonly FOREIGN_KEY_VIOLATION: '23503';
    readonly UNIQUE_VIOLATION: '23505';
    readonly CHECK_VIOLATION: '23514';
    readonly EXCLUSION_VIOLATION: '23P01';
    readonly WITH_CHECK_OPTION_VIOLATION: '44000';
};
```

Source: `packages/kernel/src/middlewares/app-error/definition.ts`

## `PostgresErrors`

*class*

Finds the Postgres error in a thrown value, through the `cause` chain an ORM builds around a driver error. The error handler uses it; so can your code.

```ts
export declare class PostgresErrors {
    /** How many `cause` hops the walk follows: the thrown error is hop 0, so an error 10 hops down is found and one 11 hops down is not. */
    static readonly MAX_DEPTH = 10;
    /** Reads one property and never throws: a getter that throws, or a Proxy trap that does, reads as `undefined`. */
    private static read;
    /** The first spelling of a field that holds a string, or `undefined`. */
    private static readString;
    /** Normalizes one driver error into the result type, or `undefined` when its `code` is not a SQLSTATE. */
    private static normalize;
    /**
     * Finds the Postgres error in a thrown value, looking through `cause` (an ORM wraps the driver error, sometimes more than once). The outermost error with a SQLSTATE `code` wins.
     * Never throws: a value that is not an object, a cycle, a getter that throws and a Proxy all end in `undefined`.
     */
    static find(opts: {
        error: unknown;
    }): IPostgresError | undefined;
}
```

Source: `packages/kernel/src/middlewares/app-error/postgres-errors.ts`

## `put`

*const*

PUT route decorator. Equivalent to @api but automatically sets method to 'put'.

```ts
export declare const put: <RESTRouteConfigType extends Omit<IAuthRouteConfig, 'method'>>(opts: {
    configs: RESTRouteConfigType;
}) => (target: object, propertyKey: string | symbol, _descriptor: PropertyDescriptor) => void;
```

Source: `packages/kernel/src/decorators/routes/rest.ts`
