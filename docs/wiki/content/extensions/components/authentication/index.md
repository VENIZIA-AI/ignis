---
title: Authentication
description: Verify caller identity with JWT (JWS or JWKS), HTTP Basic, or service-to-service assertions in IGNIS.
difficulty: intermediate
---

# Authentication

**How does your API verify who sent a request before running a handler?** `AuthenticateComponent` validates caller credentials with JWT (JWS or JWKS), HTTP Basic, or service-to-service assertions, then attaches the verified identity to the request context.

Think of it like a badge reader at a building turnstile. Each route states which badge types it accepts, and the reader hands a verified visitor pass (`Authentication.CURRENT_USER`) to your handler. Without it, every controller repeats header parsing, signature checks, and error sanitization.

## Minimal setup

Bind at least one of `JWT_OPTIONS`, `BASIC_OPTIONS`, or `SERVICE_OPTIONS` in `preConfigure()`, add `AuthenticateComponent`, and register the matching strategy:

```ts
// src/application.ts
import {
  AuthenticateBindingKeys,
  AuthenticateComponent,
  Authentication,
  AuthenticationStrategyRegistry,
  BaseApplication,
  JOSEStandards,
  JWSAuthenticationStrategy,
  type TJWTTokenServiceOptions,
  type TValueOrPromise,
} from '@venizia/ignis';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';

export class Application extends BaseApplication {
  preConfigure(): TValueOrPromise<void> {
    this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
      standard: JOSEStandards.JWS,
      options: {
        jwtSecret: AppEnvs.getRequired('APP_ENV_JWT_SECRET'),
        getTokenExpiresFn: () => {
          return AppEnvs.get('APP_ENV_JWT_EXPIRES_IN', {
            transform: (raw) => {
              return Parser.toNumber({ input: raw });
            },
            defaultValue: 86400,
          });
        },
        claims: { issuer: 'my-api', audience: 'my-api' },
      },
    });

    this.component(AuthenticateComponent);

    AuthenticationStrategyRegistry.getInstance().register({
      container: this,
      strategies: [{ name: Authentication.STRATEGY_JWT, strategy: JWSAuthenticationStrategy }],
    });
  }
}
```

Protect a route with `authenticate` and read the verified user from `Authentication.CURRENT_USER`:

```ts
// src/controllers/profile.controller.ts
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  BaseRESTController,
  controller,
  get,
  type IAuthRouteConfig,
  OpenAPIResponse,
  type TContextOf,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const RouteConfigs = {
  GET_PROFILE: {
    path: '/profile',
    method: HTTP.Methods.GET,
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    responses: OpenAPIResponse.json({
      description: 'Authenticated user profile',
      schema: z.object({ userId: z.union([z.string(), z.number()]) }),
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/api' })
export class ProfileController extends BaseRESTController {
  constructor() {
    super({ scope: ProfileController.name });
  }

  override binding() {}

  @get({ configs: RouteConfigs.GET_PROFILE })
  getProfile(context: TContextOf<typeof RouteConfigs.GET_PROFILE>) {
    const user = context.get(Authentication.CURRENT_USER);
    return context.json({ userId: user.userId }, HTTP.ResultCodes.RS_2.Ok);
  }
}
```

Defaults and startup rules:

- **Routes are public by default.** Omitting `authenticate` leaves a route open; passing `authenticate` with an empty `strategies` array fails boot.
- **JWT and Basic strategies are manual.** `AuthenticateComponent` registers token services, not JWT or Basic strategies. Only `ServiceAuthenticationStrategy` registers automatically when `SERVICE_OPTIONS` is bound.
- **`claims.issuer` is required; `claims.audience` is optional.** Omitting `audience` disables `aud` stamping and verification, so tokens for another service from the same issuer still verify. `jwtSecret` must be at least 32 UTF-8 bytes.
- **`jose` must be installed for JWT or service auth.** The component loads `jose` at boot and fails startup if missing.

## Choosing a mechanism

| Mechanism | Binding key | Token service | Strategy | Use case |
|---|---|---|---|---|
| JWS | `JWT_OPTIONS` | `JWSTokenService` | `JWSAuthenticationStrategy` | One service signs and verifies with a shared secret |
| JWKS Issuer | `JWT_OPTIONS` | `JWKSIssuerTokenService` | `JWKSIssuerAuthenticationStrategy` | Signs with a private key and serves `/certs` |
| JWKS Verifier | `JWT_OPTIONS` | `JWKSVerifierTokenService` | `JWKSVerifierAuthenticationStrategy` | Verifies tokens against a remote `/certs` URL |
| HTTP Basic | `BASIC_OPTIONS` | `BasicTokenService` | `BasicAuthenticationStrategy` | Checks `Authorization: Basic` via your callback |
| Service Assertions | `SERVICE_OPTIONS` | `ServiceAssertionSignerService` / `ServiceAssertionVerifierService` | `ServiceAuthenticationStrategy` | Per-request Ed25519 service-to-service calls |

For built-in `/auth` sign-in, sign-up, password-change, and profile endpoints, enable `REST_OPTIONS.useAuthController: true` with an `IAuthService`; see [API Endpoints](./usage#api-endpoints).

## See also

- [Authentication Usage](./usage) - route protection, `IAuthService`, JWKS, service assertions, and entity column helpers
- [Authentication Reference](./api) - binding keys, option tables, services, and registry methods
- [Authentication Errors](./errors) - startup and runtime errors, codes, and fixes
