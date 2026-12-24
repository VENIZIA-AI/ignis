---
title: "@venizia/ignis (4 of 4)"
description: "Every export of @venizia/ignis, from the built declarations (generated)."
---

# `@venizia/ignis (4 of 4)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 4 of 4 of [`@venizia/ignis`](/references/api/venizia-ignis).

## `ServerApplication`

*class*

Adds the listening server (`Bun.serve`) on top of `RESTApplication` - the only layer that touches a socket, so it is the layer that stays out of the browser-pure kernel.

```ts
export declare abstract class ServerApplication<AppEnv extends Env = Env, AppSchema extends Schema = {}, BasePath extends string = '/'> extends RESTApplication<AppEnv, AppSchema, BasePath> implements IServerApplication<AppEnv, AppSchema, BasePath> {
    /** Which runtime is underneath, and the socket once one is bound. Both live here, not on `RESTApplication`: a browser Worker has neither. `start()` refuses to run unless this is Bun. */
    protected runtime: "bun" | undefined;
    protected serverInstance?: TBunServerInstance;
    /** Aborted as the application starts to stop; bound as `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL`. */
    private readonly stopping;
    /** The latest `start()`, and the `stop()` that runs or last ran. */
    private startRun?;
    private stopRun?;
    private isStartRunning;
    private isStopRunning;
    /** The server while it stops: since when (`performance.now()`), and what resolves once its requests are done. */
    private closing?;
    /** Widened by this layer, which is the only one that binds a socket. Assigned by the base constructor - `declare` so no field initializer runs here and overwrites it with `undefined`. */
    protected configs: IServerApplicationConfigs;
    /**
     * The address resolution the kernel deliberately does not do: `host` and `port` mean nothing to a
     * host with no socket, and resolving them there silently configured every browser Worker with
     * `localhost:3000`. Env is the fallback, explicit config always wins.
     */
    constructor(opts: {
        scope: string;
        config: IServerApplicationConfigs;
    });
    private assertShutdownTimeout;
    private readShutdownTimeout;
    /** The longest either port waits for its requests before it cuts them: the server's, or the native gRPC port's. */
    private readCutAfterMs;
    /** Both routers are `OpenAPIHono` (see `createRouter`). */
    protected server: {
        hono: OpenAPIHono<AppEnv, AppSchema, BasePath>;
    };
    protected rootRouter: OpenAPIHono<AppEnv, AppSchema, BasePath>;
    /** Always an `OpenAPIHono`, whatever else is loaded: the API reference reads `rootRouter.openAPIRegistry`. */
    protected createRouter(opts: {
        strict: boolean;
    }): OpenAPIHono<AppEnv, AppSchema, BasePath>;
    getServer(): OpenAPIHono<AppEnv, AppSchema, BasePath>;
    getRootRouter(): OpenAPIHono<AppEnv, AppSchema, BasePath>;
    /** `configs.projectRoot` wins, else the process cwd. The value is bound AND handed to `Modular`, so every peer lookup (optional modules, the gRPC adapter) resolves under it - a compiled binary sets it to where its `node_modules` really is. */
    getProjectRoot(): string;
    getProjectConfigs(): IServerApplicationConfigs;
    getServerHost(): string;
    getServerPort(): number;
    getServerAddress(): string;
    /** `configs.server` with unset keys dropped, so a missing option keeps Bun's default instead of passing `undefined`. */
    protected getServerRuntimeOptions(): Pick<Bun.Serve.Options<undefined>, 'idleTimeout' | 'maxRequestBodySize'>;
    /** What `start()` checks. A seam for the guard's test: the `Bun` global cannot be hidden from inside Bun. */
    protected getRuntimeSnapshot(): IRuntimeSnapshot;
    getServerInstance<T extends TBunServerInstance = TBunServerInstance>(): T | undefined;
    protected startBunModule(): Promise<Bun.Server<undefined>>;
    /** A post-start hook that has not begun when `stop()` is called does not run. */
    registerPostStartHook(opts: {
        identifier: string;
        hook: () => TValueOrPromise<void>;
    }): void;
    /**
     * A post-stop hook runs once, at the first `stop()` after it is registered. It must not await `stop()`: that call
     * waits for the stop the hook is part of.
     */
    registerPostStopHook(opts: {
        identifier: string;
        hook: () => TValueOrPromise<void>;
    }): void;
    /**
     * An application that was stopped does not start again: its shutdown signal is aborted, so a new one is created.
     * The refusal comes before everything `start()` does; what an override does before `super.start()` still runs.
     *
     * A `stop()` called before this resolves makes it reject, after the post-stop hooks registered meanwhile ran and
     * the datasources closed. A start hook already running goes on: what it opens after an await is its own to close.
     */
    start(): Promise<void>;
    /** A step that has not begun when `stop()` is called does not run: what it would open could outlive that stop. */
    protected runBootSequence(opts: {
        steps: IBootSequenceStep[];
    }): Promise<void>;
    private runStart;
    /**
     * Ends a start that `stop()` interrupted: waits for that stop, stops again for what was opened and registered since,
     * then rejects. The cause is what a stop failed with, else what the start failed with.
     */
    private abandonStart;
    private assertNotStopped;
    /**
     * The shutdown signal aborts, the server stops taking requests, then the post-stop hooks run, then the requests in flight end or are cut, then
     * the datasources close - even when the server fails to, so a stopped application holds no connection. A call made
     * while a stop runs waits for that one.
     */
    stop(): Promise<void>;
    /** The stop that runs, else a new one. */
    private stopOnce;
    private runStop;
    /** Set once `installShutdownSignals` ran; holds the way back, so a second call is a no-op. */
    protected shutdownSignals?: {
        uninstall: () => void;
    };
    /**
     * Stops the application on a signal (SIGTERM and SIGINT by default), then exits the process.
     * Opt-in: nothing is installed until you call it, usually right after `start()`.
     *
     * - Calls `stop()` once. A second signal while it runs is ignored.
     * - Exits 0 when `stop()` finishes, 1 when it throws or does not finish within `timeout`. A `start()` still
     *   running is waited for first, so it closes what it opened.
     * - Idempotent: calling it again returns the same uninstall function and adds no listener.
     * - Returns an uninstall function that removes the listeners and the pending timeout.
     */
    installShutdownSignals(opts?: IShutdownSignalsOptions): () => void;
    protected stopServer(): Promise<void>;
    /** Stops taking requests. The ones in flight go on, and the time they get counts from here. */
    private beginClosing;
    /**
     * When a signal forces the exit without a `timeout`: after the connections are cut, with the time one datasource
     * gets to close. Post-stop hooks are not counted.
     */
    private readForcedExitMs;
    /** Aborts the shutdown signal, once, in a root frame: its listeners run inside this call. */
    private abortShutdownSignal;
    /**
     * Waits for the requests in flight until the shutdown timeout plus a grace has passed since the server began to
     * stop, or until the post-stop hooks end if that is later, then closes their connections: a handler that never ends
     * would hold `stop()` for ever.
     */
    private closeServer;
}
```

Source: `packages/core-server/src/applications/server.ts`

## `ServerBootSteps`

*class*

The kernel's step names plus the ones only a server runs - the full vocabulary `BaseApplication.getBootSequence()` publishes for `BootSequence.insertAfter`.

```ts
export declare class ServerBootSteps extends BootSteps {
    static readonly PRINT_START_UP_INFO = "printStartUpInfo";
    static readonly VALIDATE_ENVS = "validateEnvs";
    static readonly HYDRATE_SECRETS = "hydrateSecrets";
    static readonly WIRE_SECRET_ROTATABLES = "wireSecretRotatables";
    static readonly VALIDATE_SCOPE_FILTER_SUPPORT = "validateScopeFilterSupport";
}
```

Source: `packages/core-server/src/applications/boot-steps.ts`

## `ServerInfoBindingKeys`

*class*

Container keys of the server info component.

```ts
export declare class ServerInfoBindingKeys {
    static readonly SERVER_INFO_OPTIONS: import("@venizia/ignis-inversion").TBindingKey<IServerInfoOptions>;
}
```

Source: `packages/core-server/src/components/server-info/common/keys.ts`

## `ServerInfoCacheControls`

*class*

`Cache-Control` values the server info controller sends.

```ts
export declare class ServerInfoCacheControls {
    /** A cached server time is a wrong server time: no cache and no service worker may store the answer. */
    static readonly NO_STORE = "no-store";
}
```

Source: `packages/core-server/src/components/server-info/common/constants.ts`

## `ServerInfoComponent`

*class*

Mounts the server info controller: `GET <path>/time`, public, no authentication.

The rule of this component: it carries only data that is safe to publish and does not help an
attacker. No version, runtime, pid, memory or environment - those stay in the gated
`/health/stats`. It is separate from `HealthCheckComponent` on purpose: operators may lock
`/health/*` away, and client features must not depend on it. `/server/info/*` is public by design.

**Example**
```typescript
import { BaseApplication, ServerInfoComponent, type IServerInfoOptions } from '@venizia/ignis';

abstract class App extends BaseApplication {
  preConfigure(): void {
    const options: IServerInfoOptions = { restOptions: { path: '/clock' } };
    this.component(ServerInfoComponent, { options });
  }
}
```

```ts
export declare class ServerInfoComponent extends BaseComponent<IServerInfoOptions> {
    private application;
    constructor(application: BaseApplication);
    /** Options given at the call site win over anything bound earlier, as in `HealthCheckComponent`. */
    configure(opts?: IServerInfoOptions): Promise<void>;
    binding(): void;
}
```

Source: `packages/core-server/src/components/server-info/component.ts`

## `ServerInfoController`

*class*

Serves `GET <path>/time`, a PUBLIC route with no authentication.

Everything this controller answers must be safe to publish and must not help an attacker: a
clock and a time zone, nothing else. No version, runtime, pid, memory or environment - those
belong to the gated `/health/stats`. A new route here needs that same test.

```ts
export declare class ServerInfoController extends BaseRESTController {
    constructor();
    binding(): TValueOrPromise<void>;
}
```

Source: `packages/core-server/src/components/server-info/controller.ts`

## `ServerInfoReporter`

*class*

Assembles what `GET <path>/time` answers. Reads the clock and the process time zone, nothing else.

```ts
export declare class ServerInfoReporter {
    private static readonly MINUTES_PER_HOUR;
    private static readonly MS_PER_SECOND;
    private static readonly MS_PER_MINUTE;
    private static readonly formatters;
    private static getFormatter;
    /** `+07:00` style text for an offset in minutes, positive east of UTC; `+00:00` for UTC itself. */
    static formatUtcOffset(opts: {
        minutes: number;
    }): string;
    /** The process time zone as the runtime resolved it (`TZ`, or the host setting). */
    static resolveTimeZone(): string;
    /**
     * Every field comes from the one `now`, so `server.iso`, `server.epoch` and `utc.iso` name the
     * same instant. The offset is read from the zone AT that instant (a DST change moves it), not
     * from the zone's standard offset.
     */
    static buildTime(opts?: {
        now?: Date;
        timeZone?: string;
    }): IServerTime;
}
```

Source: `packages/core-server/src/components/server-info/reporter.ts`

## `ServerInfoRESTPaths`

*class*

Routes of the server info controller, relative to the configured base path.

```ts
export declare class ServerInfoRESTPaths {
    static readonly TIME = "/time";
}
```

Source: `packages/core-server/src/components/server-info/common/rest-paths.ts`

## `ServerLoggerStartup`

*class*

What the server does about logging at startup: an application that chose a provider (`LoggerFactory.use`) keeps it;
one that did not gets Winston, the server's logger, when it is installed. Without Winston (an optional peer of the
helpers) the console stays, which is the default provider everywhere. Any other failure to load Winston (a broken
install, a version mismatch) is reported once on the console: the application must not log to the console in
production without a word.

```ts
export declare class ServerLoggerStartup {
    static selectDefault(): Promise<void>;
}
```

Source: `packages/core-server/src/applications/common/logger-startup.ts`

## `ServiceAssertionSignerService`

*class*

Mints the outgoing assertion, and publishes the public half for callees to verify against.

Only a service that CALLS OUT needs this. `isEnabled()` is false when the application configured
no keys, and the component then mounts no certs route.

```ts
export declare class ServiceAssertionSignerService extends BaseService {
    private readonly options;
    private readonly requestIdGenerator;
    private privateKey?;
    private jwks?;
    /** `signLifetime` in the whole seconds `exp` counts, checked once at construction. */
    private readonly lifetime;
    constructor(options: IServiceAuthOptions);
    isEnabled(): boolean;
    /** `<name>_<rest path without its slash>`, so a rotated mount changes the kid rather than colliding. */
    getKeyId(): string;
    /**
     * The `onRequest` hook of a fetcher that calls `audience`: before EVERY send - each retry attempt included, so the
     * `jti` is fresh - it signs the method and the percent-encoded path of the request and sets the assertion header.
     * `Authorization` is left alone, so the end user's token still travels on the same request.
     *
     * `new NativeFetcher({ name, hooks: { onRequest: signer.createRequestHook({ audience: 'pricing' }) } })`
     */
    createRequestHook(opts: {
        audience: string;
    }): NonNullable<IFetcherHooks['onRequest']>;
    /**
     * One assertion, bound to this exact call.
     *
     * `path` must be the percent-ENCODED pathname - `new URL(target).pathname`. The verifier compares
     * against the same shape, and a decoded path here would fail every route carrying a space or a
     * non-ASCII slug.
     */
    sign(opts: {
        method: string;
        path: string;
        audience: string;
    }): Promise<string>;
    /**
     * The document `/svc-certs` serves, built from the PUBLIC key only.
     *
     * `importSPKI` refuses a private PEM outright, which is what makes the private half unreachable
     * from here by construction rather than by care. The JWK format is deliberately NOT accepted for
     * this path: `importJWK` imports whatever it is handed, and a private JWK marked `"ext": true`
     * round-trips its `d` straight into this document. See `JWKSIssuerTokenService.assertPublicJWK`.
     */
    getPublicJWKS(): Promise<{
        keys: JWK[];
    }>;
    private resolvePrivateKey;
    private readKey;
    private assertEnabled;
}
```

Source: `packages/core-server/src/components/auth/authenticate/services/service/signer.service.ts`

## `ServiceAssertionVerifierService`

*class*

Verifies an incoming service assertion against the CALLER's own JWKS.

What the assertion covers, and nothing else: the HTTP method and the percent-encoded path. It does
NOT cover the query string, any header, or the body. Tenant selectors in particular are usually a
header or a query parameter, so an assertion alone does not authenticate which tenant a call acts
on - the caller allowlist and the application's own scoping have to do that. Stated because the
gap is invisible from the call site.

```ts
export declare class ServiceAssertionVerifierService extends BaseService {
    private readonly options;
    /** One remote key set per caller, kept because `createRemoteJWKSet` owns its own cache. */
    private readonly keySets;
    /** Per-caller accepted age, resolved once alongside its key set. */
    private readonly acceptMaxAges;
    /** The service-wide accepted age and clock tolerance in the seconds `jose` reads, checked once at construction. */
    private readonly defaultAcceptMaxAge;
    private readonly clockTolerance;
    constructor(options: IServiceAuthOptions);
    /**
     * @param path The percent-ENCODED pathname, from `new URL(context.req.url).pathname`. Never
     * `context.req.path` - Hono decodes that one, and the caller signed the encoded form.
     */
    verify(opts: {
        token: string;
        method: string;
        path: string;
    }): Promise<{
        issuer: string;
    }>;
    /**
     * Reads `iss` WITHOUT verifying, only to choose which key set checks the signature. The same value
     * is then enforced as the expected issuer, so a forged `iss` buys nothing beyond selecting the key
     * set that will reject it.
     */
    private readIssuer;
    private resolveKeySet;
    /** The accepted age in the seconds `jose` reads: the caller's own override, then the service default. */
    private readAcceptMaxAge;
    private runVerify;
    private assertRequestBinding;
}
```

Source: `packages/core-server/src/components/auth/authenticate/services/service/verifier.service.ts`

## `ServiceAuthenticationStrategy`

*class*

Proves the CALLING SERVICE, from a per-request Ed25519 assertion verified against that caller's
own JWKS. No identity round trip and no shared password.

It proves which service called, never which user. `resolvePrincipal` is where the application
turns a caller name into one of its own principals.

```ts
export declare class ServiceAuthenticationStrategy<E extends Env = Env> extends BaseHelper implements IAuthenticationStrategy<E> {
    private readonly verifier;
    private readonly options;
    name: string;
    constructor(verifier: ServiceAssertionVerifierService, options: IServiceAuthOptions<E>);
    authenticate(context: TContext<E, string>): Promise<IAuthUser>;
}
```

Source: `packages/core-server/src/components/auth/authenticate/strategies/service.strategy.ts`

## `ServiceCertsController`

*class*

Publishes this service's assertion-signing public key. Mounted only when signing keys are configured.

```ts
export declare class ServiceCertsController extends BaseRESTController {
    private readonly signer;
    constructor(signer: ServiceAssertionSignerService, path: string);
    binding(): TValueOrPromise<void>;
}
```

Source: `packages/core-server/src/components/auth/authenticate/controllers/service-certs/controller.ts`

## `ServiceCertsRouteConfigs`

*const*

Unauthenticated by design: it serves the PUBLIC key a callee needs to verify this service's
assertions. Whoever can reach it learns only which key signs, which is what verification requires.

The schema names public members only. That is documentation, not a filter - a zod response schema
does not strip anything - so the guard that private material never gets here lives in the signer.

```ts
export declare const ServiceCertsRouteConfigs: {
    readonly GET_SERVICE_CERTS: {
        readonly path: '/';
        readonly method: "get";
        readonly responses: {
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
                        schema: z.ZodObject<{
                            keys: z.ZodArray<z.ZodObject<{
                                kty: z.ZodString;
                                kid: z.ZodOptional<z.ZodString>;
                                use: z.ZodOptional<z.ZodString>;
                                alg: z.ZodOptional<z.ZodString>;
                                crv: z.ZodOptional<z.ZodString>;
                                x: z.ZodOptional<z.ZodString>;
                            }, z.core.$strip>>;
                        }, z.core.$strip>;
                    };
                };
                required: boolean | undefined;
            } | {
                description: string;
                content: {
                    "application/json": {
                        schema: z.ZodObject<{
                            keys: z.ZodArray<z.ZodObject<{
                                kty: z.ZodString;
                                kid: z.ZodOptional<z.ZodString>;
                                use: z.ZodOptional<z.ZodString>;
                                alg: z.ZodOptional<z.ZodString>;
                                crv: z.ZodOptional<z.ZodString>;
                                x: z.ZodOptional<z.ZodString>;
                            }, z.core.$strip>>;
                        }, z.core.$strip>;
                    };
                };
                required: boolean | undefined;
                headers: never;
            };
        };
    };
};
```

Source: `packages/core-server/src/components/auth/authenticate/controllers/service-certs/definitions.ts`

## `SwaggerUIProvider`

*class*

Renders the Swagger UI. Needs the optional `@hono/swagger-ui` package, and throws on render when it is not installed.

```ts
export declare class SwaggerUIProvider extends BaseHelper implements IUIProvider {
    constructor();
    render(context: Context, config: IUIConfig, next: Next): Promise<Response | void>;
}
```

Source: `packages/core-server/src/components/api-reference/ui/swagger.ts`

## `TAPIReferenceSecurityScheme`

*type*

An OpenAPI security scheme (`apiKey`, `http`, `oauth2`, `openIdConnect`) or a reference to one, as the document registry takes it.

```ts
export type TAPIReferenceSecurityScheme = Parameters<typeof OpenAPIRegistry.prototype.registerComponent<'securitySchemes'>>[2];
```

Source: `packages/core-server/src/components/api-reference/common/types.ts`

## `TBunServerInstance`

*type*

Lives here, not in the kernel: `Bun.serve` resolves only through `@types/bun`, and emitting `Bun` into the kernel's published `.d.ts` would force that dependency on every browser consumer of `@venizia/ignis-kernel`. This package legitimately has Bun types - it is the layer that calls `Bun.serve`.

```ts
export type TBunServerInstance = ReturnType<typeof Bun.serve>;
```

Source: `packages/core-server/src/applications/server.ts`

## `TCasbinPolicyConnector`

*type*

Drizzle connector for policy queries, typed on the shared `PgDatabase` base so postgres-js fits too. Declared here rather than imported from `@/connectors/postgres`: components depend on a minimal local contract, never a connector class.

```ts
export type TCasbinPolicyConnector = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
```

Source: `packages/core-server/src/components/auth/authorize/adapters/common/types.ts`

## `TCustomGrantRow`

*type*

A custom row that survived {@link CustomGrantExpander.rejectCustomRow}, ready for op-to-catalog resolution.

```ts
export type TCustomGrantRow = {
    grantId?: string;
    subjectId: IdType;
    objectSubject: string;
    ops: string[];
    domain: string;
    effect: string;
};
```

Source: `packages/core-server/src/components/auth/authorize/adapters/custom-grant-expander.ts`

## `TDocumentUIType`

*type*

One of the `DocumentUITypes` values.

```ts
export type TDocumentUIType = TConstValue<typeof DocumentUITypes>;
```

Source: `packages/core-server/src/components/api-reference/common/types.ts`

## `TDomainHierarchyEdge`

*type*

A parent-child edge between two domain tokens, in the `<Type>_<id>` form, as returned by `TResolveDomainEdgesFn`.

```ts
export type TDomainHierarchyEdge = {
    child: string;
    parent: string;
};
```

Source: `packages/core-server/src/components/auth/authorize/adapters/scoped-casbin/common/types.ts`

## `TGrantRow`

*type*

A grant row as fetched, before it becomes casbin lines. Permission columns are null when the join misses.

```ts
export type TGrantRow = {
    /** The row's own id, named when a deny row is refused. */
    grantId?: string;
    subjectId: IdType;
    objectCode: TNullable<string>;
    objectSubject: TNullable<string>;
    objectMethod: TNullable<string>;
    action: TNullable<string>;
    effect: TNullable<string>;
    domain: TNullable<string>;
    metadata?: unknown;
};
```

Source: `packages/core-server/src/components/auth/authorize/adapters/scoped-casbin/common/types.ts`

## `TGRPCNativeTLS`

*type*

The TLS of the native gRPC port: `{ use: false }` is clear text (h2c), for a mesh or a TLS-terminating proxy.

```ts
export type TGRPCNativeTLS = TToggle<{
    key: string | Buffer;
    cert: string | Buffer;
}>;
```

Source: `packages/core-server/src/controllers/grpc/native/common/types.ts`

## `TPermissionCommonColumns`

*type*

Drizzle column set of the permission table: text `code`, `name`, `method`, `subject`, `action`, `scope` (all not null) and a nullable `description`.

```ts
export type TPermissionCommonColumns = {
    code: NotNull<PgTextBuilderInitial<string, [string, ...string[]]>>;
    name: NotNull<PgTextBuilderInitial<string, [string, ...string[]]>>;
    method: NotNull<PgTextBuilderInitial<string, [string, ...string[]]>>;
    subject: NotNull<PgTextBuilderInitial<string, [string, ...string[]]>>;
    action: NotNull<PgTextBuilderInitial<string, [string, ...string[]]>>;
    scope: NotNull<PgTextBuilderInitial<string, [string, ...string[]]>>;
    description: PgTextBuilderInitial<string, [string, ...string[]]>;
};
```

Source: `packages/core-server/src/components/auth/models/entities/permission.model.ts`

## `TPermissionOptions`

*type*

Options of the permission table builder; `idType` selects the primary key type.

```ts
export type TPermissionOptions = {
    idType?: TIdSchemaType;
};
```

Source: `packages/core-server/src/components/auth/models/entities/permission.model.ts`

## `TPolicyDefinitionCommonColumns`

*type*

Drizzle column set shared by every policy-definition table; `ExtraVariant` widens the allowed `variant` values and `Metadata` types the `metadata` column.

```ts
export type TPolicyDefinitionCommonColumns<ExtraVariant extends string = never, Metadata extends object = TSubsetGrantMetadata> = ReturnType<typeof buildCommonPolicyDefinitionColumns<ExtraVariant, Metadata>>;

/** Column shape is inferred, never hand-declared, so it can never drift from the `$type<>()` narrowing below. */
declare const buildCommonPolicyDefinitionColumns: <ExtraVariant extends string = never, Metadata extends object = TSubsetGrantMetadata>() => {
    metadata: import("drizzle-orm").$Type<import("drizzle-orm/pg-core").PgJsonbBuilderInitial<"metadata">, Metadata>;
    variant: import("drizzle-orm").NotNull<import("drizzle-orm").$Type<PgTextBuilderInitial<"variant", [string, ...string[]]>, "action_inherits" | "assign_role" | "domain_inherits" | "grant" | "join_domain" | "resource_inherits" | "role_inherits" | ExtraVariant>>;
    subjectType: import("drizzle-orm").NotNull<PgTextBuilderInitial<"subject_type", [string, ...string[]]>>;
    targetType: import("drizzle-orm").NotNull<PgTextBuilderInitial<"target_type", [string, ...string[]]>>;
    domainType: PgTextBuilderInitial<"domain_type", [string, ...string[]]>;
    action: PgTextBuilderInitial<"action", [string, ...string[]]>;
    effect: import("drizzle-orm").$Type<PgTextBuilderInitial<"effect", [string, ...string[]]>, TAuthorizationDecision>;
};
```

Source: `packages/core-server/src/components/auth/models/entities/columns.ts`

## `TPolicyDefinitionOptions`

*type*

Options of the policy-definition table builder; `idType` selects the key type and `extraVariants` declares app-defined variants.

```ts
export type TPolicyDefinitionOptions<ExtraVariant extends string = never> = {
    idType?: TIdSchemaType;
    /**
     * App-only edge kinds stored in this same table alongside IGNIS's seven (e.g. `merchant_role`).
     * `ScopedCasbinAdapter` never selects an undeclared variant - it is purely the consumer's data.
     * Pass as an inline array literal; the `const` type parameter below infers the literal union
     * from it without needing `as const`.
     */
    extraVariants?: ReadonlyArray<ExtraVariant>;
};
```

Source: `packages/core-server/src/components/auth/models/entities/policy-definition.model.ts`

## `TPolicyLineLoader`

*type*

Computes a user's policy lines on a cache miss - CasbinAuthorizationEnforcer wires this to its isolated-enforcer extraction (PolicyLineCodec.extractUserLines).

```ts
export type TPolicyLineLoader = (opts: {
    user: IAuthorizationUser;
}) => Promise<string[]>;
```

Source: `packages/core-server/src/components/auth/authorize/enforcers/user-policy-line-cache.ts`

## `TPrincipalPolicyRow`

*type*

A row from the single principal-policy statement; `edge` says which branch produced it.

```ts
export type TPrincipalPolicyRow = TGrantRow & {
    edge: TConstValue<typeof PrincipalPolicyEdges>;
    variant: string;
    targetType: TNullable<string>;
    targetId: IdType;
};
```

Source: `packages/core-server/src/components/auth/authorize/adapters/scoped-casbin/policy-edges.ts`

## `TResolveDomainEdgesFn`

*type*

Per-principal domain edges sourced from business data the app already owns (e.g. a tenant
foreign key) - read live on every cache miss, never duplicated into `domain_inherits`. An app
whose hierarchy genuinely lives in `domain_inherits` rows does not need this hook at all: the
DOMAIN_EDGE branch above already emits those as `g3` lines. `domains` is the principal's own
domain closure, already `<Type>_<id>` tokens; the returned edges must be too - neither side
re-formats them.

`domains` is the principal's **membership closure** - built from `join_domain` rows plus both
ends of every `domainEdge` row. It is NOT the set of domains the principal holds a role in via
`assign_role`: a principal can carry `assign_role` at a domain it never joined. A hook ported
from a mechanism that derived its domains from `assign_role` will silently lose access for
exactly those principals - no error, no log, just fewer edges reaching `g`/`g2`/`g3` than before.

More than one hierarchy axis (e.g. an organizer tree and a separate region tree)? Write one
function per axis and concatenate their results here - this hook deliberately takes a single
function, so composition stays visible in the application, not hidden inside the framework:
`resolveDomainEdges: async opts => [...(await organizerEdges(opts)), ...(await regionEdges(opts))]`.

```ts
export type TResolveDomainEdgesFn = (opts: {
    principal: {
        type: string;
        id: IdType;
    };
    domains: string[];
}) => Promise<TDomainHierarchyEdge[]>;
```

Source: `packages/core-server/src/components/auth/authorize/adapters/scoped-casbin/common/types.ts`

## `TRPCHandler`

*type*

Typed handler signature for gRPC RPC methods. `rpc` is ConnectRPC's own context of the call: `signal` (aborted at the
deadline and when the client leaves; a handler that ignores it runs on), `timeoutMs()`, `requestHeader`,
`responseHeader` and `responseTrailer`.

```ts
export type TRPCHandler<RequestType = unknown, ResponseType = unknown, RouteEnv extends Env = Env> = (opts: {
    request: RequestType;
    context: TRouteContext<RouteEnv>;
    rpc: HandlerContext;
}) => TValueOrPromise<ResponseType>;
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `TRPCMiddleware`

*type*

Pre-built middleware function for gRPC auth enforcement.

```ts
export type TRPCMiddleware<RouteEnv extends Env = Env> = (context: TRouteContext<RouteEnv>, next: Next) => TValueOrPromise<void | Response>;
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `TServerBootStep`

*type*

Union of the step names in `ServerBootSteps`, accepted by `BootSequence.insertAfter` and `skipSteps`.

```ts
export type TServerBootStep = TConstValue<typeof ServerBootSteps>;
```

Source: `packages/core-server/src/applications/boot-steps.ts`

## `UIProviderFactory`

*class*

Process-wide registry of UI providers by type; obtain it with `getInstance()`. `register` creates the built-in `swagger` and `scalar` providers and throws for any other type.

```ts
export declare class UIProviderFactory extends MemoryStorageHelper<{
    [key: string | symbol]: IUIProvider;
}> {
    private static instance;
    static getInstance(): UIProviderFactory;
    getProvider({ type }: IGetProviderParams): IUIProvider;
    register(opts: {
        type: string;
    }): void;
    getRegisteredProviders(): (string | number | symbol)[];
}
```

Source: `packages/core-server/src/components/api-reference/ui/factory.ts`

## `useRequestContext`

*const*

The Hono context of the request of the current execution frame, or `undefined` when the frame has none. It never throws.

```ts
export declare const useRequestContext: <AppEnv extends Env = Env>() => Context<AppEnv> | undefined;
```

Source: `packages/core-server/src/metadata/request-context.ts`

## `UserPolicyLineCache`

*class*

Per-user redis cache of casbin policy lines. Owns the cache key, the TTL, and concurrent-miss
de-duplication so N simultaneous misses for the same user collapse onto one extraction.

```ts
export declare class UserPolicyLineCache extends BaseHelper {
    private static readonly GENERATION_SUFFIX;
    private readonly cached;
    private readonly loadLines;
    private readonly pendingLineFetches;
    constructor(opts: {
        cached: ICasbinEnforcerCachedRedis & {
            use: true;
        };
        loadLines: TPolicyLineLoader;
    });
    /**
     * Fetch the user's lines, collapsing concurrent misses per key and generation onto one extraction.
     * The generation is read BEFORE the database, so lines read before an invalidate carry the old one
     * and are never served after it, whichever process wrote them.
     */
    fetch(opts: {
        user: IAuthorizationUser;
    }): Promise<string[]>;
    /** Start a new generation, then drop the user's cached entry. */
    invalidate(opts: {
        user: IAuthorizationUser;
    }): Promise<{
        cacheKey: string;
        invalidatedKeys: number;
    }>;
    /** Invalidate, then recompute the user's cached entry via `loadLines` - an isolated extraction (never a pooled serving enforcer), so a concurrent request cannot make the cache hold another user's lines. */
    rebuild(opts: {
        user: IAuthorizationUser;
    }): Promise<{
        cacheKey: string;
        lines: string[];
    }>;
    private readGeneration;
    private entryMilliseconds;
    /** The mark lives twice as long as an entry, so it outlasts one written late by a read that began before it. */
    private startGeneration;
    /** Compute the user's cache key and reject an empty result - consistent with the read path. */
    private resolveCacheKey;
    /**
     * Single source of truth for the cache encoding: a bare array until the first invalidate, then the lines with their generation.
     * A load that took an entry's lifetime is not written: the mark of an invalidate made meanwhile can expire before this entry would.
     */
    private writeLines;
    /** A bare array has no generation; any other shape than the two `writeLines` produces throws. */
    private toEntry;
    private isLines;
    /** Decode cached policy lines; null when they are of another generation or corrupted, so the caller refetches. */
    private parseLines;
}
```

Source: `packages/core-server/src/components/auth/authorize/enforcers/user-policy-line-cache.ts`
