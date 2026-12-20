---
title: Authentication Reference
description: Full option tables, binding keys, service class hierarchy, strategy registry, and controller factory for the Authentication component
difficulty: intermediate
---

# Authentication Reference

Every option, binding key, class, and method the Authentication component exposes. See the [Overview](./) for the guided introduction.

**Files:**

- [`packages/core-server/src/components/auth/authenticate/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate) - component, services, strategies, controllers
- [`packages/core-server/src/components/auth/models/entities/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/models/entities) - entity column helpers
- [`packages/kernel/src/auth/authenticate/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/auth/authenticate) - constants, binding keys, option types, the provider and the strategy registry
- [`packages/kernel/src/auth/models/requests/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/auth/models/requests) - request schemas
- [`packages/kernel/src/auth/registry.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/auth/registry.ts) - `AbstractAuthRegistry`

## Find what you need

| You want to | Go to |
|---|---|
| See how the pieces fit together | [Architecture](#architecture) |
| Look up a binding key or option field | [Binding keys](#binding-keys), [Option interfaces](#option-interfaces) |
| Check what `IAuthUser` / `IAuthService` require | [IAuthUser / IJWTTokenPayload](#iauthuser-ijwttokenpayload), [IAuthService](#iauthservice) |
| Understand the JWS/JWKS/Basic class hierarchy | [Service class hierarchy](#service-class-hierarchy) |
| Register or resolve a strategy programmatically | [Strategy registry](#strategy-registry) |
| See exactly what the built-in `/auth` controller builds | [Controller factory](#controller-factory) |
| Find a file on disk | [File structure](#file-structure) |

## Import paths

```typescript
import {
  // Component + registry
  AuthenticateComponent,
  AuthenticateBindingKeys,
  Authentication,
  AuthenticationFieldCodecs,
  AuthenticationModes,
  AuthenticationTokenTypes,
  AuthenticationStrategyRegistry,
  ServiceAssertion,

  // JOSE standards + constants
  JOSEStandards,
  JWKSModes,
  JWKSKeyDrivers,
  JWKSKeyFormats,

  // Strategies
  JWSAuthenticationStrategy,
  JWKSIssuerAuthenticationStrategy,
  JWKSVerifierAuthenticationStrategy,
  BasicAuthenticationStrategy,
  ServiceAuthenticationStrategy,

  // Services
  AbstractBearerTokenService,
  JWSTokenService,
  JWKSIssuerTokenService,
  JWKSVerifierTokenService,
  BasicTokenService,

  // Controllers
  AuthControllerFactory,
  JWKSController,
  authenticate,

  // Entity column helpers
  AuthModelColumn,
  UserStatuses,
  UserTypes,
  RoleStatuses,
} from '@venizia/ignis';

import type {
  TAuthenticationRESTOptions,
  TJWTTokenServiceOptions,
  IJWSTokenServiceOptions,
  IJWKSIssuerOptions,
  IJWKSVerifierOptions,
  TJWKSTokenServiceOptions,
  TBasicTokenServiceOptions,
  IServiceAuthOptions,
  IServiceAssertionClaims,
  TServiceCallerEntry,
  IAuthenticateOptions,
  IAuthUser,
  IJWTTokenPayload,
  IPayloadFieldCodec,
  IAuthService,
  IAuthenticationStrategy,
  TDefineAuthControllerOpts,
  TAuthStrategy,
  TAuthMode,
  TGetTokenExpiresFn,
  TJWKSAlgorithm,
  TJWKSKeyDriver,
  TJWKSKeyFormat,
  TJOSEStandard,
  TJWKSMode,
  TPermissionOptions,
  TPermissionCommonColumns,
  TPolicyDefinitionOptions,
  TPolicyDefinitionCommonColumns,
} from '@venizia/ignis';
```

## Architecture

```
Application.preConfigure()
  ├── bind JWT_OPTIONS (TJWTTokenServiceOptions, discriminated on `standard`)
  ├── bind BASIC_OPTIONS / SERVICE_OPTIONS / REST_OPTIONS
  ├── this.component(AuthenticateComponent)
  └── AuthenticationStrategyRegistry.register() -- manual, after the component

AuthenticateComponent.binding()
  ├── switch on jwtOptions.standard
  │     ├── JWS  -> defineJWSAuth()  -> registers JWSTokenService
  │     └── JWKS -> defineJWKSAuth() -> switch on mode
  │                   ├── issuer   -> JWKSIssuerTokenService + JWKSController (/certs)
  │                   └── verifier -> JWKSVerifierTokenService
  ├── defineBasicAuth() -> registers BasicTokenService (if basicOptions bound)
  ├── defineServiceAuth() -> ServiceAssertionVerifierService + the `service` strategy
  │                          (if serviceOptions bound; with `keys` also the signer + /certs)
  ├── defineControllers() -> registers AuthController (if useAuthController: true)
  └── defineOAuth2() -> stub, not implemented

Bearer token service hierarchy:
  AbstractBearerTokenService (extractCredentials, verify, generate, encryptPayload/decryptPayload)
    ├── JWSTokenService (symmetric HS256)
    └── AbstractJWKSTokenService (lazy ensureInitialized() + retry-on-failure)
          ├── JWKSIssuerTokenService (sign + verify + getJWKS/getJWKSAsync)
          └── JWKSVerifierTokenService (verify only, via createRemoteJWKSet())
```

**Tech stack**

| Technology | Purpose |
|------------|---------|
| `jose` | JWT signing, verification and JWKS (see the note below) |
| `@venizia/ignis-helpers` | `AES` payload encryption, `BaseHelper`/`BaseService`, `getError`, `HTTP` result codes |
| Hono middleware | Route-level integration via `defineMiddleware` from `hono/handler` |
| `node:fs/promises` | Async key file reads for JWKS |

`jose` provides `SignJWT`, `jwtVerify`, `createRemoteJWKSet`, `exportJWK`, `importPKCS8`, `importSPKI` and `importJWK`. It is loaded once per process, never at import. With JWT or service authentication configured, the component loads it at boot, so a missing `jose` fails the boot.

## Component methods

`AuthenticateComponent.binding()` runs five private configuration methods and one public stub:

| Method | Purpose |
|--------|---------|
| `defineJWSAuth(opts)` | Validates the options, binds them to `JWS_OPTIONS`, registers `JWSTokenService` |
| `defineJWKSAuth(opts)` | Switches on `mode`, validates, binds to `JWKS_ISSUER_OPTIONS` or `JWKS_VERIFIER_OPTIONS`, registers the JWKS services |
| `defineServiceAuth(opts)` | Registers the verifier and the `service` strategy; does nothing without options |
| `defineBasicAuth(opts)` | Validates `verifyCredentials` presence, registers `BasicTokenService`. Skips (debug log) if `basicOptions` not bound |
| `defineControllers(opts)` | Builds and registers the auth controller with `AuthControllerFactory.build()` |
| `defineOAuth2()` | Public stub, called during `binding()`, performs no action - not yet implemented |

Details per method:

- `defineJWSAuth` validates `jwtSecret`, `getTokenExpiresFn` and `claims`, and binds `IJWSTokenServiceOptions`.
- `defineJWKSAuth` in `issuer` mode validates keys, format, `kid`, `getTokenExpiresFn` and `claims`, then registers `JWKSIssuerTokenService` and `JWKSController`.
- `defineJWKSAuth` in `verifier` mode validates `jwksURL`, `claims` and `verify.algorithms`, then registers `JWKSVerifierTokenService`.
- `defineServiceAuth` validates `name` and `resolvePrincipal`. With `keys` present it also registers the signer and mounts the certs route.
- `defineBasicAuth` validates that `verifyCredentials` is present and registers `BasicTokenService`; it skips (debug log) if `basicOptions` is not bound.
- `defineControllers` requires `jwtOptions` when `useAuthController: true`.

> [!NOTE]
> The component reads the discriminated union from `JWT_OPTIONS`. It then binds the inner options object to a key of its own: `JWS_OPTIONS` for `IJWSTokenServiceOptions`, `JWKS_ISSUER_OPTIONS` for `IJWKSIssuerOptions`, `JWKS_VERIFIER_OPTIONS` for `IJWKSVerifierOptions`. The token service resolves its key with a plain `@inject`. Each key names one type.

## Binding keys

| Constant | Key string | Type | Required | Default |
|----------|-----------|------|----------|---------|
| `AuthenticateBindingKeys.REST_OPTIONS` | `@app/authenticate/rest-options` | `TAuthenticationRESTOptions` | No | <code v-pre>{ useAuthController: false }</code> |
| `AuthenticateBindingKeys.JWT_OPTIONS` | `@app/authenticate/jwt-options` | `TJWTTokenServiceOptions` | Conditional | -- |
| `AuthenticateBindingKeys.JWS_OPTIONS` | `@app/authenticate/jws-options` | `IJWSTokenServiceOptions` | Internal | Bound by the component from `JWT_OPTIONS` |
| `AuthenticateBindingKeys.JWKS_ISSUER_OPTIONS` | `@app/authenticate/jwks-issuer-options` | `IJWKSIssuerOptions` | Internal | Bound by the component from `JWT_OPTIONS` |
| `AuthenticateBindingKeys.JWKS_VERIFIER_OPTIONS` | `@app/authenticate/jwks-verifier-options` | `IJWKSVerifierOptions` | Internal | Bound by the component from `JWT_OPTIONS` |
| `AuthenticateBindingKeys.BASIC_OPTIONS` | `@app/authenticate/basic-options` | `TBasicTokenServiceOptions` | Conditional | -- |
| `AuthenticateBindingKeys.SERVICE_OPTIONS` | `@app/authenticate/service-options` | `IServiceAuthOptions` | Conditional | -- |
| `AuthenticateBindingKeys.SERVICE_CERTS_PATH` | `@app/authenticate/service-certs-path` | `string` | Internal | Bound by the component from `serviceOptions.rest.path` |

> [!IMPORTANT]
> At least one of `JWT_OPTIONS`, `BASIC_OPTIONS` or `SERVICE_OPTIONS` must be bound, or `AuthenticateComponent.binding()` throws. A service that only VERIFIES assertions needs neither jwt nor basic.

## Option interfaces

### TJWTTokenServiceOptions

Discriminated union on `standard`:

```typescript
type TJWTTokenServiceOptions =
  | { standard: typeof JOSEStandards.JWS; options: IJWSTokenServiceOptions }
  | { standard: typeof JOSEStandards.JWKS; options: TJWKSTokenServiceOptions };

type TJWKSTokenServiceOptions = IJWKSIssuerOptions | IJWKSVerifierOptions; // discriminated on `mode`
```

### IJWSTokenServiceOptions

| Option | Type | Default | Required | Description |
|--------|------|---------|----------|-------------|
| `jwtSecret` | `string` | -- | Yes | Secret for signing and verifying the JWT signature. At least 32 bytes (UTF-8): a shorter one refuses the boot |
| `getTokenExpiresFn` | `TGetTokenExpiresFn` | -- | Yes | Returns token expiration in seconds |
| `applicationSecret` | `string` | -- | No | Enables AES payload field encryption when set |
| `aesAlgorithm` | `AESAlgorithmType` | `'aes-256-cbc'` | No | AES algorithm for payload encryption |
| `headerAlgorithm` | `string` | `'HS256'` | No | JWT signing algorithm |
| `fieldCodecs` | `IPayloadFieldCodec[]` | `[]` | No | Custom serialize/deserialize per field name |
| `verify` | `IJWTVerifyOptions` | -- | No | Further checks on verify (see below) |
| `claims` | `{ issuer: string; audience?: string \| string[] }` | -- | Yes | `iss` and `aud` stamped on issue, required on verify |

`verify` holds `subject`, `algorithms`, `clockTolerance`, `maxTokenAge`, `typ` and `requiredClaims`. `issuer` and `audience` live in `claims`. When `algorithms` is unset, it pins the algorithm the service signs with.

`claims.issuer` is required: it is stamped as `iss` on every issued token and required on every verified one. `claims.audience` is optional: set, it is stamped as `aud` and required; absent, no `aud` is stamped and none is checked. A configured value wins over one supplied in the payload. No other key is accepted.

> [!WARNING]
> `jwtSecret` is mandatory - the component throws if it's missing, equals the placeholder `'unknown_secret'`, or is shorter than 32 bytes. `applicationSecret` is optional. When you omit it, the JWT payload stays standard plaintext. Standard fields (`iss`, `sub`, `aud`, `jti`, `nbf`, `exp`, `iat`) are never encrypted either way.

### IJWKSIssuerOptions

| Option | Type | Default | Required | Description |
|--------|------|---------|----------|-------------|
| `mode` | `typeof JWKSModes.ISSUER` | -- | Yes | Must be `'issuer'` |
| `algorithm` | `TJWKSAlgorithm` | -- | Yes | `'ES256'`, `'RS256'`, or `'EdDSA'` |
| `keys.driver` | `TJWKSKeyDriver` | -- | Yes | `'text'` (inline) or `'file'` (path) |
| `keys.format` | `TJWKSKeyFormat` | -- | Yes | `'pem'` or `'jwk'` |
| `keys.private` | `string` | -- | Yes | Private key content or file path |
| `keys.public` | `string` | -- | Yes | Public key content or file path |
| `kid` | `string` | -- | Yes | Key ID exposed in the JWKS endpoint and JWT header |
| `getTokenExpiresFn` | `TGetTokenExpiresFn` | -- | Yes | Returns token expiration in seconds |
| `rest.path` | `string` | `'/certs'` | No | Path of the generated `JWKSController` |
| `aesAlgorithm` | `AESAlgorithmType` | `'aes-256-cbc'` | No | AES algorithm for payload encryption |
| `applicationSecret` | `string` | -- | No | Enables AES payload field encryption when set |
| `fieldCodecs` | `IPayloadFieldCodec[]` | `[]` | No | Custom serialize/deserialize per field name |
| `verify` | `IJWTVerifyOptions` | -- | No | Further checks on verify (see below) |
| `claims` | `{ issuer: string; audience?: string \| string[] }` | -- | Yes | `iss` and `aud` stamped on issue, required on verify |

`verify` holds `subject`, `algorithms`, `clockTolerance`, `maxTokenAge`, `typ` and `requiredClaims`. `issuer` and `audience` live in `claims`. When `algorithms` is unset, it pins the algorithm the service signs with.

`claims.issuer` is required: it is stamped as `iss` on every issued token and required on every verified one. `claims.audience` is optional: set, it is stamped as `aud` and required; absent, no `aud` is stamped and none is checked. A configured value wins over one supplied in the payload. No other key is accepted.

### IJWKSVerifierOptions

| Option | Type | Default | Required | Description |
|--------|------|---------|----------|-------------|
| `mode` | `typeof JWKSModes.VERIFIER` | -- | Yes | Must be `'verifier'` |
| `jwksURL` | `string` | -- | Yes | URL of the issuer's JWKS endpoint |
| `cacheTTL` | `IDuration` | `{ value: 12, unit: DurationUnits.HOUR }` | No | `createRemoteJWKSet` `cacheMaxAge` |
| `cooldown` | `IDuration` | `{ value: 30, unit: DurationUnits.SECOND }` | No | `createRemoteJWKSet` `cooldownDuration` |
| `aesAlgorithm` | `AESAlgorithmType` | `'aes-256-cbc'` | No | AES algorithm for payload decryption |
| `applicationSecret` | `string` | -- | No | Must match the issuer's secret to decrypt payloads |
| `fieldCodecs` | `IPayloadFieldCodec[]` | `[]` | No | Must match the issuer's codecs to decrypt custom fields |
| `claims` | `{ issuer: string; audience?: string \| string[] }` | -- | Yes | `iss` required on verify; `aud` checked when set |
| `verify` | `IJWKSVerifierVerifyOptions` | -- | Yes | `algorithms` is required (see below) |
| `jwks.trusted` | `TTrustedOrigin[]` | `[]` | No | `http:` origins allowed to serve the key set |

`verify.algorithms` lists the accepted JWS algorithms, for example `['RS256']`: a verifier cannot know what the issuer signs with. `verify` also takes `subject`, `clockTolerance`, `maxTokenAge`, `typ` and `requiredClaims`.

Each `jwks.trusted` entry is an exact origin (`http://identity-service`, `http://10.0.0.5:8080`). Without it the `jwksURL` is `https:` or a loopback host. See [JWKS over http](#jwks-over-http).

> [!IMPORTANT]
> `JWKSVerifierTokenService` cannot sign tokens - `getSigner()`, `getSigningKey()`, and `getDefaultTokenExpiresFn()` all throw. Only `verify()` and `extractCredentials()` are functional.

### JWKS over http

A JWKS URL is `https:`. It may be `http:` only when its host is loopback (`localhost`, `127.0.0.0/8`, `::1`) or its origin is listed in `jwks.trusted`. Any other scheme is refused. A key set read over plain `http:` can be replaced on the way, and whoever replaces it signs tokens that verify.

| Where | Option |
|-------|--------|
| JWKS verifier | `options.jwks.trusted`, beside `jwksURL` |
| Service-assertion callers | `IServiceAuthOptions.jwks.trusted`, which covers every `callers[...].jwksURL` |

- **Exact origins.** An entry is an origin, written as the URL parser writes it: `http://identity-service`, `http://10.0.0.5:8080`, `http://[fd00::1]:8443`. The same rule validates `policy.hosts.trusted` of the [url guard](../../helpers/network/api.md#iurlsafetypolicy).
- **Ports.** An origin names its port, so each port is its own entry. An entry without a port is port 80, and `:80` is never written (the parser drops it).
- **Valid only as the parser writes it.** An entry is refused at boot, naming the entry, when `new URL(entry).origin` is not the entry: a bare host (`identity-service`), the old `host:port` form, a path, a trailing slash, a query, credentials, upper case, a default port, a wildcard, a range, a number the parser rewrites (`http://2130706433`, `http://010.0.0.5`) or an IPv4-mapped address (`http://[::ffff:10.0.0.5]`). Entries are not trimmed.
- **Not hosts.** `http://0.0.0.0` and `http://[::]` mean "any local address" and are refused, and so is port 0.
- **The mapped form is the same machine.** `[::ffff:a00:5]` is `10.0.0.5` written as an IPv6 address. Listing one does not list the other, so list the form your JWKS URL uses.
- **Port 0.** A `jwksURL` on port 0 refuses the boot, whatever the entries: nothing listens there.
- **No wildcards, ranges or CIDR.** There is no rule for private networks: what a name resolves to can change, so you opt in origin by origin. Loopback is always allowed.
- **Redirects are not followed.** The key set fetch reads only a `200`, so an `https:` URL cannot lead to an `http:` host; a URL that redirects fails verification.
- **Checked at boot.** The component checks the verifier URL and every caller URL when the application starts; the services check again before they fetch.

### TBasicTokenServiceOptions

| Option | Type | Description |
|--------|------|-------------|
| `verifyCredentials` | <code v-pre>(opts: { credentials; context }) =&gt; Promise&lt;IAuthUser \| null&gt;</code> | Validates Basic credentials; returns the user or `null` |

`credentials` is `{ username: string; password: string }` and `context` is a `TContext`.

### TAuthenticationRESTOptions

Discriminated union on `useAuthController` - when `true`, `controllerOpts` becomes required:

```typescript
type TAuthenticationRESTOptions = {} & (
  | { useAuthController?: false | undefined }
  | { useAuthController: true; controllerOpts: TDefineAuthControllerOpts }
);
```

### TDefineAuthControllerOpts

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `restPath` | `string` | `'/auth'` | Base path for the generated controller |
| `serviceKey` | `string` | -- | DI key for the `IAuthService` implementation (required) |
| `requireAuthenticatedSignUp` | `boolean` | `false` | Whether `POST /sign-up` requires a valid JWT |
| `payload.signIn` | `{ request: { schema }, response: { schema } }` | Built-in schemas | Custom Zod schemas for `/sign-in` |
| `payload.signUp` | `{ request: { schema }, response: { schema } }` | Built-in schemas | Custom Zod schemas for `/sign-up` |
| `payload.changePassword` | `{ request: { schema? }, response: { schema } }` | Built-in schemas | Custom Zod schemas for `/change-password` |
| `payload.refreshToken` | `{ response: { schema } }` | `AnyObjectSchema` | Custom response schema for `/token/refresh` |
| `payload.getUserInformation` | `{ response: { schema } }` | `AnyObjectSchema` | Custom response schema for `/me` and the `who-am-i` `userInformation` field |

### Route authenticate config

```typescript
type TRouteAuthenticateConfig =
  | { skip: true }
  | { skip?: false; strategies?: TAuthStrategy[]; mode?: TAuthMode };
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `authenticate.strategies` | `TAuthStrategy[]` | -- | Strategy names to try: `['jwt']` or `['jwt', 'basic']` |
| `authenticate.mode` | `'any' \| 'all'` | `'any'` | `'any'`: first success wins. `'all'`: every strategy must pass |
| `authenticate.skip` | `true` | -- | Skips authentication for this route entirely |

Any strategy name you register works; `'jwt'` and `'basic'` are the ones the framework ships. A verified credential whose answer has no `userId` does not authenticate the request: in `any` mode that strategy counts as failed, in `all` mode the first strategy's answer must carry it.

### IAuthUser / IJWTTokenPayload

```typescript
interface IAuthUser {
  userId: IdType;
  [extra: string | symbol]: unknown;
}

type TJWTTokenRole = { id: IdType; identifier: string; priority: number };

interface IJWTTokenPayload extends JWTPayload, IAuthUser {
  userId: IdType;
  roles?: TJWTTokenRole[];
  clientId?: string;
  provider?: string;
  email?: string;
  name?: string;
  [extra: string | symbol]: unknown;
}
```

`roles` may be absent. A token signed without it verifies without it, and authorization reads its roles as none. Check it before you read it: `payload.roles ?? []`.

> [!TIP]
> `IAuthUser` is intentionally minimal. Your `IAuthService` can return extra fields (roles, email, provider) - they pass through JWT generation and are available on `Authentication.CURRENT_USER` after authentication.

### IAuthService

<!-- docs-code: off -->
```typescript
interface IAuthService<
  E extends Env = Env,
  SIRQ extends TSignInRequest = TSignInRequest, SIRS = Record<string, unknown>,
  SURQ extends TSignUpRequest = TSignUpRequest, SURS = Record<string, unknown>,
  CPRQ extends TChangePasswordRequest = TChangePasswordRequest, CPRS = Record<string, unknown>,
  UIRQ = Record<string, unknown>, UIRS = Record<string, unknown>,
  RTRS = Record<string, unknown>,
> {
  signIn(context: TContext<E>, opts: SIRQ): Promise<SIRS>;
  signUp(context: TContext<E>, opts: SURQ): Promise<SURS>;
  changePassword(context: TContext<E>, opts: CPRQ): Promise<CPRS>;
  getUserInformation?(context: TContext<E>, opts: UIRQ): Promise<UIRS>;
  refreshToken?(context: TContext<E>): Promise<RTRS>;
}
```
<!-- docs-code: on -->

> [!NOTE]
> `getUserInformation` and `refreshToken` are optional. The generated auth controller returns `501` for `/me`, `/token/refresh`, or `?withUserInformation=true` on `/who-am-i` if the bound service doesn't implement the corresponding method.

### Field codecs

```typescript
interface IPayloadFieldCodec<T = unknown> {
  key: string;
  serialize(opts: { value: T }): string;
  deserialize(opts: { raw: string }): T;
}
```

`AuthenticationFieldCodecs.ROLES_CODEC` is a ready-made codec for the `roles` field (pipe-separated `id|identifier|priority` strings). It is **not applied automatically** - pass it explicitly via `fieldCodecs: [AuthenticationFieldCodecs.ROLES_CODEC]` in the JWS/JWKS options. Without it, `roles` (and every other non-standard field) is serialized with plain `JSON.stringify` before AES encryption. A role's id and identifier cannot hold the separator `|`, and its priority is a whole number: signing another role fails with status 500.

```typescript
class AuthenticationFieldCodecs {
  static readonly ROLES_CODEC: IPayloadFieldCodec<TJWTTokenRole[]>;
  static build<T>(opts: { key: string; serialize; deserialize }): IPayloadFieldCodec<T>;
}
```

## Context variables

Set on the Hono `Context` during authentication, readable via `context.get()`:

| Constant | Key string | Type | Description |
|----------|-----------|------|-------------|
| `Authentication.CURRENT_USER` | `auth.current.user` | `IAuthUser` | Authenticated user payload |
| `Authentication.AUDIT_USER_ID` | `audit.user.id` | `IdType` | Authenticated user's ID |
| `Authentication.SKIP_AUTHENTICATION` | `authentication.skip` | `boolean` | Set `true` in a preceding middleware to bypass auth |

## Constants

**Authentication**

| Constant | Value | Description |
|----------|-------|-------------|
| `Authentication.STRATEGY_JWT` | `'jwt'` | JWT strategy name |
| `Authentication.STRATEGY_BASIC` | `'basic'` | Basic strategy name |
| `Authentication.STRATEGY_SERVICE` | `'service'` | Service-assertion strategy name |
| `Authentication.TYPE_BEARER` | `'Bearer'` | Bearer token type prefix |
| `Authentication.TYPE_BASIC` | `'Basic'` | Basic token type prefix |
| `Authentication.AUTHENTICATION_STRATEGY` | `'authentication.strategy'` | Binding key prefix for registered strategies |

**AuthenticationTokenTypes**

| Constant | Value |
|----------|-------|
| `TYPE_AUTHORIZATION_CODE` | `'000_AUTHORIZATION_CODE'` |
| `TYPE_ACCESS_TOKEN` | `'100_ACCESS_TOKEN'` |
| `TYPE_REFRESH_TOKEN` | `'200_REFRESH_TOKEN'` |

**JOSE / JWKS constants** - each class extends `ConstClass`, so `values()` lists its values and `isValid(input)` checks one

| Class | Members |
|-------|---------|
| `JOSEStandards` | `JWS` (`'JWS'`), `JWKS` (`'JWKS'`) |
| `JWKSModes` | `ISSUER` (`'issuer'`), `VERIFIER` (`'verifier'`) |
| `JWKSKeyDrivers` | `TEXT` (`'text'`), `FILE` (`'file'`) |
| `JWKSKeyFormats` | `PEM` (`'pem'`), `JWK` (`'jwk'`) |
| `AuthenticateStrategy` | `BASIC` (`'basic'`), `JWT` (`'jwt'`), `SERVICE` (`'service'`) - same values as `Authentication.STRATEGY_*` |
| `AuthenticationModes` | `ANY` (`'any'`), `ALL` (`'all'`) |

## Strategy registry

`AuthenticationStrategyRegistry` is a singleton extending `AbstractAuthRegistry<IAuthenticationStrategy>`.

| Method | Signature | Description |
|--------|-----------|--------------|
| `getInstance()` | `static (): AuthenticationStrategyRegistry` | Returns (creating if needed) the singleton |
| `register` | <code v-pre>(opts: { container; strategies }) =&gt; this</code> | Binds each strategy as a singleton; returns `this` |
| `resolveStrategy` | `(opts: { name: string }) => IAuthenticationStrategy` | Resolves a registered strategy instance by name |

`register` binds each strategy into the container under `authentication.strategy.<name>`. `strategies` is `{ name: string; strategy: TClass<IAuthenticationStrategy> }[]`.

```typescript
AuthenticationStrategyRegistry.getInstance().register({
  container: this,
  strategies: [
    { name: Authentication.STRATEGY_JWT, strategy: JWKSIssuerAuthenticationStrategy },
    { name: Authentication.STRATEGY_BASIC, strategy: BasicAuthenticationStrategy },
  ],
});
```

**Standalone `authenticate()` function** - the primary export for creating middleware outside the route-config `authenticate` field:

```typescript
const authenticationProvider = new AuthenticationProvider();
const authenticateFn = authenticationProvider.value();

export const authenticate = (opts: { strategies: string[]; mode?: TAuthMode }) => authenticateFn(opts);
```

**`AuthenticationProvider` middleware behavior:**

1. If `Authentication.SKIP_AUTHENTICATION` is set on context, skips entirely (debug log)
2. If `Authentication.CURRENT_USER` is already set, skips (already authenticated)
3. Runs strategies per `mode` (`'any'` or `'all'`)
4. On success, sets `Authentication.CURRENT_USER` and `Authentication.AUDIT_USER_ID`
5. On failure, throws `401`

> [!NOTE]
> `'any'` mode logs each failing strategy at debug and discards the error, and a strategy whose answer has no `userId` counts as failed, so the next one gets its turn. It only throws once every strategy is exhausted. `'all'` mode uses the **first** strategy's user payload as the identity source. If that payload has no `userId`, it throws `401` even though every strategy technically passed.

## Service class hierarchy

```
AbstractBearerTokenService<E>          (extends BaseService)
  #aes, #applicationSecret, #fieldCodecs
  +extractCredentials(context)         Extract Bearer token from Authorization header
  +verify(opts)                        Template method -> doVerify()
  +generate(opts)                      Template method -> getSigner() + getSigningKey()
  +encryptPayload(payload) / decryptPayload(opts)
  #doVerify(token)*  +getSigner(opts)*  #getSigningKey()*  #getDefaultTokenExpiresFn()*

  JWSTokenService                       Symmetric HS256, shared secret
    used by JWSAuthenticationStrategy

  AbstractJWKSTokenService              Lazy ensureInitialized() + retry-on-failure
    #initialized, #initPromise
    +ensureInitialized()   #initialize()*

    JWKSIssuerTokenService               Sign with private key, verify with public key
      +getJWKS() (sync, throws if uninitialized)  +getJWKSAsync()
      used by JWKSIssuerAuthenticationStrategy

    JWKSVerifierTokenService             Verify only, via remote JWKS
      used by JWKSVerifierAuthenticationStrategy
```

### AbstractBearerTokenService

**File:** [`packages/core-server/src/components/auth/authenticate/services/bearer/abstract.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/services/bearer/abstract.service.ts)

| Method | Signature | Description |
|--------|-----------|-------------|
| `configurePayloadEncryption` | <code v-pre>(opts: { aesAlgorithm?; applicationSecret?; fieldCodecs?: IPayloadFieldCodec[] }) =&gt; void</code> | Sets up AES + field codecs. AES only activates if `applicationSecret` is provided |
| `extractCredentials` | `(context) => { type: string; token: string }` | Parses `Authorization: Bearer <token>` |
| `verify` | `(opts: { type, token }) => Promise<IJWTTokenPayload>` | Calls `doVerify()`, wraps errors as sanitized `401` |
| `generate` | `(opts: { payload, getTokenExpiresFn? }) => Promise<string>` | Calls `getSigner()` then signs with `getSigningKey()` |
| `serializeField` / `deserializeField` | `(opts) => string` / `any` | Per-field codec lookup, `JSON.stringify`/`JSON.parse` fallback |
| `encryptPayload` | `(payload) => Promise<Record<string, unknown>>` | AES-encrypts non-standard fields (keys and values). No-op without AES. Async |
| `decryptPayload` | `(opts: { result }) => Promise<IJWTTokenPayload>` | Reverses `encryptPayload`; `401` for a claim that is not a string or a payload with no `userId`. No-op without AES |

`encryptPayload` keeps `null` values and skips `undefined` ones. Both it and `decryptPayload` are no-ops when AES is not configured.

Static: `JWT_COMMON_FIELDS: Set<'iss'|'sub'|'aud'|'jti'|'nbf'|'exp'|'iat'>` - never encrypted or touched by field codecs.

### JWSTokenService

**File:** [`packages/core-server/src/components/auth/authenticate/services/bearer/jws.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/services/bearer/jws.service.ts)

The constructor validates `jwtSecret`, `getTokenExpiresFn` and `claims`, throwing `500` if any is missing. It encodes the secret to `Uint8Array` and calls `configurePayloadEncryption()`. `doVerify` calls `jose.jwtVerify()` with the shared secret. `getSigner` signs with header `HS256`, or `headerAlgorithm` if you set one.

### AbstractJWKSTokenService

**File:** [`packages/core-server/src/components/auth/authenticate/services/bearer/jwks/abstract.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/services/bearer/jwks/abstract.service.ts)

`ensureInitialized()` lazily runs `initialize()` on the first call. Concurrent callers share the pending promise. If `initialize()` rejects, the promise resets - the next call retries instead of caching the failure.

### JWKSIssuerTokenService

**File:** [`packages/core-server/src/components/auth/authenticate/services/bearer/jwks/issuer.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/services/bearer/jwks/issuer.service.ts)

`initialize()` runs in order:

1. Reads the key content - `readFile` for `keys.driver: 'file'`, inline text for `'text'`.
2. Imports it - `importPKCS8`/`importSPKI` for PEM, `importJWK` for JWK.
3. Exports the public JWK with `kid`, `alg`, and `use: 'sig'` set.
4. Caches the result as `{ keys: [publicJWK] }`.

| Method | Signature | Description |
|--------|-----------|-------------|
| `getJWKS` | `() => { keys: JWK[] }` | Synchronous, returns the cached JWKS. Throws if called before `initialize()` completes |
| `getJWKSAsync` | `() => Promise<{ keys: JWK[] }>` | Calls `ensureInitialized()` first |

### JWKSVerifierTokenService

**File:** [`packages/core-server/src/components/auth/authenticate/services/bearer/jwks/verifier.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/services/bearer/jwks/verifier.service.ts)

`initialize()` calls `createRemoteJWKSet(jwksURL, { cacheMaxAge: cacheTTL ?? 12 hours, cooldownDuration: cooldown ?? 30 seconds })`, both durations converted to milliseconds. `getSigner`/`getSigningKey`/`getDefaultTokenExpiresFn` all throw - this service is verify-only.

### BasicTokenService

**File:** [`packages/core-server/src/components/auth/authenticate/services/basic/service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/services/basic/service.ts)

| Method | Signature | Description |
|--------|-----------|-------------|
| `extractCredentials` | `(context) => { username: string; password: string }` | Decodes `Authorization: Basic <base64>` |
| `verify` | `(opts: { credentials, context }) => Promise<IAuthUser>` | Calls the user-provided `verifyCredentials` |

Constructor throws `500` if `verifyCredentials` is missing from the injected options.

## Strategy classes

All five strategies extend `BaseHelper` and implement `IAuthenticationStrategy<E>`. Each one carries:

- A `name` field.
- A `standard` field (Bearer strategies only).
- One injected token service.
- An `authenticate(context)` method that pulls the credential off the request, then verifies it.

| Strategy | `name` | Injects | File |
|----------|--------|---------|------|
| `JWSAuthenticationStrategy` | `Authentication.STRATEGY_JWT` | `JWSTokenService` | `strategies/jws.strategy.ts` |
| `JWKSIssuerAuthenticationStrategy` | `Authentication.STRATEGY_JWT` | `JWKSIssuerTokenService` | `strategies/jwks/issuer.ts` |
| `JWKSVerifierAuthenticationStrategy` | `Authentication.STRATEGY_JWT` | `JWKSVerifierTokenService` | `strategies/jwks/verifier.ts` |
| `BasicAuthenticationStrategy` | `Authentication.STRATEGY_BASIC` | `BasicTokenService` | `strategies/basic.strategy.ts` |
| `ServiceAuthenticationStrategy` | `Authentication.STRATEGY_SERVICE` | `ServiceAssertionVerifierService` | `strategies/service.strategy.ts` |

Sources: [`strategies/jws.strategy.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/strategies/jws.strategy.ts), [`strategies/jwks/issuer.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/strategies/jwks/issuer.ts), [`strategies/jwks/verifier.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/strategies/jwks/verifier.ts), [`strategies/basic.strategy.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/strategies/basic.strategy.ts), [`strategies/service.strategy.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/strategies/service.strategy.ts).

> [!NOTE]
> Choose the strategy class that matches your JOSE standard. `JWKSIssuerAuthenticationStrategy` and `JWKSVerifierAuthenticationStrategy` both register under the same `'jwt'` name - use only one of the two per service.

`ServiceAuthenticationStrategy` is the odd one out. It reads the `ServiceAssertion.HEADER` assertion rather than an `Authorization` header, verifies it against the calling service's own JWKS, then hands the issuer to your `resolvePrincipal` callback. It proves which SERVICE called, never which user, and it stamps the caller name onto the returned user as `callerService`. `defineServiceAuth()` registers it for you - you do not add it to `AuthenticationStrategyRegistry` by hand.

## JWKSController

Serves the JWKS endpoint (default path `/certs`, configurable via `rest.path`). Intentionally unauthenticated - it serves the public keys external verifiers need.

**File:** [`packages/core-server/src/components/auth/authenticate/controllers/jwks/controller.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/controllers/jwks/controller.ts)

```typescript
class JWKSController extends BaseRESTController {
  constructor(@inject(...) private jwksService: JWKSIssuerTokenService) {
    super({ scope: JWKSController.name, path: '/certs', isStrict: true });
  }

  override binding() {
    this.defineRoute({
      configs: RouteConfigs.GET_JWKS_CERTS, // GET '/'
      handler: async context => {
        const jwks = await this.jwksService.getJWKSAsync();
        context.header(
          HTTP.Headers.CACHE_CONTROL,
          'public, max-age=3600, stale-while-revalidate=86400',
        );
        return context.json(jwks, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

The component applies `@controller({ path })` to `JWKSController` dynamically at binding time (via `Reflect.decorate`), since the path depends on a runtime option.

## Controller factory

`AuthControllerFactory.build(opts: TDefineAuthControllerOpts): typeof AuthController` builds a `BaseRESTController` subclass at runtime.

**File:** [`packages/core-server/src/components/auth/authenticate/controllers/factory.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/auth/authenticate/controllers/factory.ts)

**How it works:**

1. **Class creation.** `class AuthController extends BaseRESTController {}` inside the factory closure, decorated with `@controller({ path: restPath })`, `isStrict: true`.
2. **Service injection.** `inject({ key: serviceKey })(AuthController, undefined, 0)` is applied *after* class definition - the programmatic equivalent of decorating constructor parameter 0. The constructor throws `400` if the resolved service is falsy.
3. **Routes.** Defined in `binding()` via `this.defineRoute()` - see the endpoint table in [Usage & Examples](./usage#api-endpoints).
4. **Schemas.** Each endpoint uses `payload.<name>.{request,response}.schema` if you provide it. Otherwise it falls back to a built-in default, or `AnyObjectSchema` where there's no built-in schema for that response.

Also exports `JWTTokenPayloadSchema`, the Zod schema backing `/who-am-i`'s response. It's extended at runtime with an optional `userInformation` field, typed from `payload.getUserInformation.response.schema` (or `AnyObjectSchema` if you don't provide one).

## Entity column helper types

Exported for extending the auth entity column helpers - see [Usage & Examples](./usage#entity-column-helpers) for the columns themselves.

```typescript
type TPermissionOptions = { idType?: 'string' | 'number' };
type TPermissionCommonColumns = {
  code: NotNull<PgTextBuilderInitial<...>>;
  name: NotNull<PgTextBuilderInitial<...>>;
  subject: NotNull<PgTextBuilderInitial<...>>;
  method: NotNull<PgTextBuilderInitial<...>>;
  action: NotNull<PgTextBuilderInitial<...>>;
  scope: NotNull<PgTextBuilderInitial<...>>;
  description: PgTextBuilderInitial<...>;
};

type TPolicyDefinitionOptions<ExtraVariant extends string = never> = {
  idType?: 'string' | 'number';
  extraVariants?: ReadonlyArray<ExtraVariant>;
};

type TPolicyDefinitionCommonColumns<
  ExtraVariant extends string = never,
  Metadata extends object = TSubsetGrantMetadata,
> = {
  metadata: ReturnType<typeof jsonb>;         // $type<Metadata>()
  variant: ReturnType<typeof text>;           // $type<TAuthorizationPolicyVariant | ExtraVariant>(), notNull
  subjectType: ReturnType<typeof text>;       // notNull
  targetType: ReturnType<typeof text>;        // notNull
  domainType: ReturnType<typeof text>;        // nullable
  action: ReturnType<typeof text>;
  effect: ReturnType<typeof text>;            // $type<TAuthorizationDecision>()
};
```

Both are generic. `extraVariants` declares app-owned edge kinds that live in the same table, and `Metadata` types the `metadata` column - it defaults to `TSubsetGrantMetadata` (`{ ops: string[] }`), what subset grants write.

`subjectId`, `targetId` and `domainId` are not in the common shape. `AuthModelColumn.buildPolicyDefinition` adds all three per `idType`, as `text` or `integer`. The domain lives in two columns, `domainType` and `domainId`, never one - see [Usage & Examples](./usage#entity-column-helpers).

## File structure

The contract lives in the kernel; the server-side wiring lives in `core-server`. Each package re-exports the other's half, so `@venizia/ignis` still resolves every name below.

```
packages/kernel/src/auth/
├── authenticate/
│   ├── common/
│   │   ├── codecs.ts             # AuthenticationFieldCodecs (ROLES_CODEC, build() factory)
│   │   ├── constants/            # Authentication, AuthenticateStrategy, AuthenticationModes, AuthenticationTokenTypes, JOSEStandards, JWKSModes, JWKSKeyDrivers, JWKSKeyFormats, ServiceAssertion
│   │   ├── errors.ts             # AuthenticationErrors
│   │   ├── keys.ts               # AuthenticateBindingKeys
│   │   └── types/                # Option interfaces, discriminated unions, IAuthUser, IJWTTokenPayload, IAuthService
│   ├── middlewares/
│   │   └── authenticate.middleware.ts   # Standalone authenticate() function
│   ├── providers/
│   │   └── authentication.provider.ts   # AuthenticationProvider
│   └── strategies/
│       └── strategy-registry.ts         # AuthenticationStrategyRegistry
├── context-variables.ts                 # Hono ContextVariableMap augmentation
├── models/
│   └── requests/                        # SignInRequestSchema, SignUpRequestSchema, ChangePasswordRequestSchema
└── registry.ts                          # AbstractAuthRegistry (shared by authenticate + authorize)

packages/core-server/src/components/auth/
├── authenticate/
│   ├── controllers/
│   │   ├── factory.ts            # AuthControllerFactory + JWTTokenPayloadSchema
│   │   ├── jwks/                 # JWKSController + route config
│   │   └── service-certs/        # ServiceCertsController + route config
│   ├── services/
│   │   ├── basic/service.ts             # BasicTokenService
│   │   ├── bearer/
│   │   │   ├── abstract.service.ts      # AbstractBearerTokenService
│   │   │   ├── jws.service.ts           # JWSTokenService
│   │   │   └── jwks/                    # AbstractJWKSTokenService, JWKSIssuerTokenService, JWKSVerifierTokenService
│   │   └── service/                     # ServiceAssertionSignerService, ServiceAssertionVerifierService
│   ├── strategies/                      # JWSAuthenticationStrategy, JWKS*, BasicAuthenticationStrategy, ServiceAuthenticationStrategy
│   └── component.ts                     # AuthenticateComponent
└── models/
    └── entities/                        # columns.ts (AuthModelColumn) + the model types
```

## See also

- [Overview](./) - guided introduction and common tasks
- [Usage & Examples](./usage) - securing routes, auth flows, JWKS microservice patterns, API endpoints
- [Error Reference](./errors) - every error message and how to fix it
