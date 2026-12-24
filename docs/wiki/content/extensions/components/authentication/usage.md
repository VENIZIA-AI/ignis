---
title: Authentication Usage
description: Protect routes, implement IAuthService, run JWKS across services, sign service assertions, and add auth entity columns.
difficulty: intermediate
---

# Authentication Usage

**How do you wire sign-in endpoints, multi-strategy fallbacks, microservice JWKS, and service-to-service assertions without repeating auth boilerplate?** This guide covers the patterns you need when building an app on `AuthenticateComponent`.

If the [Overview](./) bolts one badge reader onto the front door, this page configures lobby fallback rules, reception badge issuing, satellite-office verification, and signed courier slips between services. For full option tables and method signatures, see [Authentication Reference](./api).

## Protecting routes and skipping auth

Add `authenticate` to a route config to require authentication. **Routes are public by default** when `authenticate` is omitted; passing `authenticate` with an empty `strategies` array fails boot. On generated CRUD controllers with controller-level auth, open one route with `authenticate: { skip: true }`.

Outside controller configs, apply `authenticate()` directly on a Hono app:

```ts
import { authenticate, Authentication, AuthenticationModes } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import type { Hono } from 'hono';

function mountProtectedRoute(opts: { app: Hono }) {
  const requireJwt = authenticate({
    strategies: [Authentication.STRATEGY_JWT],
    mode: AuthenticationModes.ANY,
  });

  opts.app.get('/protected', requireJwt, (context) => {
    const user = context.get(Authentication.CURRENT_USER);
    return context.json({ userId: user.userId }, HTTP.ResultCodes.RS_2.Ok);
  });
}
```

To bypass authentication dynamically in an earlier middleware (for example, an internal webhook), set `Authentication.SKIP_AUTHENTICATION` to `true` after constant-time verification:

```ts
import { Authentication } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';
import { defineMiddleware } from 'hono/handler';
import { timingSafeEqual } from 'node:crypto';

const internalKeyBypass = defineMiddleware(async (context, next) => {
  const expected = AppEnvs.get('APP_ENV_INTERNAL_API_KEY');
  const provided = context.req.header('x-api-key');

  if (expected && provided) {
    const providedBuf = Buffer.from(provided);
    const expectedBuf = Buffer.from(expected);
    if (providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf)) {
      context.set(Authentication.SKIP_AUTHENTICATION, true);
    }
  }

  return next();
});
```

IGNIS augments Hono's `ContextVariableMap` for `CURRENT_USER`, `AUDIT_USER_ID`, and `SKIP_AUTHENTICATION` so `context.get(...)` and `context.set(...)` are typed automatically. See [Context variables](./api#context-variables).

## Multi-Strategy Authentication

Combine strategies on a route with `authenticate.strategies` and `authenticate.mode`:

| Mode | Behavior | Identity source |
|---|---|---|
| `AuthenticationModes.ANY` (`'any'`, default) | Runs strategies in order; first passing strategy with a `userId` wins. Failures log at debug and return `401` only when all fail. | First passing strategy |
| `AuthenticationModes.ALL` (`'all'`) | Every strategy must pass; first failure rejects immediately. | First strategy's `IAuthUser` (must include `userId`, else `401`) |

```ts
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  AuthenticationModes,
  type IAuthRouteConfig,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

export const DataRouteConfigs = {
  GET_DATA: {
    path: '/data',
    method: HTTP.Methods.GET,
    authenticate: {
      strategies: [Authentication.STRATEGY_JWT, Authentication.STRATEGY_BASIC],
      mode: AuthenticationModes.ANY,
    },
    responses: OpenAPIResponse.json({
      description: 'Protected data via JWT or Basic',
      schema: z.object({ items: z.array(z.string()) }),
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;
```

An unregistered strategy name logs an `error` at boot rather than aborting startup. Call `AuthenticationStrategyRegistry.getInstance().assertRegistered({ names, scope })` in your startup check if you want boot to fail on unknown names.

## Configuring Basic auth

Bind `BASIC_OPTIONS` with `verifyCredentials` and register `BasicAuthenticationStrategy`:

```ts
// Inside Application.preConfigure()
import {
  AuthenticateBindingKeys,
  AuthenticateComponent,
  Authentication,
  AuthenticationStrategyRegistry,
  BasicAuthenticationStrategy,
  type TBasicTokenServiceOptions,
} from '@venizia/ignis';
import { CredentialHash } from '@venizia/ignis-helpers';
import { UserRepository } from '#src/repositories';

this.bind<TBasicTokenServiceOptions>({ key: AuthenticateBindingKeys.BASIC_OPTIONS }).toValue({
  verifyCredentials: async ({ credentials }) => {
    const userRepo = this.get({ target: UserRepository });
    const user = await userRepo.findOne({ filter: { where: { username: credentials.username } } });
    if (!user) {
      return null;
    }

    const valid = await CredentialHash.verify({
      password: credentials.password,
      hash: user.passwordHash,
    });
    return valid ? { userId: user.id } : null;
  },
});

this.component(AuthenticateComponent);

AuthenticationStrategyRegistry.getInstance().register({
  container: this,
  strategies: [{ name: Authentication.STRATEGY_BASIC, strategy: BasicAuthenticationStrategy }],
});
```

`BasicTokenService` rejects an empty username with `401`; an empty password still reaches `verifyCredentials`. Returning `null` triggers `401`.

## Implementing IAuthService

Enable the built-in `/auth` controller by binding `REST_OPTIONS` with `useAuthController: true` (requires `JWT_OPTIONS`) and implementing `IAuthService`. In JWKS issuer mode, inject `JWKSIssuerTokenService` instead of `JWSTokenService`.

```ts
// src/services/authentication.service.ts
import {
  Authentication,
  BaseService,
  type IAuthService,
  type IJWTTokenPayload,
  inject,
  JWSTokenService,
  service,
  type TChangePasswordRequest,
  type TContext,
  type TSignInRequest,
  type TSignUpRequest,
} from '@venizia/ignis';
import { CredentialHash, getError, HTTP } from '@venizia/ignis-helpers';
import type { Env } from 'hono';
import { UserRepository } from '#src/repositories';

@service()
export class AuthenticationService extends BaseService implements IAuthService {
  constructor(
    @inject({ target: JWSTokenService })
    private readonly tokenService: JWSTokenService,

    @inject({ target: UserRepository })
    private readonly userRepository: UserRepository,
  ) {
    super({ scope: AuthenticationService.name });
  }

  async signIn(_context: TContext<Env>, opts: TSignInRequest): Promise<{ token: string }> {
    const user = await this.userRepository.findOne({
      filter: { where: { username: opts.identifier.value } },
    });

    const valid =
      user &&
      (await CredentialHash.verify({ password: opts.credential.value, hash: user.passwordHash }));

    if (!valid) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
        message: 'Invalid credentials',
      });
    }

    const payload: IJWTTokenPayload = { userId: user.id };
    const token = await this.tokenService.generate({ payload });
    return { token };
  }

  async signUp(_context: TContext<Env>, opts: TSignUpRequest): Promise<{ userId: string }> {
    const passwordHash = await CredentialHash.create({ password: opts.credential });
    const { data: created } = await this.userRepository.create({
      data: { username: opts.username, passwordHash },
    });
    return { userId: String(created.id) };
  }

  // `currentUser.userId` is an `IdType`; the `users` table below has number ids.
  async changePassword(
    context: TContext<Env>,
    opts: TChangePasswordRequest,
  ): Promise<{ updated: boolean }> {
    const currentUser = context.get(Authentication.CURRENT_USER);

    if (String(opts.userId) !== String(currentUser.userId)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Forbidden,
        message: 'Cannot change another user password',
      });
    }

    const user = await this.userRepository.findById({ id: Number(currentUser.userId) });
    const valid =
      user &&
      (await CredentialHash.verify({ password: opts.oldCredential, hash: user.passwordHash }));

    if (!valid) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
        message: 'Invalid credentials',
      });
    }

    const passwordHash = await CredentialHash.create({ password: opts.newCredential });
    await this.userRepository.updateById({ id: Number(currentUser.userId), data: { passwordHash } });
    return { updated: true };
  }

  async refreshToken(context: TContext<Env>): Promise<{ token: string }> {
    const currentUser = context.get(Authentication.CURRENT_USER);
    const user = await this.userRepository.findById({ id: Number(currentUser.userId) });

    if (!user) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
        message: 'Invalid credentials',
      });
    }

    const payload: IJWTTokenPayload = { userId: user.id };
    const token = await this.tokenService.generate({ payload });
    return { token };
  }

  async getUserInformation(
    context: TContext<Env>,
    _opts: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const currentUser = context.get(Authentication.CURRENT_USER);
    const user = await this.userRepository.findById({ id: Number(currentUser.userId) });
    return { id: user?.id, username: user?.username };
  }
}
```

Register the service and bind `REST_OPTIONS` before `this.component(AuthenticateComponent)`:

```ts
import {
  AuthenticateBindingKeys,
  BindingKey,
  BindingNamespaces,
  type IAuthService,
  type TAuthenticationRESTOptions,
} from '@venizia/ignis';
import { AuthenticationService } from '#src/services/authentication.service';

this.service(AuthenticationService);

this.bind<TAuthenticationRESTOptions>({ key: AuthenticateBindingKeys.REST_OPTIONS }).toValue({
  useAuthController: true,
  controllerOpts: {
    restPath: '/auth',
    serviceKey: BindingKey.build<IAuthService>({
      namespace: BindingNamespaces.SERVICE,
      key: AuthenticationService.name,
    }),
  },
});
```

Defaults and security notes:

- **`POST /auth/sign-up` is public by default.** Set `requireAuthenticatedSignUp: true` to require JWT auth.
- **Check `opts.userId` in `changePassword`.** The default body includes `userId`; verify it matches `context.get(Authentication.CURRENT_USER).userId` so callers cannot change another user's password.
- **No built-in refresh token or revocation.** The endpoint only needs a JWT that is still valid. Build the new payload from the database, as above: signing `CURRENT_USER` again copies the old claims, so a user who lost a role keeps it for as long as they refresh. Add rotation or revocation there if you need it.
- **Varying per-token claims.** Pass `claims: { audience, subject, jwtId }` to `generate(...)`; configured `claims.issuer` and `claims.audience` override conflicting keys on `payload`.

## API Endpoints

Mounted under `controllerOpts.restPath` (`'/auth'`) when `useAuthController: true`. JWKS issuer mode also mounts `/certs`, and service-assertion signing mounts `/svc-certs`.

| Method | Default path | Auth required | Notes |
|---|---|---|---|
| `POST` | `/auth/sign-in` | No | Default body: `SignInRequestSchema` (nested `identifier`/`credential`). |
| `POST` | `/auth/sign-up` | No (default) | Public unless `requireAuthenticatedSignUp: true`. Default body: flat `SignUpRequestSchema` (`username`, `credential`, min 8 chars). |
| `POST` | `/auth/change-password` | JWT | Default body: `ChangePasswordRequestSchema` (`scheme`, `oldCredential`, `newCredential`, `userId`). |
| `POST` | `/auth/token/refresh` | JWT | No body. Returns `501` if `refreshToken` is omitted. |
| `GET` | `/auth/who-am-i` | JWT | Returns `CURRENT_USER`. Query `withUserInformation` (`true`/`false`/`1`/`0`, default `false`) attaches `userInformation` (returns `501` if `getUserInformation` is omitted). |
| `GET` | `/auth/me` | JWT | Returns `getUserInformation(context, {})` directly. Returns `501` if omitted. |
| `GET` | `/certs` | No (public) | JWKS issuer mode only (`Cache-Control: public, max-age=3600, stale-while-revalidate=86400`). |
| `GET` | `/svc-certs` | No (public) | Service assertions with `keys` only (`Cache-Control: public, max-age=600, stale-while-revalidate=86400`). |

Override `/auth` request or response schemas via `controllerOpts.payload` (see [TDefineAuthControllerOpts](./api#tdefineauthcontrolleropts)).

## JWKS across services

One issuer signs with its private key and serves public keys at `/certs`; verifiers fetch that key set without holding any secret:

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
    CLIENT -->|"Sign in"| SIGNIN
    SIGNIN -->|"JWT"| CLIENT
    CLIENT -->|"Bearer token"| DATA
    DATA -->|"Fetch JWKS"| CERTS
    CERTS -->|"Public keys"| DATA
    DATA -->|"Response"| CLIENT
```

```ts
// Auth service (issuer) - register JWKSIssuerAuthenticationStrategy under STRATEGY_JWT
import {
  AuthenticateBindingKeys,
  JOSEStandards,
  JWKSAlgorithms,
  JWKSKeyDrivers,
  JWKSKeyFormats,
  JWKSModes,
  type TJWTTokenServiceOptions,
} from '@venizia/ignis';
import { DurationUnits } from '@venizia/ignis-helpers';

this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWKS,
  options: {
    mode: JWKSModes.ISSUER,
    algorithm: JWKSAlgorithms.ES256,
    keys: {
      driver: JWKSKeyDrivers.FILE,
      format: JWKSKeyFormats.PEM,
      private: './keys/private.pem',
      public: './keys/public.pem',
    },
    kid: 'auth-key-1',
    getTokenExpiresFn: () => {
      return 86400;
    },
    claims: { issuer: 'https://auth-service.internal', audience: 'api-service' },
  },
});

// API service (verifier) - register JWKSVerifierAuthenticationStrategy under STRATEGY_JWT
this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWKS,
  options: {
    mode: JWKSModes.VERIFIER,
    jwksURL: 'https://auth-service.internal/certs',
    claims: { issuer: 'https://auth-service.internal', audience: 'api-service' },
    verify: { algorithms: [JWKSAlgorithms.ES256] },
    cacheTTL: { value: 12, unit: DurationUnits.HOUR },
    cooldown: { value: 30, unit: DurationUnits.SECOND },
  },
});
```

Generate ES256 or RS256 key pairs with OpenSSL (never commit private keys):

```bash
# ES256
openssl ecparam -genkey -name prime256v1 -noout -out private.pem
openssl ec -in private.pem -pubout -out public.pem

# RS256
openssl genrsa -out private.pem 2048
openssl rsa -in private.pem -pubout -out public.pem
```

For inline keys from environment variables, set `driver: JWKSKeyDrivers.TEXT` and pass `AppEnvs.getRequired('APP_ENV_JWKS_PRIVATE_KEY')` and `AppEnvs.getRequired('APP_ENV_JWKS_PUBLIC_KEY')`.

- **`verify.algorithms` is required on verifiers.** Boot fails without it.
- **`jwksURL` must use `https:`** unless loopback (`localhost`, `127.0.0.0/8`, `::1`) or listed as an exact origin in `jwks.trusted` (for example, `jwks: { trusted: ['http://auth-service:3000'] }`). Redirects are not followed. See [JWKS over http](./api#jwks-over-http).

## Service-to-service assertions

Bind `SERVICE_OPTIONS` for per-request Ed25519 assertions in `x-service-assertion` (`ServiceAssertion.HEADER`), keeping `Authorization` free for user tokens. `ServiceAuthenticationStrategy` (`Authentication.STRATEGY_SERVICE`) registers automatically.

```ts
// Inside Application.preConfigure() - omit `keys` on verify-only services
import {
  AuthenticateBindingKeys,
  type IServiceAuthOptions,
  JWKSKeyDrivers,
  JWKSKeyFormats,
} from '@venizia/ignis';

this.bind<IServiceAuthOptions>({ key: AuthenticateBindingKeys.SERVICE_OPTIONS }).toValue({
  name: 'commerce',
  keys: {
    driver: JWKSKeyDrivers.FILE,
    format: JWKSKeyFormats.PEM,
    private: './keys/svc-private.pem',
    public: './keys/svc-public.pem',
  },
  callers: { billing: 'https://billing.internal/svc-certs' },
  resolvePrincipal: ({ issuer }) => {
    return { userId: `svc:${issuer}` };
  },
});
```

Attach `ServiceAssertionSignerService.createRequestHook({ audience })` to a `NativeFetcher` so every attempt (including retries) receives a fresh `jti`:

```ts
// src/services/pricing-client.service.ts
import { BaseService, inject, service, ServiceAssertionSignerService } from '@venizia/ignis';
import { NativeFetcher } from '@venizia/ignis-helpers';

@service()
export class PricingClientService extends BaseService {
  private readonly fetcher: NativeFetcher;

  constructor(
    @inject({ target: ServiceAssertionSignerService })
    signer: ServiceAssertionSignerService,
  ) {
    super({ scope: PricingClientService.name });
    this.fetcher = new NativeFetcher({
      name: 'pricing-client',
      hooks: { onRequest: signer.createRequestHook({ audience: 'pricing' }) },
      defaults: { retry: { maxAttempts: 3 } },
    });
  }

  calculatePrice(opts: { sku: string }) {
    return this.fetcher.post({
      url: 'https://pricing.internal/v1/api/calc',
      body: { sku: opts.sku },
    });
  }
}
```

Security notes and defaults:

- **`callers` is the allowlist** (empty allows nobody).
- **Only HTTP method (`htm`) and percent-encoded path (`htu`) are signed.** Query strings, headers, and bodies are not covered; never treat an assertion alone as proof of a header or query tenant ID.
- **PEM keys only, `EdDSA` algorithm only.** `JWKSKeyFormats.JWK` throws `500`.
- **Replay defaults:** `signLifetime` `60s`, `acceptMaxAge` `60s`, `clockTolerance` `5s` (up to `70s` wall-clock replay if a caller's clock runs `5s` fast).
- **Isolated from user tokens:** `typ: svc+jwt` is rejected on `Authorization: Bearer` routes. Verified service principals carry `callerService: issuer`.

## Encrypting JWT payload fields

AES payload encryption is **off by default** (standard plaintext JWT). Setting `applicationSecret` on JWS or JWKS options encrypts every non-standard claim's key and value with `aes-256-cbc` (configurable via `aesAlgorithm`).

- Standard claims (`iss`, `sub`, `aud`, `jti`, `nbf`, `exp`, `iat`) stay unencrypted.
- `null` encrypts and round-trips as `null` without hitting codecs; `undefined` fields are skipped.
- Changing `applicationSecret` invalidates existing tokens. JWKS issuers and verifiers must share identical `applicationSecret` and `fieldCodecs`.
- Opt in to `fieldCodecs: [AuthenticationFieldCodecs.ROLES_CODEC]` to serialize `roles` as pipe-separated `id|identifier|priority` strings (role `id` and `identifier` cannot contain `|`, and `priority` must be an integer, or signing throws `500`).

## Read the claims your app adds

`IAuthUser` and `IJWTTokenPayload` have an open `[extra: string | symbol]: unknown` index. Augment `IAuthUser` once in any file covered by your `tsconfig.json` (nothing needs to import it):

```ts
// src/common/auth-claims.ts
declare module '@venizia/ignis' {
  interface IAuthUser {
    tenantId: string;
  }
}

export {};
```

Because `IJWTTokenPayload` extends `IAuthUser`, both `context.get(Authentication.CURRENT_USER)` and token generation payloads read `tenantId` typed with no cast. `roles` is optional on `IJWTTokenPayload`, so read `user.roles ?? []`.

## Entity Column Helpers

Spread `AuthModelColumn` helpers (`buildUser`, `buildRole`, `buildPermission`, `buildPolicyDefinition`) into `pgTable()` alongside `PostgresIdEnricher` and `PostgresTzEnricher`:

```ts
// src/models/auth.schema.ts
import { AuthModelColumn, PostgresIdEnricher, PostgresTzEnricher } from '@venizia/ignis';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  ...PostgresIdEnricher.generateColumnDefs(),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...AuthModelColumn.buildUser({ idType: 'number' }),
  username: text('username').unique().notNull(),
  passwordHash: text('password_hash').notNull(),
});

export const policyDefinitions = pgTable('policy_definitions', {
  ...PostgresIdEnricher.generateColumnDefs(),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...AuthModelColumn.buildPolicyDefinition(),
});
```

`idType` is required on `buildUser` and defaults to `'number'` (`integer`) on `buildPermission` and `buildPolicyDefinition`; pass `'string'` for `text` IDs.

**`AuthModelColumn.buildUser({ idType })`**

| Column | DB column | Type | Default |
|---|---|---|---|
| `realm` | `realm` | `text` | `''` |
| `status` | `status` | `text` (not null) | `UserStatuses.UNKNOWN` (`'000_UNKNOWN'`) |
| `type` | `type` | `text` (not null) | `UserTypes.SYSTEM` (`'SYSTEM'`) |
| `activatedAt` | `activated_at` | `timestamp (tz)` | `null` |
| `lastLoginAt` | `last_login_at` | `timestamp (tz)` | `null` |
| `parentId` | `parent_id` | `integer` or `text` | `null` |

The columns of `buildRole`, `buildPermission` and `buildPolicyDefinition`, and the legal domain pairs, are in [The three tables](../authorization/getting-started#the-three-tables).

## See also

- [Authentication Overview](./) - minimal setup and mechanism choice
- [Authentication Reference](./api) - binding keys, option tables, services, and registry methods
- [Authentication Errors](./errors) - startup and runtime errors, codes, and fixes
