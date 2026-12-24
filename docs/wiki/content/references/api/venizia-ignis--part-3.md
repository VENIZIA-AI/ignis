---
title: "@venizia/ignis (3 of 4)"
description: "Every export of @venizia/ignis, from the built declarations (generated)."
---

# `@venizia/ignis (3 of 4)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 3 of 4 of [`@venizia/ignis`](/references/api/venizia-ignis).

## `ICasbinPolicySource`

*interface*

Minimal source the adapters depend on - any drizzle-backed datasource satisfies it.

```ts
export interface ICasbinPolicySource {
    /** A datasource that opens on first use opens here; one that opens at start resolves at once. */
    ensureOpen?(): Promise<void>;
    /** Preferred: lazily wires the driver on first read and survives pool rotation, mirroring repositories. */
    getConnector?(): TCasbinPolicyConnector;
    /** Back-compat: a pre-wired connector. Prefer getConnector on a real datasource. */
    connector?: TCasbinPolicyConnector;
}
```

Source: `packages/core-server/src/components/auth/authorize/adapters/common/types.ts`

## `IClaimsConfigSource`

*interface*

What a token service is configured with for claims: the required `claims`, the `verify` checks, and the removed `sign` it refuses.

```ts
export interface IClaimsConfigSource {
    claims?: unknown;
    /** Checked to be a plain object at construction. */
    verify?: IJWTVerifyOptions;
    /** Removed: refused with a message that points to `claims`. */
    sign?: unknown;
}
```

Source: `packages/core-server/src/components/auth/authenticate/services/bearer/abstract.service.ts`

## `IConnectAdapterResult`

*interface*

Result from GRPCRequestAdapter.build().

```ts
export interface IConnectAdapterResult<RouteEnv extends Env = Env> {
    /** The RPC paths, `/package.Service/Method`, without the controller's path. */
    paths: string[];
    /** One route per RPC, at ConnectRPC's path (`/package.Service/Method`); mount it under the controller's path. */
    router: Hono<RouteEnv>;
}
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `IConnectNodeModule`

*interface*

The two functions of `@connectrpc/connect-node` the native port needs. Declared here, as methods, so an application
without that optional peer still type-checks and the real module can be passed in.

```ts
export interface IConnectNodeModule {
    universalRequestFromNodeRequest(request: Http2ServerRequest, response: Http2ServerResponse, parsedJSONBody: undefined, contextValues: ContextValues): UniversalServerRequest;
    universalResponseToNodeResponse(universalResponse: UniversalServerResponse, response: Http2ServerResponse): Promise<void>;
}
```

Source: `packages/core-server/src/controllers/grpc/native/common/types.ts`

## `IGetProviderParams`

*interface*

Selects a registered UI provider by its type name.

```ts
export interface IGetProviderParams {
    type: string;
}
```

Source: `packages/core-server/src/components/api-reference/common/types.ts`

## `IGRPCBindRouteOptions`

*interface*

Fluent binding for two-step RPC registration: bindRoute({ configs }).to({ handler }).

```ts
export interface IGRPCBindRouteOptions<RouteEnv extends Env = Env> {
    configs: IRPCMetadata;
    to: (opts: {
        handler: TRPCHandler<unknown, unknown, RouteEnv>;
    }) => IGRPCDefineRouteOptions;
}
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `IGRPCController`

*interface*

gRPC controller interface defining RPC registration and configuration contract.

```ts
export interface IGRPCController<RouteEnv extends Env = Env, RouteSchema extends Schema = {}, BasePath extends string = '/', ServiceType = unknown, ConfigurableOptions extends object = {}> extends IConfigurable<ConfigurableOptions> {
    /** The generated service descriptor, from `@controller`. */
    service: ServiceType;
    /** Holds one route per RPC once `configure()` ran; mounted under the controller's path. */
    router: Hono<RouteEnv, RouteSchema, BasePath>;
    /** The registered RPCs, keyed by the method name of the service. */
    definitions: Record<string, IRPCRegistration<RouteEnv>>;
    getRouter(): Hono<RouteEnv, RouteSchema, BasePath>;
    bindRoute(opts: {
        configs: IRPCMetadata;
    }): IGRPCBindRouteOptions<RouteEnv>;
    defineRoute(opts: {
        configs: IRPCMetadata;
        handler: TRPCHandler<unknown, unknown, RouteEnv>;
    }): IGRPCDefineRouteOptions;
}
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `IGRPCControllerOptions`

*interface*

Configuration options for gRPC controller instantiation.

```ts
export interface IGRPCControllerOptions {
    /** The logger scope, usually the class name. */
    scope: string;
    /** Falls back to @controller decorator path if not provided. */
    path?: string;
}
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `IGRPCDefineRouteOptions`

*interface*

Return type from defineRoute - contains processed configs.

```ts
export interface IGRPCDefineRouteOptions {
    configs: IRPCMetadata;
}
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `IGRPCListenerOptions`

*interface*

What a native gRPC listener is built from.

```ts
export interface IGRPCListenerOptions {
    options: IGRPCNativeOptions;
    /** `/package.Service/Method` to the path the RPC is mounted at in the application. */
    routes: Map<string, string>;
    /** The `fetch` the HTTP server runs, so global middleware sees every call. */
    fetch: (request: Request, env: object) => TValueOrPromise<Response>;
    /** The idle timeout of a stream, the one of the HTTP server; `0` is none. */
    idleTimeout: IDuration;
    /** Renamed `idleTimeout`: the old key is refused at compile time only. */
    idleTimeoutMs?: never;
    /** Aborted when `stop()` runs out of time: every handler's `rpc.signal` follows it. */
    shutdown: AbortController;
}
```

Source: `packages/core-server/src/controllers/grpc/native/listener.helper.ts`

## `IGRPCNativeAdapterOptions`

*interface*

What the adapter needs to answer calls of the native gRPC port too.

```ts
export interface IGRPCNativeAdapterOptions {
    /** Aborted when the port stops: every handler's `rpc.signal` follows it. */
    shutdownSignal: AbortSignal;
}
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `IGRPCNativeAnswer`

*interface*

What the native writer answers a call with.

```ts
export interface IGRPCNativeAnswer {
    call: IGRPCNativeCall;
    handler: UniversalHandler;
    contextValues: ContextValues;
    /** The headers earlier middleware set, merged into the answer. */
    headers: Headers;
    node: IConnectNodeModule;
}
```

Source: `packages/core-server/src/controllers/grpc/native/common/types.ts`

## `IGRPCNativeCall`

*interface*

One native gRPC request, as `node:http2` gives it.

```ts
export interface IGRPCNativeCall {
    request: Http2ServerRequest;
    response: Http2ServerResponse;
}
```

Source: `packages/core-server/src/controllers/grpc/native/common/types.ts`

## `IHealthCheckOptions`

*interface*

Options of `HealthCheckComponent`, bound at `HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS`.

**Example**
```typescript
import { HealthCheckBindingKeys, type BaseApplication, type IHealthCheckOptions } from '@venizia/ignis';

export const bindHealth = (application: BaseApplication) => {
  application
    .bind({ key: HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS })
    .toValue({ restOptions: { path: '/status' }, stats: { secretKey: 'change-me' } });
};
```

```ts
export interface IHealthCheckOptions {
    /** Partially-filled bindings are accepted; every missing field falls back to its default. */
    restOptions?: {
        /**
         * Base path the health routes mount under.
         *
         * @default '/health'
         */
        path?: string;
    };
    /**
     * `GET <path>/stats`: build stamp, process and memory. The runtime and version it reports are
     * exactly what an attacker needs to pick an exploit, so the default is CLOSED on every host that
     * is not provably a development one.
     */
    stats?: {
        /**
         * Whether the route is mounted. Left out, it is open only when `NODE_ENV` names a development
         * environment (`Environment.DEVELOPMENT_ENVS`); `staging`, `uat`, `production`, an unrecognised
         * name and an unset `NODE_ENV` all keep it closed.
         *
         * @default true in a development environment, false otherwise
         */
        enable?: boolean;
        /**
         * When set, the route answers only for a request carrying this value in `X-Health-Key`, and a
         * refusal is indistinguishable from an unmounted route. A blank value fails closed.
         * Without the field the route is open to anything that can reach the port.
         */
        secretKey?: string;
        /** Wins over {@link BuildInfoRegistry}; a host that stamps its own build passes it here. */
        buildInfo?: IBuildInfo;
    };
}
```

Source: `packages/core-server/src/components/health-check/common/types.ts`

## `IResolvedClaimsConfig`

*interface*

What {@link AbstractBearerTokenService.resolveClaimsConfig} answers: the validated claims and the verify options jose receives.

```ts
export interface IResolvedClaimsConfig {
    claims: IJWTClaimsOptions;
    verify: JWTVerifyOptions & {
        algorithms: string[];
    };
}
```

Source: `packages/core-server/src/components/auth/authenticate/services/bearer/abstract.service.ts`

## `IRPCRegistration`

*interface*

Unified registration entry: metadata + handler + pre-built middlewares stored together.

```ts
export interface IRPCRegistration<RouteEnv extends Env = Env> {
    configs: IRPCMetadata;
    handler: TRPCHandler<unknown, unknown, RouteEnv>;
    /** `authenticate` first, then one per `authorize` spec. An empty list is a public RPC: it keeps the idle timeout. */
    middlewares: TRPCMiddleware<RouteEnv>[];
}
```

Source: `packages/core-server/src/controllers/grpc/common/types.ts`

## `IRuntimeSnapshot`

*interface*

What the process runs on. `Bun` is the one global that tells the runtimes apart, and it cannot be hidden in a test, so the guard reads this snapshot instead.

```ts
export interface IRuntimeSnapshot {
    /** `Bun.version`, set only under Bun. */
    bunVersion?: string;
    /** `process.release.name` and `process.version` of a runtime that is not Bun (`node`, `v24.14.0`). */
    otherName?: string;
    otherVersion?: string;
}
```

Source: `packages/core-server/src/applications/server.ts`

## `IScopedCasbinEntities`

*interface*

All physical mapping the ScopedCasbinAdapter needs. App provides this; framework stays decoupled.

```ts
export interface IScopedCasbinEntities {
    policyDefinition: IScopedCasbinTable & {
        metadata?: {
            columnName: string;
        };
    };
    /** Permission catalog (id, code, ...). */
    permission: IScopedCasbinTable;
    /** Principal type labels used as casbin name prefixes. */
    principals: {
        user: string;
        role: string;
    };
    /** Domain type labels (e.g. ['Merchant', 'Organizer']). */
    domainTypes: string[];
    /** Soft-delete handling for both tables. */
    softDelete?: {
        use: false;
    } | {
        use: true;
        columnName: string;
    };
}
```

Source: `packages/core-server/src/components/auth/authorize/adapters/common/types.ts`

## `IScopedCasbinTable`

*interface*

Maps a logical table onto its physical name + schema.

```ts
export interface IScopedCasbinTable {
    tableName: string;
    schemaName?: string;
}
```

Source: `packages/core-server/src/components/auth/authorize/adapters/common/types.ts`

## `IServerApplication`

*interface*

Contract of an application that listens on a socket: host, port and address accessors plus `start` and `stop`.

```ts
export interface IServerApplication<AppEnv extends Env = Env, AppSchema extends Schema = Schema, BasePath extends string = '/'> extends IApplication<AppEnv, AppSchema, BasePath> {
    getServerHost(): string;
    getServerPort(): number;
    getServerAddress(): string;
    start(): TValueOrPromise<void>;
    stop(): TValueOrPromise<void>;
}
```

Source: `packages/core-server/src/applications/common/types.ts`

## `IServerApplicationConfigs`

*interface*

What a host with a real socket configures on top of the kernel's shape. `host` and `port` are
meaningless to a browser Worker, which is why they are not on the kernel's own interface - see
{@link IServerApplication}.

```ts
export interface IServerApplicationConfigs extends IKernelApplicationConfigs {
    host?: string;
    port?: number;
    /**
     * Bound as `CoreBindings.APPLICATION_PROJECT_ROOT` at construction and handed to `Modular`. Must be the directory holding `node_modules` at run time - never `__dirname` inside a compiled binary.
     *
     * @default process.cwd()
     */
    projectRoot?: string;
    /** Bun-only socket options passed straight to `Bun.serve`. Unset keys keep Bun's own defaults. */
    server?: IServerRuntimeConfigs;
}
```

Source: `packages/core-server/src/applications/common/types.ts`

## `IServerInfoOptions`

*interface*

Options of `ServerInfoComponent`, bound at `ServerInfoBindingKeys.SERVER_INFO_OPTIONS`.

**Example**
```typescript
import { ServerInfoBindingKeys, type BaseApplication, type IServerInfoOptions } from '@venizia/ignis';

export const bindServerInfo = (application: BaseApplication) => {
  application
    .bind({ key: ServerInfoBindingKeys.SERVER_INFO_OPTIONS })
    .toValue({ restOptions: { path: '/clock' } });
};
```

```ts
export interface IServerInfoOptions {
    /** Partially-filled bindings are accepted; every missing field falls back to its default. */
    restOptions?: {
        /**
         * Base path the server info routes mount under. The routes are public by design.
         *
         * @default '/server/info'
         */
        path?: string;
    };
}
```

Source: `packages/core-server/src/components/server-info/common/types.ts`

## `IServerRuntimeConfigs`

*interface*

The settings of the listening server an application has a reason to change without re-implementing `startBunModule`.

```ts
export interface IServerRuntimeConfigs {
    /** How long a connection may sit idle before Bun closes it. Bun reads whole seconds and caps it at 255. */
    idleTimeout?: IDuration;
    /** Largest request body. */
    maxRequestBodySize?: ISize;
    /**
     * How long the requests in flight get once `stop()` starts: REST, streams, gRPC on this port and
     * WebSockets. A second later their connections are closed. Set it below the grace period of your deployment. A
     * positive duration of at most 2147482647 milliseconds.
     *
     * @default { value: 15, unit: DurationUnits.SECOND }
     */
    shutdownTimeout?: IDuration;
}
```

Source: `packages/core-server/src/applications/common/types.ts`

## `IServerTime`

*interface*

Body of `GET <path>/time`. Every field comes from ONE captured instant, so they never disagree.

**Example**
```json
{
  "server": {
    "date": "2026-11-10",
    "time": "15:00:00.123",
    "epoch": 1794297600123,
    "iso": "2026-11-10T15:00:00.123+07:00"
  },
  "tz": "Asia/Ho_Chi_Minh",
  "utc": { "offset": "+07:00", "minutes": 420, "iso": "2026-11-10T08:00:00.123Z" }
}
```

```ts
export interface IServerTime {
    server: {
        /** Calendar date in the server time zone, `YYYY-MM-DD`. */
        date: string;
        /** Wall-clock time in the server time zone, `HH:mm:ss.SSS`. */
        time: string;
        /** Milliseconds since 1970-01-01T00:00:00Z (`Date.now()`). Compute clock skew from this field. */
        epoch: number;
        /** `date`, `time` and `utc.offset` joined as ISO-8601, e.g. `2026-11-10T15:00:00.123+07:00`. */
        iso: string;
    };
    /** IANA time zone the server process resolved, e.g. `Asia/Ho_Chi_Minh`. */
    tz: string;
    utc: {
        /** Offset of `tz` from UTC at response time, `+07:00` style. */
        offset: string;
        /**
         * The same offset in minutes, POSITIVE east of UTC (`420` for `+07:00`). This is the opposite
         * sign of JavaScript's `Date.prototype.getTimezoneOffset()`.
         */
        minutes: number;
        /** The same instant in UTC, ISO-8601 with milliseconds (`toISOString()`). */
        iso: string;
    };
}
```

Source: `packages/core-server/src/components/server-info/common/types.ts`

## `IShutdownSignalsOptions`

*interface*

Options of `ServerApplication.installShutdownSignals`.

```ts
export interface IShutdownSignalsOptions {
    /**
     * The signals that stop the application.
     *
     * @default ['SIGTERM', 'SIGINT']
     */
    signals?: NodeJS.Signals[];
    /**
     * How long a shutdown may take before the process is force-exited with code 1.
     *
     * @default the longer of server.shutdownTimeout and native.shutdownTimeout, plus 1 second and dataSourceCloseTimeout (26 seconds unless you set them)
     */
    timeout?: IDuration;
    /** Renamed `timeout`: the old key is refused at compile time only. */
    timeoutMs?: never;
    /**
     * What ends the process. A seam for tests and for hosts that exit differently.
     *
     * @default (code) => process.exit(code)
     */
    exit?: (code: number) => void;
}
```

Source: `packages/core-server/src/applications/common/types.ts`

## `IUIConfig`

*interface*

Input of `IUIProvider.render`. Fields beyond `title` and `url` are passed through to the underlying UI library.

```ts
export interface IUIConfig {
    title: string;
    url: string;
    [key: string]: unknown;
}
```

Source: `packages/core-server/src/components/api-reference/common/types.ts`

## `IUIProvider`

*interface*

Renders the interactive API documentation page for the OpenAPI document. Register an implementation on `UIProviderFactory` to serve a custom UI.

```ts
export interface IUIProvider {
    render(context: Context, config: IUIConfig, next: Next): Promise<Response | void>;
}
```

Source: `packages/core-server/src/components/api-reference/common/types.ts`

## `JWKSController`

*class*

Serves the public JWKS from `JWKSIssuerTokenService` for external verifiers, with a one-hour `Cache-Control` max-age. Mounted at `/certs` unless the issuer options set `rest.path`.

```ts
export declare class JWKSController extends BaseRESTController {
    private jwksService;
    constructor(jwksService: JWKSIssuerTokenService);
    binding(): TValueOrPromise<void>;
}
```

Source: `packages/core-server/src/components/auth/authenticate/controllers/jwks/controller.ts`

## `JWKSIssuerAuthenticationStrategy`

*class*

JWT authentication strategy that verifies the bearer token with `JWKSIssuerTokenService`, for an application that issues its own tokens.

```ts
export declare class JWKSIssuerAuthenticationStrategy<E extends Env = Env> extends BaseHelper implements IAuthenticationStrategy<E> {
    private service;
    name: string;
    standard: string;
    constructor(service: JWKSIssuerTokenService<E>);
    authenticate(context: TContext<E, string>): Promise<IAuthUser>;
}
```

Source: `packages/core-server/src/components/auth/authenticate/strategies/jwks/issuer.ts`

## `JWKSIssuerTokenService`

*class*

Signs tokens with a private key loaded from `IJWKSIssuerOptions` and exposes the matching public keys as a JWKS via `getJWKSAsync()`.

```ts
export declare class JWKSIssuerTokenService<E extends Env = Env> extends AbstractJWKSTokenService<E> {
    protected options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWKS_ISSUER_OPTIONS>;
    protected privateKey: TNullable<CryptoKey | Uint8Array>;
    protected publicKey: TNullable<CryptoKey | Uint8Array>;
    protected jwks: {
        keys: JWK[];
    } | null;
    constructor(options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWKS_ISSUER_OPTIONS>);
    protected initialize(): Promise<void>;
    protected resolveKeyContent(opts: {
        keys: IJWKSIssuerOptions['keys'];
    }): Promise<{
        priv: string;
        pub: string;
    }>;
    /**
     * Refuses a JWK carrying private material where a PUBLIC key is expected.
     *
     * The `pem` format cannot reach this state - `importSPKI` rejects a private PEM outright. The
     * `jwk` format can: `importJWK` imports whatever it is handed, and a private JWK marked
     * `"ext": true` yields an EXTRACTABLE key, so `exportJWK` then carries `d` straight into the
     * document `/certs` serves without authentication. Measured on jose 6.2.3: with `ext: true` the
     * round trip returns `d`; without it, export throws. So the only thing standing between a
     * mis-pasted key and a published signing key was an optional flag on attacker-irrelevant input.
     *
     * Named members, not a blanket scan: `d` covers EC/OKP and RSA's private exponent, and the CRT
     * members are the rest of an RSA private key.
     */
    protected assertPublicJWK(opts: {
        jwk: JWK;
    }): void;
    protected parseKeyMaterial(opts: {
        raw: {
            priv: string;
            pub: string;
        };
        algorithm: IJWKSIssuerOptions['algorithm'];
        keys: IJWKSIssuerOptions['keys'];
    }): Promise<{
        priv: import("node:crypto").webcrypto.CryptoKey | Uint8Array<ArrayBufferLike>;
        pub: import("node:crypto").webcrypto.CryptoKey | Uint8Array<ArrayBufferLike>;
    }>;
    private parseJWK;
    protected doVerify(token: string): Promise<IJWTTokenPayload>;
    getSigner(opts: {
        payload: IJWTTokenPayload;
        getTokenExpiresFn: TGetTokenExpiresFn;
        claims?: IJWTIssueClaims;
    }): Promise<import("jose").SignJWT>;
    protected getSigningKey(): TValueOrPromise<Uint8Array | CryptoKey>;
    protected getDefaultTokenExpiresFn(): TGetTokenExpiresFn;
    getJWKS(): {
        keys: JWK[];
    };
    getJWKSAsync(): Promise<{
        keys: JWK[];
    }>;
}
```

Source: `packages/core-server/src/components/auth/authenticate/services/bearer/jwks/issuer.service.ts`

## `JWKSURLPolicy`

*class*

Where a JWKS may be fetched from. A key set read over plain `http:` can be replaced on the way, and
whoever replaces it signs tokens that verify, so a JWKS URL is `https:` unless its host is loopback or
its origin is listed in `jwks.trusted`. The one policy serves the JWKS verifier and the service-assertion
callers: both fetch a key set to decide who may call.

The opt-in is an EXACT origin, never a pattern or a range, in the form the URL parser writes it
(`http://identity-service`, `http://10.0.0.5:8080`, `http://[fd00::1]:8443`). The shape check is the url guard's own
(`URLPolicy.resolveTrustedOrigins`), so a JWKS entry and a `policy.hosts.trusted` entry follow one rule.

```ts
export declare class JWKSURLPolicy {
    /** Refuses a `jwks.trusted` list that is not exactly a list of origins, and answers the origins as a set. */
    static resolveTrustedOrigins(opts: {
        scope: string;
        trusted?: unknown;
    }): ReadonlySet<string>;
    /** Whether the URL parser's hostname is a loopback one: `localhost`, `127.0.0.0/8` or `::1`. */
    static isLoopback(hostname: string): boolean;
    /**
     * Parses a JWKS URL and refuses it unless it is `https:`, or `http:` to a loopback host or an origin listed in
     * `jwks.trusted`. Only the host name goes into the message: a URL may carry credentials.
     */
    static assertURL(opts: {
        scope: string;
        label: string;
        url: string;
        trusted?: unknown;
    }): URL;
}
```

Source: `packages/core-server/src/components/auth/authenticate/services/jwks-url-policy/jwks-url-policy.ts`

## `JWKSVerifierAuthenticationStrategy`

*class*

JWT authentication strategy that verifies the bearer token with `JWKSVerifierTokenService`, for an application that trusts a remote JWKS.

```ts
export declare class JWKSVerifierAuthenticationStrategy<E extends Env = Env> extends BaseHelper implements IAuthenticationStrategy<E> {
    private service;
    name: string;
    standard: string;
    constructor(service: JWKSVerifierTokenService<E>);
    authenticate(context: TContext<E, string>): Promise<IAuthUser>;
}
```

Source: `packages/core-server/src/components/auth/authenticate/strategies/jwks/verifier.ts`

## `JWKSVerifierTokenService`

*class*

Verifies tokens against a remote JWKS fetched from `jwksURL`. The key set is cached for `cacheTTL` (default 12 hours) with a `cooldown` refetch cooldown (default 30 seconds).

```ts
export declare class JWKSVerifierTokenService<E extends Env = Env> extends AbstractJWKSTokenService<E> {
    protected options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWKS_VERIFIER_OPTIONS>;
    protected jwksVerifier: ReturnType<typeof createRemoteJWKSet> | null;
    constructor(options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWKS_VERIFIER_OPTIONS>);
    protected initialize(): Promise<void>;
    protected doVerify(token: string): Promise<IJWTTokenPayload>;
    getSigner(_opts: {
        payload: IJWTTokenPayload;
        getTokenExpiresFn: TGetTokenExpiresFn;
    }): Promise<SignJWT>;
    protected getSigningKey(): never;
    protected getDefaultTokenExpiresFn(): never;
}
```

Source: `packages/core-server/src/components/auth/authenticate/services/bearer/jwks/verifier.service.ts`

## `JWSAuthenticationStrategy`

*class*

JWT authentication strategy that verifies the bearer token with `JWSTokenService` (JWS, HS256 by default).

```ts
export declare class JWSAuthenticationStrategy<E extends Env = Env> extends BaseHelper implements IAuthenticationStrategy<E> {
    private service;
    name: string;
    standard: string;
    constructor(service: JWSTokenService<E>);
    authenticate(context: TContext<E, string>): Promise<IAuthUser>;
}
```

Source: `packages/core-server/src/components/auth/authenticate/strategies/jws.strategy.ts`

## `JWSTokenService`

*class*

Symmetric JWT (JWS) token service with optional AES-encrypted payloads.

```ts
export declare class JWSTokenService<E extends Env = Env> extends AbstractBearerTokenService<E> {
    protected options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWS_OPTIONS>;
    /** The shortest `jwtSecret` accepted, in bytes: an HMAC key is as strong as it is long, and 32 bytes is the size of a SHA-256 output. */
    private static readonly MIN_SECRET_SIZE;
    protected jwtSecret: Uint8Array;
    /**
     * Refuses a `jwtSecret` shorter than `MIN_SECRET_SIZE` (counted in UTF-8 bytes, not
     * characters), saying how to make one. The secret is never echoed. The component calls it at boot and the
     * service when it is built.
     */
    static assertSecretStrength(opts: {
        scope: string;
        secret: string;
    }): void;
    constructor(options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWS_OPTIONS>);
    protected doVerify(token: string): Promise<IJWTTokenPayload>;
    getSigner(opts: {
        payload: IJWTTokenPayload;
        getTokenExpiresFn: TGetTokenExpiresFn;
        claims?: IJWTIssueClaims;
    }): Promise<import("jose").SignJWT>;
    protected getSigningKey(): TValueOrPromise<Uint8Array>;
    protected getDefaultTokenExpiresFn(): TGetTokenExpiresFn;
}
```

Source: `packages/core-server/src/components/auth/authenticate/services/bearer/jws.service.ts`

## `JWTTokenPayloadSchema`

*const*

Zod schema of the JWT payload: `userId`, and optional `roles` (id, identifier, integer priority), `clientId`, `provider`, `email` and `name`.

```ts
export declare const JWTTokenPayloadSchema: z.ZodObject<{
    userId: z.ZodUnion<[z.ZodString, z.ZodNumber]>;
    roles: z.ZodOptional<z.ZodArray<z.ZodObject<{
        id: z.ZodUnion<[z.ZodString, z.ZodNumber]>;
        identifier: z.ZodString;
        priority: z.ZodNumber;
    }, z.core.$strip>>>;
    clientId: z.ZodOptional<z.ZodString>;
    provider: z.ZodOptional<z.ZodString>;
    email: z.ZodOptional<z.ZodEmail>;
    name: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
```

Source: `packages/core-server/src/components/auth/authenticate/controllers/factory.ts`

## `MembershipRoleManager`

*class*

`g2` axis (`g2(r.sub, r.dom)`): membership holds when the user joined the request domain or any
ancestor of it, walking the shared per-request domain-hierarchy overlay. Memberships are
per-principal and rebuilt every request, so `clear()` wipes all.

```ts
export declare class MembershipRoleManager extends BaseRoleManager implements RoleManager {
    private readonly overlay?;
    private memberships;
    constructor(opts: {
        overlay?: Map<string, Set<string>>;
    });
    clear(): Promise<void>;
    addLink(user: string, domain: string): Promise<void>;
    deleteLink(user: string, domain: string): Promise<void>;
    /** True when `name1` (user) joined `name2` (request domain) itself, or any ancestor of it. Walks UP from the request domain only - walking down from every joined domain would fan out over the whole subtree. */
    syncedHasLink(name1: string, name2: string): boolean;
    /** Local membership state only, not the shared graph - correct for hasLink, incomplete for casbin's management API. */
    getRoles(name: string): Promise<string[]>;
    getUsers(name: string): Promise<string[]>;
}
```

Source: `packages/core-server/src/components/auth/authorize/role-managers/membership.ts`

## `PolicyConnectorResolver`

*class*

Connector-resolution logic shared by every adapter/loader reading the casbin policy store.

```ts
export declare class PolicyConnectorResolver {
    /** Resolve the wired connector off a policy datasource, once the datasource is open (one that opens on first use opens here). */
    static resolve(opts: {
        source: ICasbinPolicySource;
        caller: string;
    }): Promise<TCasbinPolicyConnector>;
}
```

Source: `packages/core-server/src/components/auth/authorize/adapters/connector.ts`

## `PolicyLineCodec`

*class*

Serializes casbin policy state to/from plain string lines. Pure - no pool, no cache, no
lifecycle; every method takes exactly what it needs from the caller instead of holding state.

```ts
export declare class PolicyLineCodec {
    /** Extract a user's lines from an ISOLATED throwaway enforcer (own model + adapter), never a pooled serving one, so concurrent requests cannot change what we cache. */
    static extractUserLines(opts: {
        casbin: typeof import('casbin');
        model: CasbinModelType;
        adapter: ICasbinEnforcerOptions['adapter'];
        user: IAuthorizationUser;
    }): Promise<string[]>;
    /** Serialize ALL p-types and g-types (not just `p`/`g`) back into casbin lines so the cached payload is complete for the scoped model; it reads stored rules, so the loader needs no matching funcs registered. */
    static extractLinesFrom(opts: {
        enforcer: CasbinEnforcerType;
    }): Promise<string[]>;
    /** Atomically reset a borrowed enforcer's model to exactly `lines` + rebuild role links. */
    static loadLinesIntoModel(opts: {
        enforcer: CasbinEnforcerType;
        lines: string[];
        helper: typeof CasbinHelperType;
    }): Promise<void>;
}
```

Source: `packages/core-server/src/components/auth/authorize/enforcers/policy-line-codec.ts`

## `PrincipalPolicyEdges`

*class*

The `edge` values of a `TPrincipalPolicyRow`: which branch of the principal-policy statement produced the row.

```ts
export declare class PrincipalPolicyEdges {
    static readonly DIRECT = "direct";
    static readonly ROLE_EDGE = "roleEdge";
    static readonly ROLE_GRANT = "roleGrant";
    static readonly DOMAIN_EDGE = "domainEdge";
}
```

Source: `packages/core-server/src/components/auth/authorize/adapters/scoped-casbin/policy-edges.ts`

## `RequestFrameMiddleware`

*class*

Makes every request a frame of its own: scoped, with the request, and nothing taken from around it. The user is not
copied: it is read from the request when it is needed, so an authentication that runs later is seen. A request that
already runs in its own frame keeps it, with what a middleware set around it.

```ts
export declare class RequestFrameMiddleware {
    static create(): MiddlewareHandler;
}
```

Source: `packages/core-server/src/execution/request-frame.middleware.ts`

## `RequestTrackerComponent`

*class*

Installs the request spy middleware on the application server, which tracks each request.

```ts
export declare class RequestTrackerComponent extends BaseComponent {
    private application;
    static readonly REQUEST_TRACKER_MW_BINDING_KEY: import("@venizia/ignis-inversion").TBindingKey<MiddlewareHandler>;
    constructor(application: BaseApplication);
    /** No `requestId()` here: the id is installed by `RESTApplication.registerDefaultMiddlewares()`, which runs first and uses `RequestIdGenerator`. Same UUID v4 shape hono's own default produces, but hono calls `crypto.randomUUID` unguarded, and a browser leaves that one `undefined` outside a secure context. */
    binding(): TValueOrPromise<void>;
}
```

Source: `packages/core-server/src/components/request-tracker/component.ts`

## `ResourceRoleManager`

*class*

Resource-axis (`g4`) role manager: `addMatchingFunc` would set `hasPattern` and disable DefaultRoleManager's O(1) fast path, so prefix ancestors are walked manually; `addLink` must stay idempotent because `buildRoleLinks` re-adds every edge once per request.

```ts
export declare class ResourceRoleManager extends BaseRoleManager implements RoleManager {
    private parents;
    constructor();
    clear(): Promise<void>;
    addLink(child: string, parent: string): Promise<void>;
    deleteLink(child: string, parent: string): Promise<void>;
    syncedHasLink(name1: string, name2: string): boolean;
    getRoles(name: string): Promise<string[]>;
    getUsers(name: string): Promise<string[]>;
    /** All stored prefix ancestors of a dotted code (`a.b.c` -> `a.b` -> `a`), not only the deepest, plus a literal stored `'*'` node - `objectMatch(anything, '*')` is always true, so a `g4` edge whose child is `'*'` must stay reachable from every request object. */
    private collectStoredAncestors;
}
```

Source: `packages/core-server/src/components/auth/authorize/role-managers/resource.ts`

## `ScalarUIProvider`

*class*

Renders the Scalar UI. Needs the optional `@scalar/hono-api-reference` package, and throws on render when it is not installed.

```ts
export declare class ScalarUIProvider extends BaseHelper implements IUIProvider {
    constructor();
    render(context: Context, config: IUIConfig, next: Next): Promise<Response | void>;
}
```

Source: `packages/core-server/src/components/api-reference/ui/scalar.ts`

## `ScopedCasbinAdapter`

*class*

Filtered casbin adapter for the scoped RBAC model: loads ONE principal's edges (role assignments,
memberships, grants) plus the shared structural hierarchy trees as casbin lines. Read-only.

EVERY branch below must select by `variant = <known value>` or `variant IN (<known values>)`.
Never `variant NOT IN (...)`, and never a bare select that classifies afterwards. Applications
store their own edge kinds in this same table (declared via `extraVariants`), and an exclusion
filter would sweep those unknown rows into a branch that has no idea what they mean. The current
shape makes an undeclared variant inert, which is what makes sharing the table safe.

```ts
export declare class ScopedCasbinAdapter extends BaseFilteredAdapter<ICasbinPolicyFilter> {
    protected readonly entities: IScopedCasbinEntities;
    protected readonly customGrantExpander: CustomGrantExpander;
    protected readonly resolveDomainEdges?: TResolveDomainEdgesFn;
    constructor(opts: {
        dataSource: ICasbinPolicySource;
        entities: IScopedCasbinEntities;
        resolveDomainEdges?: TResolveDomainEdgesFn;
    });
    /**
     * One wave: the principal-scoped CTE and the merged structural-edges query are issued together -
     * the role closure resolves in SQL, so neither waits on the other. Both sit in one `Promise.all`,
     * so whichever fails first is thrown and a later failure still has a handler.
     */
    loadFilteredPolicy(model: Model, filter: ICasbinPolicyFilter): Promise<void>;
    /**
     * The lines of the principal's own rows, and the hook's. `resolveDomainEdges` needs the domain
     * closure the principal-scoped CTE produces, so it starts after that query.
     */
    protected buildPrincipalLines(opts: {
        principal: {
            type: string;
            id: IdType;
        };
    }): Promise<{
        lines: string[];
        hookLines: string[];
    }>;
    /** Route one `direct` row to its casbin line, or to the grant batch. */
    protected collectDirectRow(opts: {
        row: TPrincipalPolicyRow;
        principal: {
            type: string;
            id: IdType;
        };
        lines: string[];
        directGrants: TGrantRow[];
    }): void;
    /**
     * Calls the `resolveDomainEdges` hook, if supplied, and turns its edges into `g3` lines using
     * the same shape the DOMAIN_EDGE branch emits. A throwing hook fails the load: without an edge a
     * DENY declared at a parent domain does not match, so a partial line set can grant what the full
     * one refuses, and it would be cached.
     */
    protected resolveDomainEdgeLines(opts: {
        principal: {
            type: string;
            id: IdType;
        };
        domains: string[];
    }): Promise<string[]>;
    /** Schema for a table, defaulting to `public`. */
    protected schemaOf(table: {
        schemaName?: string;
    }): string;
    /** The casbin domain token, built from the stored pair - one expression for every SELECT so they cannot drift. NULL reaches `buildGrantLines` as `ANY_MEMBER`. The alias is emitted raw for the same reason as in `softDeleteClause`: quoting folds it to a different case than the unquoted FROM alias. */
    protected domainTokenSelection(opts: {
        alias: string;
    }): SQL;
    /** Schema-qualified table reference (`"<schema>"."<table>"`) for use after FROM/JOIN with an alias. */
    protected qualifiedTable(opts: {
        table: {
            schemaName?: string;
            tableName: string;
        };
    }): SQL;
    /** `AND <alias>.<col> IS NULL` when soft-delete is on, else empty. The alias is emitted raw to match the unquoted FROM alias - quoting folds it to a different case and breaks the join. */
    protected softDeleteClause(opts: {
        alias: string;
    }): SQL;
    /** Soft-deleted permissions stay out of the join for an allow, not for a deny: deleting a permission must not lift a refusal. */
    protected grantPermissionClause(): SQL;
    /** An allow row that cannot be read is skipped with a log. A deny row refuses the whole load: dropped, a wider allow would win. */
    protected refuseOrSkip(opts: {
        row: TGrantRow;
        reason: string;
        args?: unknown[];
    }): void;
    /** One statement for everything scoped to a principal: its own edges, the role_inherits edges reachable from its roles, and the grants of that closure. `UNION` in the recursive term is what terminates a cyclic role graph. */
    protected queryPrincipalPolicies(opts: {
        principal: {
            type: string;
            id: IdType;
        };
    }): Promise<TPrincipalPolicyRow[]>;
    /** Turn fetched grant rows into casbin lines. Shared by the direct and role-closure branches. */
    protected buildGrantLines(opts: {
        subjectType: string;
        rows: TGrantRow[];
    }): Promise<string[]>;
    /** The two code-fixed structural trees only (`g4` resource, `g5` action) - constant regardless of tenant count. Domain edges (`g3`) grow with the domain count, so they are principal-scoped in {@link queryPrincipalPolicies} instead. */
    protected queryEdgePolicies(): Promise<string[]>;
}
```

Source: `packages/core-server/src/components/auth/authorize/adapters/scoped-casbin/adapter.ts`
