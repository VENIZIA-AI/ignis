---
title: Authentication
description: JWT (JWS/JWKS) and Basic HTTP authentication component with multi-strategy support and a built-in auth controller
difficulty: intermediate
---

# Authentication

`AuthenticateComponent` wires up JWT and/or Basic HTTP authentication. It configures token services, route-level strategies, and an optional built-in `/auth` controller for sign-in, sign-up, and password change.

## In one example

The smallest real setup: symmetric JWT (JWS), one strategy, one protected route.

```typescript
import {
  AuthenticateBindingKeys,
  AuthenticateComponent,
  Authentication,
  AuthenticationStrategyRegistry,
  BaseApplication,
  JOSEStandards,
  JWSAuthenticationStrategy,
  TJWTTokenServiceOptions,
  TValueOrPromise,
} from '@venizia/ignis';
import { AppEnvs, ParseUtility } from '@venizia/ignis-helpers';

export class Application extends BaseApplication {
  preConfigure(): TValueOrPromise<void> {
    this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
      standard: JOSEStandards.JWS,
      options: {
        jwtSecret: AppEnvs.getRequired('APP_ENV_JWT_SECRET'),
        getTokenExpiresFn: () => AppEnvs.get('APP_ENV_JWT_EXPIRES_IN', {
          transform: raw => ParseUtility.toNumber({ input: raw }),
          defaultValue: 86400,
        }),
        claims: { issuer: 'my-api', audience: 'my-api' },
      },
    });

    this.component(AuthenticateComponent);

    // Strategies are NOT auto-registered - register them after the component
    AuthenticationStrategyRegistry.getInstance().register({
      container: this,
      strategies: [{ name: Authentication.STRATEGY_JWT, strategy: JWSAuthenticationStrategy }],
    });
  }
}
```

```typescript
const SECURE_ROUTE = {
  path: '/data',
  method: HTTP.Methods.GET,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  responses: OpenApiResponses.jsonResponse({ description: 'Protected', schema: z.object({ data: z.any() }) }),
} as const;
```

## How it works

- **One component, three auth mechanisms.** `AuthenticateComponent.binding()` reads `JWT_OPTIONS` (JWS or JWKS), `BASIC_OPTIONS` and `SERVICE_OPTIONS` from the DI container, and registers the token services their presence implies.
  - Bind at least one of the three - the component throws at startup if none is set. A service that only verifies assertions binds `SERVICE_OPTIONS` alone.
- **Strategies are manual, on purpose.** The component registers *token services* - JWS, JWKS, Basic - never *strategies*. Register strategies yourself after the component, via `AuthenticationStrategyRegistry.getInstance().register(...)`.
- **The registry is a DI-backed singleton.** `AuthenticationStrategyRegistry` binds each strategy into the container as a singleton, under the key `authentication.strategy.<name>`. A route's `authenticate.strategies` list references strategies by that same name.
- **`authenticate()` is the middleware entry point.** Route-level `authenticate: { strategies, mode }` config and the standalone `authenticate()` function both run through the same `AuthenticationProvider`, which sets `Authentication.CURRENT_USER` on success. See [Multi-strategy authentication](./usage#multi-strategy-authentication) for what `'any'` and `'all'` mode do.
- **The auth controller is optional and generated.** Set `REST_OPTIONS.useAuthController: true` to call `AuthControllerFactory.build()`, which builds a `BaseRestController` subclass at runtime - routes for `/sign-in`, `/sign-up`, `/change-password`, `/token/refresh`, `/who-am-i`, and `/me`. You back it with your own `IAuthService` implementation.

**JOSE standards**

| Standard | Class | Keying | Use case |
|----------|-------|--------|----------|
| JWS | `JWSTokenService` | Shared secret (HS256) | Single service signs and verifies |
| JWKS Issuer | `JWKSIssuerTokenService` | Private + public key (ES256/RS256/EdDSA) | Issues tokens, serves `/certs` |
| JWKS Verifier | `JWKSVerifierTokenService` | Remote JWKS URL | Verifies tokens from another issuer, only |

## Common tasks

**Configure JWS (symmetric JWT).** One shared secret signs and verifies.

```typescript
import { AppEnvs, ParseUtility } from '@venizia/ignis-helpers';

this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWS,
  options: {
    jwtSecret: AppEnvs.getRequired('APP_ENV_JWT_SECRET'),
    getTokenExpiresFn: () => AppEnvs.get('APP_ENV_JWT_EXPIRES_IN', {
      transform: raw => ParseUtility.toNumber({ input: raw }),
      defaultValue: 86400,
    }),
    claims: { issuer: 'my-api', audience: 'my-api' },
  },
});
```

**Every JWT configuration needs `claims`.** `claims.issuer` is stamped as `iss` on every token IGNIS signs and required on every token it verifies. A token signed with the same key for another purpose (a password-reset or invite token) has no matching `iss`, so it does not authenticate a request. `claims.audience` is optional: set it and it is stamped as `aud` and required too, which pins a token to one service; leave it out and no `aud` is stamped or checked, so a token with or without one verifies. A configuration without `issuer`, with an `audience` that is empty, or with a misspelt key in `claims` refuses to boot, and the message names the key. The accepted algorithm is pinned too: `HS256` (or `headerAlgorithm`) for JWS, `algorithm` for a JWKS issuer, and `verify.algorithms` for a JWKS verifier.

**Configure JWKS Issuer (asymmetric JWT, microservice-friendly).** Signs with a private key, serves the public key at `/certs`.

```typescript
import { AppEnvs, ParseUtility } from '@venizia/ignis-helpers';

this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWKS,
  options: {
    mode: JWKSModes.ISSUER,
    algorithm: 'ES256',
    keys: { driver: JWKSKeyDrivers.FILE, format: JWKSKeyFormats.PEM, private: './keys/private.pem', public: './keys/public.pem' },
    kid: 'my-key-id-1',
    getTokenExpiresFn: () => AppEnvs.get('APP_ENV_JWT_EXPIRES_IN', {
      transform: raw => ParseUtility.toNumber({ input: raw }),
      defaultValue: 86400,
    }),
    claims: { issuer: 'https://auth.example.com', audience: 'my-api' },
  },
});
```

**Add Basic auth.** Provide a `verifyCredentials` callback. It becomes the `'basic'` strategy's source of truth.

```typescript
import { CredentialUtility } from '@venizia/ignis-helpers';

this.bind<TBasicTokenServiceOptions>({ key: AuthenticateBindingKeys.BASIC_OPTIONS }).toValue({
  verifyCredentials: async ({ credentials, context }) => {
    const user = await userRepo.findByUsername(credentials.username);
    if (user && await CredentialUtility.verify({ password: credentials.password, hash: user.passwordHash })) {
      return { userId: user.id, roles: user.roles };
    }
    return null;
  },
});
```

**Enable the built-in `/auth` controller.** Requires `jwtOptions` and a bound `IAuthService`.

```typescript
this.service(AuthenticationService);

this.bind<TAuthenticationRestOptions>({ key: AuthenticateBindingKeys.REST_OPTIONS }).toValue({
  useAuthController: true,
  controllerOpts: {
    restPath: '/auth',
    serviceKey: BindingKeys.build<unknown>({ namespace: BindingNamespaces.SERVICE, key: AuthenticationService.name }),
  },
});
```

**Secure a route with multiple strategies.** `mode: 'any'` (default) falls back through strategies. `mode: 'all'` requires every one to pass.

```typescript
const FALLBACK_AUTH_CONFIG = {
  path: '/api/data',
  method: HTTP.Methods.GET,
  authenticate: { strategies: [Authentication.STRATEGY_JWT, Authentication.STRATEGY_BASIC], mode: AuthenticationModes.ANY },
  responses: OpenApiResponses.jsonResponse({ description: 'Data', schema: z.object({ data: z.any() }) }),
} as const;
```

**Add auth entity columns to a Drizzle table.** Spread helper functions into `pgTable()` for User/Role/Permission/PolicyDefinition columns.

```typescript
import { AuthModelColumns, PostgresIdEnricher, PostgresTzEnricher } from '@venizia/ignis';

export const users = pgTable('users', {
  ...PostgresIdEnricher.generateColumnDefs(),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...AuthModelColumns.buildUser({ idType: 'number' }),
  username: text('username').unique().notNull(),
});
```

## See also

- [Usage & Examples](./usage) - securing routes, auth flows, JWKS microservice patterns, entity column helpers
- [API Reference](./api) - architecture, service class hierarchy, strategy registry, controller factory
- [Error Reference](./errors) - every error message and how to fix it
- [Components Overview](/guides/core-concepts/components) - component system basics
- [REST Controllers](/guides/core-concepts/rest-controllers) - protecting routes with `authenticate`
- [Crypto Helper](/extensions/helpers/crypto/) - password hashing utilities for `verifyCredentials`

**Files:**

- [`packages/core-server/src/components/auth/authenticate/component.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/component.ts) - `AuthenticateComponent`
- [`packages/kernel/src/base/auth/authenticate/common/types/index.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/auth/authenticate/common/types/index.ts) - all option interfaces
- [`packages/kernel/src/base/auth/authenticate/common/keys.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/auth/authenticate/common/keys.ts) - `AuthenticateBindingKeys`
- [`packages/kernel/src/base/auth/authenticate/common/constants/index.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/auth/authenticate/common/constants/index.ts) - `Authentication`, `JOSEStandards`, `JWKSModes`, `JWKSKeyDrivers`, `JWKSKeyFormats`
- [`packages/core-server/src/components/auth/models/entities`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/models/entities) - `AuthModelColumns.buildUser`, `AuthModelColumns.buildRole`, `AuthModelColumns.buildPermission`, `AuthModelColumns.buildPolicyDefinition`
