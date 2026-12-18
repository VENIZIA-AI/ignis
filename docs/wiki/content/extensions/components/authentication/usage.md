---
title: Authentication Usage
description: Securing routes, implementing IAuthService, JWKS microservice patterns, and the built-in auth controller endpoints
difficulty: intermediate
---

# Authentication Usage

Task-oriented examples for the Authentication component. See the [Overview](./) for initial setup and the [API Reference](./api) for every option and class.

## Find what you need

| You want to | Go to |
|---|---|
| Require auth on a route, or make one public | [Securing routes](#securing-routes) |
| Implement sign-in, sign-up, or change-password | [Implementing IAuthService](#implementing-iauthservice) |
| Split issuer and verifier across services | [JWKS microservice patterns](#jwks-microservice-patterns) |
| See what happens on each request, step by step | [Auth flows](#auth-flows) |
| Accept both JWT and Basic on one route | [Multi-strategy authentication](#multi-strategy-authentication) |
| Encrypt JWT payload fields | [Token encryption (optional AES)](#token-encryption-optional-aes) |
| Read `CURRENT_USER` in a handler, with types | [Hono context extension](#hono-context-extension) |
| Call the built-in `/auth` endpoints | [API endpoints](#api-endpoints) |
| Add auth columns to a Drizzle table | [Entity column helpers](#entity-column-helpers) |

## Securing routes

**Require one strategy.** Add `authenticate` to the route config.

```typescript
const SECURE_ROUTE_CONFIG = {
  path: '/secure-data',
  method: HTTP.Methods.GET,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  responses: OpenAPIResponse.json({ description: 'Protected data', schema: z.object({ message: z.string() }) }),
} as const;
```

**Accept multiple strategies with fallback.** `mode: 'any'` (default) tries each strategy in order. The first success wins.

```typescript
const FALLBACK_AUTH_CONFIG = {
  path: '/api/data',
  method: HTTP.Methods.GET,
  authenticate: { strategies: [Authentication.STRATEGY_JWT, Authentication.STRATEGY_BASIC], mode: AuthenticationModes.ANY },
  responses: OpenAPIResponse.json({ description: 'Data via JWT or Basic', schema: z.object({ data: z.any() }) }),
} as const;
```

**Make a route public.** Leave `authenticate` out. An `authenticate` that names no strategy stops the boot.

```typescript
const PUBLIC_ROUTE_CONFIG = {
  path: '/public',
  method: HTTP.Methods.GET,
  responses: OpenAPIResponse.json({ description: 'Public endpoint', schema: z.object({ message: z.string() }) }),
} as const;
```

A generated route that inherits the controller's `authenticate` is opened with `authenticate: { skip: true }` in its `routes` entry.

**Use `authenticate()` as raw Hono middleware.** Use this outside route configs - for a plain Hono sub-app, for example.

```typescript
import { authenticate, Authentication, AuthenticationModes } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const authMiddleware = authenticate({ strategies: [Authentication.STRATEGY_JWT], mode: AuthenticationModes.ANY });

app.get('/protected', authMiddleware, context => {
  const user = context.get(Authentication.CURRENT_USER);
  return context.json({ userId: user?.userId }, HTTP.ResultCodes.RS_2.Ok);
});
```

**Read the authenticated user in a handler.**

```typescript
import {
  Authentication,
  BaseRESTController,
  controller,
  get,
  type TRouteContext,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

@controller({ path: '/' })
export class SecureDataController extends BaseRESTController {
  constructor() {
    super({ scope: SecureDataController.name });
  }

  @get({ configs: SECURE_ROUTE_CONFIG })
  getData(context: TRouteContext) {
    const user = context.get(Authentication.CURRENT_USER);
    return context.json({ message: `Hello ${user?.userId}` }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

**Skip authentication dynamically from a preceding middleware.** Useful for internal API keys or webhooks.

```typescript
import { Authentication } from '@venizia/ignis';
import { defineMiddleware } from 'hono/handler';

const conditionalAuthMiddleware = defineMiddleware(async (context, next) => {
  if (context.req.header('X-API-Key') === 'valid-api-key') {
    context.set(Authentication.SKIP_AUTHENTICATION, true);
  }
  return next();
});
```

## Implementing IAuthService

The built-in auth controller (`useAuthController: true`) delegates every route to a service you provide. That service implements `IAuthService`.

**JWS-backed service.**

```typescript
import {
  BaseService, inject, IAuthService, IJWTTokenPayload, JWSTokenService,
  BindingKey, BindingNamespaces, TSignInRequest, TSignUpRequest, TChangePasswordRequest, TContext,
} from '@venizia/ignis';
import { getError } from '@venizia/ignis-helpers';
import { Env } from 'hono';

export class AuthenticationService extends BaseService implements IAuthService {
  constructor(
    @inject({ key: BindingKey.build<JWSTokenService>({ namespace: BindingNamespaces.SERVICE, key: JWSTokenService.name }) })
    private _tokenService: JWSTokenService,
  ) {
    super({ scope: AuthenticationService.name });
  }

  async signIn(context: TContext<Env>, opts: TSignInRequest): Promise<{ token: string }> {
    const { identifier, credential } = opts;
    const user = await this.userRepo.findByIdentifier(identifier);

    if (!user || !await this.verifyCredential(credential, user)) {
      throw getError({ message: 'Invalid credentials' });
    }

    const payload: IJWTTokenPayload = { userId: user.id, roles: user.roles };
    const token = await this._tokenService.generate({ payload });
    return { token };
  }

  async signUp(context: TContext<Env>, opts: TSignUpRequest): Promise<Record<string, unknown>> { /* your logic */ }
  async changePassword(context: TContext<Env>, opts: TChangePasswordRequest): Promise<Record<string, unknown>> { /* your logic */ }
}
```

**JWKS-backed service.** Same shape, inject `JWKSIssuerTokenService` instead.

```typescript
constructor(
  @inject({ key: BindingKey.build<unknown>({ namespace: BindingNamespaces.SERVICE, key: JWKSIssuerTokenService.name }) })
  private _tokenService: JWKSIssuerTokenService,
) { super({ scope: AuthenticationService.name }); }
```

**Implement `refreshToken` (optional).** It re-issues a token from the caller's currently valid one. IGNIS has no separate refresh token.

```typescript
async refreshToken(context: TContext<Env>): Promise<{ token: string }> {
  const currentUser = context.get(Authentication.CURRENT_USER);
  const token = await this._tokenService.generate({ payload: currentUser });
  return { token };
}
```

> [!NOTE]
> IGNIS does not enforce rotation or revocation policy. If you need to invalidate old tokens after refresh, implement that inside your `refreshToken`.

**Implement `getUserInformation` (optional).** Backs both `GET /me` and `GET /who-am-i?withUserInformation=true`.

```typescript
async getUserInformation(context: TContext<Env>, _opts: Record<string, unknown>): Promise<Record<string, unknown>> {
  const currentUser = context.get(Authentication.CURRENT_USER);
  return this.userRepository.findById({ id: currentUser.userId });
}
```

## JWKS microservice patterns

**Issuer + verifier split.** One service signs, others only verify - no shared secret to distribute.

```mermaid
flowchart LR
    CLIENT["Client App"]
    subgraph AUTH["Auth Service (JWKS Issuer)"]
        SIGNIN["POST /auth/sign-in"]
        CERTS["GET /certs"]
    end
    subgraph API["API Service (JWKS Verifier)"]
        DATA["GET /api/data"]
    end
    CLIENT -->|"1. Sign in"| SIGNIN
    SIGNIN -->|"2. JWT token"| CLIENT
    CLIENT -->|"3. Request + Bearer token"| DATA
    DATA -->|"4. Fetch JWKS"| CERTS
    CERTS -->|"5. Public keys"| DATA
    DATA -->|"6. Verified response"| CLIENT
```

```typescript
// Auth service (issuer)
this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWKS,
  options: {
    mode: JWKSModes.ISSUER, algorithm: 'ES256',
    keys: { driver: JWKSKeyDrivers.FILE, format: JWKSKeyFormats.PEM, private: './keys/private.pem', public: './keys/public.pem' },
    kid: 'auth-key-1', getTokenExpiresFn: () => 86400,
    claims: { issuer: 'https://auth-service.internal', audience: 'api-service' },
  },
});

// API service (verifier)
this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWKS,
  options: {
    mode: JWKSModes.VERIFIER,
    jwksURL: 'https://auth-service.internal/certs',
    claims: { issuer: 'https://auth-service.internal', audience: 'api-service' }, // what the issuer stamps
    verify: { algorithms: ['ES256'] },                                          // required: the verifier cannot know it
    cacheTTL: { value: 12, unit: DurationUnits.HOUR },
    cooldown: { value: 30, unit: DurationUnits.SECOND },
  },
});
```

The verifier requires the `iss` and `aud` the issuer stamps, so a token minted for another service is refused. It also requires `verify.algorithms`: a verifier cannot know what the issuer signs with, and a boot without it is refused.

**Fetch a JWKS over http inside a private network.** A JWKS URL is `https:`, unless its host is loopback or its origin is listed in `jwks.trusted`. List the in-cluster origins, each as the URL parser writes it: scheme, host and a non-default port (`http://auth-service`, `http://10.0.0.5:8080`). Each port is its own entry. The same list covers the callers of a service-to-service setup.

```typescript
// JWKS verifier
options: { mode: JWKSModes.VERIFIER, jwksURL: 'http://auth-service:3000/certs', jwks: { trusted: ['http://auth-service:3000'] }, /* claims, verify.algorithms */ }

// Service assertions: every caller's jwksURL
{ name: 'inventory', callers: { commerce: 'http://commerce:3000/svc-certs' }, jwks: { trusted: ['http://commerce:3000'] }, /* resolvePrincipal */ }

// An internal service reached by address: the IP and port, or an IPv6 address in brackets
jwks: { trusted: ['http://10.0.0.5:8080', 'http://[fd00::1]:8443'] }
```

**Call another service with a signed assertion.** A caller with `keys` signs every outgoing request with a fetcher hook. The hook runs before each send, retries included, so every attempt carries a fresh `jti`. It signs the method and the percent-encoded path of the request and sets the `ServiceAssertion.HEADER` header; `Authorization` is left alone.

```typescript
import { NativeFetcher } from '@venizia/ignis-helpers';

const pricing = new NativeFetcher({
  name: 'pricing-client',
  hooks: { onRequest: signer.createRequestHook({ audience: 'pricing' }) },
  defaults: { retry: { maxAttempts: 3 } },
});

const response = await pricing.post({ url: 'https://pricing.internal/v1/api/calc', body: { sku } });
```

`signer` is the `ServiceAssertionSignerService`. A call signed for one audience is refused by every other callee.

**Generate ES256 or RS256 keys.**

```bash
# ES256
openssl ecparam -genkey -name prime256v1 -noout -out private.pem
openssl ec -in private.pem -pubout -out public.pem

# RS256
openssl genrsa -out private.pem 2048
openssl rsa -in private.pem -pubout -out public.pem
```

> [!WARNING]
> Never commit private keys to version control.

**Use inline keys instead of files.** For serverless or restricted-filesystem environments, switch `driver` to `text`.

```typescript
keys: {
  driver: JWKSKeyDrivers.TEXT,
  format: JWKSKeyFormats.PEM,
  private: process.env.JWKS_PRIVATE_KEY!, // PEM string from env
  public: process.env.JWKS_PUBLIC_KEY!,
}
```

**Share AES payload encryption across issuer and verifier.** Both sides need the identical `applicationSecret` - the verifier decrypts what the issuer encrypted.

```typescript
import { AppEnvs } from '@venizia/ignis-helpers';

const applicationSecret = AppEnvs.get('APP_ENV_APPLICATION_SECRET');

// Issuer
const issuer = { mode: JWKSModes.ISSUER, /* claims, ... */ applicationSecret };

// Verifier - must match
const verifier = { mode: JWKSModes.VERIFIER, jwksURL: '...', /* claims, verify.algorithms, ... */ applicationSecret };
```

## Auth flows

- **JWS:** extract Bearer token -> `jose.jwtVerify()` with the shared secret -> decrypt payload (if AES configured) -> set `CURRENT_USER`.
- **JWKS Issuer:** extract Bearer token -> `ensureInitialized()` (lazy-loads keys once) -> `jwtVerify()` with the public key -> decrypt payload -> set `CURRENT_USER`.
- **JWKS Verifier:** extract Bearer token -> `ensureInitialized()` (creates the remote JWKS verifier once) -> `jwtVerify()` with the remote JWKS -> decrypt payload -> set `CURRENT_USER`.
- **Basic:** decode `Authorization: Basic <base64>` -> call your `verifyCredentials` callback -> on `null`, throw `401`; on a user, set `CURRENT_USER`.

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as Auth Middleware
    participant S as Strategy
    participant SVC as TokenService

    C->>MW: Request + Authorization header
    MW->>S: authenticate(context)
    S->>SVC: extractCredentials(context)
    SVC-->>S: { type, token } | { username, password }
    S->>SVC: verify(...)
    SVC-->>S: IAuthUser
    S-->>MW: IAuthUser
    MW->>MW: Set CURRENT_USER + AUDIT_USER_ID
    MW->>C: Continue to handler
```

## Multi-strategy authentication

| Mode | Behavior | Use case |
|------|----------|----------|
| `'any'` (default) | Tried in order; first success wins | Fallback auth (JWT primary, Basic for legacy clients) |
| `'all'` | Every strategy must pass; first failure rejects | Multi-factor authentication |

In `'any'` mode, a failing strategy is logged at debug level and not returned. When all of them fail, the response is `401` listing the tried strategies.

In `'all'` mode, the **first** strategy's user payload is the identity source.

```mermaid
flowchart TD
    REQ["Request arrives"] --> MODE{"mode?"}
    MODE -->|"any"| S1{"Strategy 1"}
    S1 -->|"Success"| WIN["Set user, continue"]
    S1 -->|"Fail"| S2{"Strategy 2"}
    S2 -->|"Success"| WIN
    S2 -->|"Fail"| FAIL_ANY["401: Tried strategies"]
    MODE -->|"all"| A1{"Strategy 1"}
    A1 -->|"Fail"| FAIL_ALL["Exception propagates"]
    A1 -->|"Pass"| A2{"Strategy 2"}
    A2 -->|"Fail"| FAIL_ALL
    A2 -->|"Pass"| CHECK{"userId?"}
    CHECK -->|"Yes"| WIN2["Set user, continue"]
    CHECK -->|"No"| FAIL_ID["401: Failed to identify user"]
```

## Token encryption (optional AES)

AES payload encryption is off by default. It only activates when you set `applicationSecret` on the JWS/JWKS options.

| Aspect | Behavior |
|---|---|
| Default | Off. Without `applicationSecret`, payloads stay standard plaintext JWT. |
| Standard fields | `iss`, `sub`, `aud`, `jti`, `nbf`, `exp`, `iat` are never encrypted, on either side. |
| Other fields | Both the key and the value are AES-encrypted |
| Serialization | `JSON.stringify` by default |
| Secret | Must stay constant. Changing `applicationSecret` invalidates every existing token. |
| Issuer/verifier match | Both sides need the identical secret, and identical `fieldCodecs` if you use them. |

Other fields, in detail:

- A `null` value is encrypted like any other and decodes as `null`, so an encrypted token decodes to the same payload as a plain one.
- A `null` never reaches a field codec.
- An `undefined` value is skipped, as JSON drops it, and the claim is absent.

For `roles`, opt in to `AuthenticationFieldCodecs.ROLES_CODEC`. It serializes roles as pipe-separated `id|identifier|priority` strings instead of JSON. A role's id and identifier cannot hold the separator `|`, and its priority is a whole number: signing another role fails with status 500.

```typescript
import { AppEnvs } from '@venizia/ignis-helpers';

this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWS,
  options: {
    jwtSecret: AppEnvs.getRequired('APP_ENV_JWT_SECRET'),
    getTokenExpiresFn: () => 86400,
    claims: { issuer: 'my-api', audience: 'my-api' },
    applicationSecret: AppEnvs.get('APP_ENV_APPLICATION_SECRET'), // enables AES encryption
    fieldCodecs: [AuthenticationFieldCodecs.ROLES_CODEC],       // optional, opt-in
  },
});
```

## Read the claims your app adds

`IAuthUser` and `IJWTTokenPayload` carry an open `[extra]` index typed `unknown`, so an extra claim reads as `unknown` until you declare it. Declare it once, on the interface where the framework exports it, and every read is typed with no cast and no parse:

```typescript
// src/common/auth-claims.ts: any file of your program
declare module '@venizia/ignis' {
  interface IAuthUser {
    tenantId: string;
  }
}

export {};
```

```typescript
import { Authentication } from '@venizia/ignis';

const user = context.get(Authentication.CURRENT_USER);
const tenantId: string = user.tenantId; // typed by the declaration above
```

A declared member must be assignable to `unknown`, the type of the open index: every type is. `IJWTTokenPayload` extends `IAuthUser`, so the same declaration types the claims of a token payload. The file only has to be part of the TypeScript program (under your `tsconfig` `include`); nothing imports it.

## Hono context extension

The module augments Hono's `ContextVariableMap` (a plain interface, not generic) so `c.get()` is type-safe:

```typescript
declare module 'hono' {
  interface ContextVariableMap {
    [Authentication.CURRENT_USER]: IAuthUser;
    [Authentication.AUDIT_USER_ID]: IdType;
  }
}
```

| Constant | Key string | Type | Description |
|----------|-----------|------|-------------|
| `Authentication.CURRENT_USER` | `auth.current.user` | `IAuthUser` | Authenticated user payload |
| `Authentication.AUDIT_USER_ID` | `audit.user.id` | `IdType` | Authenticated user's ID |
| `Authentication.SKIP_AUTHENTICATION` | `authentication.skip` | `boolean` | Set `true` to bypass authentication |

## API endpoints

The built-in auth controller exists only when `REST_OPTIONS.useAuthController: true` is set - see [Setup](./#common-tasks).

| Method | Path | Auth required | Description |
|--------|------|---------------|-------------|
| `POST` | `/auth/sign-in` | No | Authenticate, receive a JWT |
| `POST` | `/auth/sign-up` | Configurable (`requireAuthenticatedSignUp`) | Create a user account |
| `POST` | `/auth/change-password` | JWT | Change the authenticated user's password |
| `POST` | `/auth/token/refresh` | JWT | Re-issue a token from the caller's valid JWT |
| `GET` | `/auth/who-am-i` | JWT | Return the JWT payload, optionally merged with `getUserInformation` |
| `GET` | `/auth/me` | JWT | Return `getUserInformation` result directly |
| `GET` | `/certs` | No | JWKS endpoint (Issuer mode only) |

> [!NOTE]
> `/auth` is configurable via `controllerOpts.restPath`. `/certs` is configurable via `rest.path` in `IJWKSIssuerOptions`, and is intentionally unauthenticated.

**`POST /auth/sign-in`** - body defaults to `SignInRequestSchema` (nested `identifier`/`credential`), overridable via `payload.signIn`.

```json
{ "token": "eyJhbGciOiJFUzI1NiIsImtpZCI6Im15LWtleS1pZC0xIn0..." }
```

**`POST /auth/sign-up`** - public unless `requireAuthenticatedSignUp: true`. Body defaults to a flat `SignUpRequestSchema` (`username`, `credential`) - unlike sign-in, the shape isn't nested.

**`POST /auth/change-password`** - always requires JWT. Body defaults to `ChangePasswordRequestSchema`: `scheme`, `oldCredential`, `newCredential` and `userId`, all four required.

**`POST /auth/token/refresh`** - always requires JWT, no request body. Returns `501` if `IAuthService.refreshToken` isn't implemented.

**`GET /auth/who-am-i`** - always requires JWT. The `withUserInformation` query param (`true`, `false`, `1`, `0`; default `false`) attaches a `userInformation` field from `getUserInformation`. Returns `501` if you request that field without implementing `getUserInformation`.

```json
{ "userId": "123", "roles": [{ "id": "1", "identifier": "admin", "priority": 0 }] }
```

**`GET /auth/me`** - always requires JWT, delegating entirely to `getUserInformation(context, {})`. The response is not merged with the JWT payload. Returns `501` if `getUserInformation` isn't implemented.

> [!TIP]
> One `getUserInformation` implementation backs both routes. Use `GET /me` for the raw profile. Use `GET /who-am-i?withUserInformation=true` to get it merged with the principal in one round-trip.

**`GET /certs`** (Issuer mode only) - public, returns the JSON Web Key Set with `Cache-Control: public, max-age=3600, stale-while-revalidate=86400`.

```json
{ "keys": [{ "kty": "EC", "kid": "my-key-id-1", "use": "sig", "alg": "ES256", "crv": "P-256", "x": "...", "y": "..." }] }
```

## Entity column helpers

Column helper functions return pre-configured Drizzle columns for auth-related tables - spread them into `pgTable()` alongside your own columns.

```typescript
import { pgTable, text } from 'drizzle-orm/pg-core';
import {
  AuthModelColumn,
  PostgresIdEnricher,
  PostgresTzEnricher,
} from '@venizia/ignis';

export const users = pgTable('users', {
  ...PostgresIdEnricher.generateColumnDefs(),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...AuthModelColumn.buildUser({ idType: 'number' }),
  username: text('username').unique().notNull(),
  passwordHash: text('password_hash').notNull(),
});

export const roles = pgTable('roles', { ...PostgresIdEnricher.generateColumnDefs(), ...PostgresTzEnricher.generateColumnDefs(), ...AuthModelColumn.buildRole() });
export const permissions = pgTable('permissions', { ...PostgresIdEnricher.generateColumnDefs(), ...PostgresTzEnricher.generateColumnDefs(), ...AuthModelColumn.buildPermission() });
export const policyDefinitions = pgTable('policy_definitions', { ...PostgresIdEnricher.generateColumnDefs(), ...PostgresTzEnricher.generateColumnDefs(), ...AuthModelColumn.buildPolicyDefinition() });
```

The old function names of these methods are removed. `bun run devz codemod namespace-functions` moves a call written with one to the class form.

**`AuthModelColumn.buildUser(opts: { idType })`** - `idType` is required: `'number'` or `'string'`, the type of the user id.

| Column | DB column | Type | Default | Description |
|--------|-----------|------|---------|-------------|
| `realm` | `realm` | `text` | `''` | Multi-tenancy realm identifier |
| `status` | `status` | `text` | `UserStatuses.UNKNOWN` | User lifecycle status |
| `type` | `type` | `text` | `UserTypes.SYSTEM` | `SYSTEM` or `LINKED` |
| `activatedAt` | `activated_at` | `timestamp (tz)` | `null` | Activation timestamp |
| `lastLoginAt` | `last_login_at` | `timestamp (tz)` | `null` | Last login timestamp |
| `parentId` | `parent_id` | `integer` or `text` | `null` | `integer` for `idType: 'number'`, `text` for `'string'` |

**`AuthModelColumn.buildRole()`** - no options.

| Column | DB column | Type | Default | Description |
|--------|-----------|------|---------|-------------|
| `identifier` | `identifier` | `text` (unique) | -- | For example, `'admin'`, `'editor'` |
| `name` | `name` | `text` | -- | Human-readable name |
| `description` | `description` | `text` | `null` | Optional |
| `priority` | `priority` | `integer` | -- | Lower = higher priority |
| `status` | `status` | `text` | `RoleStatuses.ACTIVATED` | Role lifecycle status |

**`AuthModelColumn.buildPermission(opts?: { idType })`**

| Column | DB column | Type | Default | Description |
|--------|-----------|------|---------|-------------|
| `code` | `code` | `text` (unique) | -- | Unique permission code |
| `name` | `name` | `text` | -- | Display name |
| `subject` | `subject` | `text` | -- | For example, `'User'`, `'Order'` |
| `method` | `method` | `text` | -- | For example, `'GET'`, `'POST'` |
| `action` | `action` | `text` | -- | For example, `'read'`, `'write'` |
| `scope` | `scope` | `text` | -- | Permission scope |
| `description` | `description` | `text` | `null` | Optional |
| `parentId` | `parent_id` | `text` or `integer` | `null` | Depends on `idType` |

**`AuthModelColumn.buildPolicyDefinition(opts?: { idType })`** - Casbin-style policies mapping subjects to targets.

| Column | DB column | Type | Nullable | Description |
|--------|-----------|------|----------|-------------|
| `variant` | `variant` | `text` | No | One of the seven `AuthorizationPolicyVariants` edge kinds |
| `subjectType` | `subject_type` | `text` | No | For example, `'user'`, `'Role'` |
| `targetType` | `target_type` | `text` | No | For example, `'Permission'`, `'Role'` |
| `action` | `action` | `text` | Yes | Policy action |
| `effect` | `effect` | `text` | Yes | `'allow'` / `'deny'` |
| `domainType` | `domain_type` | `text` | Yes | The tenant node's type, for example `'Organization'`, or the `'SYSTEM_WIDE'` scope literal |
| `subjectId` | `subject_id` | `text` or `integer` | No | Depends on `idType` |
| `targetId` | `target_id` | `text` or `integer` | No | Depends on `idType` |
| `domainId` | `domain_id` | `text` or `integer` | Yes | The tenant row's bare id. Depends on `idType` |
| `metadata` | `metadata` | `jsonb` | Yes | Free-form metadata. Only some grants populate it |

The seven `variant` values: `grant`, `assign_role`, `role_inherits`, `join_domain`, `domain_inherits`, `resource_inherits`, `action_inherits`.

All `idType` options default to `'number'` (`integer` columns). Pass `'string'` for `text` columns - UUID primary keys, for example.

The domain is two columns, never one. Only three pairs are legal: both `null` (every domain the subject belongs to), `'SYSTEM_WIDE'` with a `null` id, or a real type paired with a real id. `AuthModelColumn.buildPolicyDefinitionDomainShapeCheck()` returns exactly that as CHECK predicate text for your migration. The casbin `<Type>_<id>` token is not stored - `ScopedCasbinAdapter` assembles it in SQL at read time.

`'p'` and `'g'` are Casbin rule prefixes, not `variant` values - each `variant` maps to one of them internally. See the [Authorization component](../authorization/) to build these tables end to end. Its [Usage guide](../authorization/usage) covers policy definitions, domain scoping, and the adapter that reads this table.

## See also

- [Overview](./) - initial setup and binding keys
- [API Reference](./api) - full option tables, service class hierarchy, strategy registry
- [Error Reference](./errors) - every error message and how to fix it
