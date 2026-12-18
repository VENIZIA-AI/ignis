---
title: "@venizia/ignis (4 of 4)"
description: "Every export of @venizia/ignis, from the built declarations (generated)."
---

# `@venizia/ignis (4 of 4)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 4 of 4 of [`@venizia/ignis`](/references/api/venizia-ignis).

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
        readonly path: "/";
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
                headers: never;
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
    variant: import("drizzle-orm").NotNull<import("drizzle-orm").$Type<PgTextBuilderInitial<"variant", [string, ...string[]]>, "join_domain" | "assign_role" | "grant" | "role_inherits" | "domain_inherits" | "resource_inherits" | "action_inherits" | ExtraVariant>>;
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
    private readonly cached;
    private readonly loadLines;
    private readonly pendingLineFetches;
    constructor(opts: {
        cached: ICasbinEnforcerCachedRedis & {
            use: true;
        };
        loadLines: TPolicyLineLoader;
    });
    /** Fetch the user's lines, collapsing concurrent misses per key onto one extraction. Best-effort: two misses may race past the cache read and both extract (benign - per-user lines are identical). */
    fetch(opts: {
        user: IAuthorizationUser;
    }): Promise<string[]>;
    /** Drop the user's cached entry. */
    invalidate(opts: {
        user: IAuthorizationUser;
    }): Promise<{
        cacheKey: string;
        invalidatedKeys: number;
    }>;
    /** Drop then recompute the user's cached entry via `loadLines` - an isolated extraction (never a pooled serving enforcer), so a concurrent request cannot make the cache hold another user's lines. */
    rebuild(opts: {
        user: IAuthorizationUser;
    }): Promise<{
        cacheKey: string;
        lines: string[];
    }>;
    /** Compute the user's cache key and reject an empty result - consistent with the read path. */
    private resolveCacheKey;
    /** Single source of truth for the cache encoding. Used by the miss path and rebuild(). */
    private writeLines;
    /** Decode cached policy lines; on any corruption, log and return null so the caller refetches. */
    private parseLines;
}
```

Source: `packages/core-server/src/components/auth/authorize/enforcers/user-policy-line-cache.ts`
