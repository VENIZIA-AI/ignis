---
title: Authentication Reference
description: Binding keys, option tables, types, constants, services, strategies, and registry methods for AuthenticateComponent.
difficulty: intermediate
---

# Authentication Reference

API reference for `AuthenticateComponent`. All classes, constants, schemas, and types below are exported from `@venizia/ignis`. For guided setup and patterns, see [Overview](./) and [Usage](./usage).

## Binding keys

Bind at least one of `JWT_OPTIONS`, `BASIC_OPTIONS`, or `SERVICE_OPTIONS` before `AuthenticateComponent.binding()` runs. Keys marked internal are bound by the component.

| Constant | Key string | Type | Default |
|---|---|---|---|
| `AuthenticateBindingKeys.REST_OPTIONS` | `@app/authenticate/rest-options` | `TAuthenticationRESTOptions` | `{ useAuthController: false }` |
| `AuthenticateBindingKeys.JWT_OPTIONS` | `@app/authenticate/jwt-options` | `TJWTTokenServiceOptions` | `undefined` (conditional) |
| `AuthenticateBindingKeys.BASIC_OPTIONS` | `@app/authenticate/basic-options` | `TBasicTokenServiceOptions` | `undefined` (conditional) |
| `AuthenticateBindingKeys.SERVICE_OPTIONS` | `@app/authenticate/service-options` | `IServiceAuthOptions` | `undefined` (conditional) |
| `AuthenticateBindingKeys.JWS_OPTIONS` | `@app/authenticate/jws-options` | `IJWSTokenServiceOptions` | Internal (from `JWT_OPTIONS`) |
| `AuthenticateBindingKeys.JWKS_ISSUER_OPTIONS` | `@app/authenticate/jwks-issuer-options` | `IJWKSIssuerOptions` | Internal (from `JWT_OPTIONS`) |
| `AuthenticateBindingKeys.JWKS_VERIFIER_OPTIONS` | `@app/authenticate/jwks-verifier-options` | `IJWKSVerifierOptions` | Internal (from `JWT_OPTIONS`) |
| `AuthenticateBindingKeys.SERVICE_CERTS_PATH` | `@app/authenticate/service-certs-path` | `string` | Internal (from `serviceOptions.rest.path`) |

Call `AuthenticateBindingKeys.restOptions<SIRQ, SURQ, CPRQ>()` for a typed `REST_OPTIONS` key when overriding auth controller request schemas.

## Option interfaces

### TJWTTokenServiceOptions

```ts
type TJWTTokenServiceOptions =
  | { standard: typeof JOSEStandards.JWS; options: IJWSTokenServiceOptions }
  | { standard: typeof JOSEStandards.JWKS; options: IJWKSIssuerOptions | IJWKSVerifierOptions };
```

### IJWSTokenServiceOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `jwtSecret` | `string` | required | Shared HMAC secret (at least 32 UTF-8 bytes, not `'unknown_secret'`) |
| `getTokenExpiresFn` | `TGetTokenExpiresFn` | required | Returns token lifetime in seconds |
| `claims` | `IJWTClaimsOptions` | required | `{ issuer: string; audience?: string \| string[] }` |
| `headerAlgorithm` | `string` | `'HS256'` | JWS `alg` header and default verify algorithm pin |
| `applicationSecret` | `string` | `undefined` | Enables AES payload encryption when set |
| `aesAlgorithm` | `AESAlgorithmType` | `'aes-256-cbc'` | AES cipher when `applicationSecret` is set |
| `fieldCodecs` | `IPayloadFieldCodec[]` | `[]` | Custom codecs applied around AES encryption |
| `verify` | `IJWTVerifyOptions` | `undefined` | Extra `jose` checks (`subject`, `algorithms`, `clockTolerance`, `maxTokenAge`, `typ`, `requiredClaims`) |

`claims.issuer` is required; `claims.audience` is optional (omitting skips stamping and verifying `aud`). Configured `claims` win over conflicting keys on `payload`. `audience` uses `jose` overlap matching (`['a', 'b']` matches `'a'`). Extra keys in `claims` and `'none'` in `headerAlgorithm` or `verify.algorithms` fail boot.

### IJWKSIssuerOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `mode` | `typeof JWKSModes.ISSUER` | required | `'issuer'` |
| `algorithm` | `TJWKSAlgorithm` | required | `'ES256'`, `'RS256'`, or `'EdDSA'` |
| `keys.driver` | `TJWKSKeyDriver` | required | `'text'` or `'file'` |
| `keys.format` | `TJWKSKeyFormat` | required | `'pem'` or `'jwk'` |
| `keys.private` | `string` | required | Private key content or file path |
| `keys.public` | `string` | required | Public key content or file path (no private JWK members) |
| `kid` | `string` | required | Key ID published in JWKS and JWT header |
| `getTokenExpiresFn` | `TGetTokenExpiresFn` | required | Returns token lifetime in seconds |
| `claims` | `IJWTClaimsOptions` | required | Stamped on sign, required on verify |
| `rest.path` | `string` | `'/certs'` | Mount path of `JWKSController` |
| `applicationSecret` | `string` | `undefined` | Enables AES payload encryption |
| `aesAlgorithm` | `AESAlgorithmType` | `'aes-256-cbc'` | AES cipher |
| `fieldCodecs` | `IPayloadFieldCodec[]` | `[]` | Custom field codecs |
| `verify` | `IJWTVerifyOptions` | `undefined` | Extra `jose` checks; default algorithm pin is `[algorithm]` |

### IJWKSVerifierOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `mode` | `typeof JWKSModes.VERIFIER` | required | `'verifier'` |
| `jwksURL` | `string` | required | Remote issuer JWKS URL (`https:`, loopback, or in `jwks.trusted`) |
| `claims` | `IJWTClaimsOptions` | required | `iss` (and optional `aud`) required on verify |
| `verify` | `IJWKSVerifierVerifyOptions` | required | `IJWTVerifyOptions` with required `algorithms: string[]` |
| `jwks.trusted` | `TTrustedOrigin[]` | `[]` | Exact `http:` origins allowed to serve the JWKS |
| `cacheTTL` | `IDuration` | `{ value: 12, unit: DurationUnits.HOUR }` | Remote JWKS `cacheMaxAge` |
| `cooldown` | `IDuration` | `{ value: 30, unit: DurationUnits.SECOND }` | Remote JWKS `cooldownDuration` |
| `applicationSecret` | `string` | `undefined` | Must match issuer secret for AES decryption |
| `aesAlgorithm` | `AESAlgorithmType` | `'aes-256-cbc'` | AES cipher |
| `fieldCodecs` | `IPayloadFieldCodec[]` | `[]` | Must match issuer codecs |

`JWKSVerifierTokenService` is verify-only; `getSigner()`, `getSigningKey()`, and `getDefaultTokenExpiresFn()` throw `500`.

### JWKS over http

Applies to `IJWKSVerifierOptions.jwksURL` and every `IServiceAuthOptions.callers[name]` URL, checked at boot and before fetch:

- Must use `https:`, unless the host is loopback (`localhost`, `127.0.0.0/8`, `::1`) or its exact origin is in `jwks.trusted`.
- Each `jwks.trusted` entry must satisfy `new URL(entry).origin === entry` (`http:` or `https:`): no path, query, credentials, trailing slash, uppercase, default port (`:80`), wildcard, range, CIDR, numeric IP rewrite (`http://2130706433`, `http://010.0.0.5`), or whitespace.
- Each non-default port needs its own entry (`http://auth:3000`, `http://[fd00::1]:8443`).
- `http://0.0.0.0`, `http://[::]`, and port `0` are refused.
- IPv4 (`10.0.0.5`) and IPv4-mapped IPv6 (`[::ffff:a00:5]`) are distinct; list the form your URL uses.
- Redirects are not followed.

### TBasicTokenServiceOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `verifyCredentials` | `(opts: { credentials: { username: string; password: string }; context: TContext<E, string> }) => Promise<IAuthUser \| null>` | required | Validates decoded Basic credentials; return `IAuthUser` or `null` |

### IServiceAuthOptions

| Option | Type | Default | Description |
|---|---|---|---|
| `name` | `string` | required | Service ID stamped as `iss`/`sub` on outgoing calls and required as `aud` on incoming calls |
| `resolvePrincipal` | `(opts: { issuer: string; context: TContext<E, string> }) => TValueOrPromise<TNullable<IAuthUser>>` | required | Maps verified caller name to an `IAuthUser` (return `null` to reject) |
| `keys` | `{ driver: TJWKSKeyDriver; format: TJWKSKeyFormat; private: string; public: string; kid?: string }` | `undefined` | Ed25519 PEM signing key pair; omit for verify-only (no `/svc-certs`) |
| `callers` | `Record<string, TServiceCallerEntry>` | `{}` | Allowlist: caller name to JWKS URL string or `{ jwksURL: string; acceptMaxAge?: IDuration }` |
| `rest.path` | `string` | `'/svc-certs'` | Mount path of `ServiceCertsController` when `keys` is set |
| `signLifetime` | `IDuration` | `{ value: 60, unit: DurationUnits.SECOND }` | Validity (`exp`) of minted assertions |
| `acceptMaxAge` | `IDuration` | `{ value: 60, unit: DurationUnits.SECOND }` | Max accepted age from `iat` (callee-enforced) |
| `clockTolerance` | `IDuration` | `{ value: 5, unit: DurationUnits.SECOND }` | Clock skew allowance; widens replay window alongside `acceptMaxAge` |
| `jwks.cacheMaxAge` | `IDuration` | `{ value: 10, unit: DurationUnits.MINUTE }` | Per-caller JWKS cache lifetime |
| `jwks.cooldown` | `IDuration` | `{ value: 30, unit: DurationUnits.SECOND }` | Min wait between caller JWKS refetches |
| `jwks.trusted` | `TTrustedOrigin[]` | `[]` | Exact `http:` origins allowed for caller JWKS URLs |

Assertions carry `IServiceAssertionClaims` (`htm`: uppercase HTTP method, `htu`: percent-encoded pathname, plus `iss`, `sub`, `aud`, `jti`, `iat`, `exp`). Default `kid` is `<name>_<restPathWithoutLeadingSlash>`.

### TAuthenticationRESTOptions

```ts
type TAuthenticationRESTOptions<
  SIRQ = TSignInRequest,
  SURQ = TSignUpRequest,
  CPRQ = TChangePasswordRequest,
> =
  | { useAuthController?: false | undefined }
  | { useAuthController: true; controllerOpts: TDefineAuthControllerOpts<SIRQ, SURQ, CPRQ> };
```

### TDefineAuthControllerOpts

| Option | Type | Default | Description |
|---|---|---|---|
| `serviceKey` | `TBindingKey<IAuthService>` | required | DI key of the `IAuthService` implementation |
| `restPath` | `string` | `'/auth'` | Base path for auth routes |
| `requireAuthenticatedSignUp` | `boolean` | `false` | Require JWT auth on `POST /sign-up` |
| `payload.signIn` | `{ request: { schema }; response: { schema } }` | `SignInRequestSchema` / `AnyObjectSchema` | Schemas for `POST /sign-in` |
| `payload.signUp` | `{ request: { schema }; response: { schema } }` | `SignUpRequestSchema` / `AnyObjectSchema` | Schemas for `POST /sign-up` |
| `payload.changePassword` | `{ request: { schema? }; response: { schema } }` | `ChangePasswordRequestSchema` / `AnyObjectSchema` | Schemas for `POST /change-password` |
| `payload.refreshToken` | `{ response: { schema } }` | `AnyObjectSchema` | Response schema for `POST /token/refresh` |
| `payload.getUserInformation` | `{ response: { schema } }` | `AnyObjectSchema` | Response schema for `GET /me` and `/who-am-i` `userInformation` |

### Route authenticate config

```ts
type TRouteAuthenticateConfig =
  | { skip: true }
  | { skip?: false; strategies?: TAuthStrategy[]; mode?: TAuthMode };
```

| Field | Type | Default | Description |
|---|---|---|---|
| `authenticate.strategies` | `TAuthStrategy[]` | required when `authenticate` is set | Strategy names to evaluate |
| `authenticate.mode` | `'any' \| 'all'` | `'any'` | `'any'` (first passing wins) or `'all'` (all must pass) |
| `authenticate.skip` | `true` | `false` | Opens a generated route inheriting controller auth |

## Core types and codecs

### IAuthUser and IJWTTokenPayload

```ts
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

interface IJWTIssueClaims {
  issuer?: string;
  audience?: string | string[];
  subject?: string;
  jwtId?: string;
}
```

### IAuthService

```ts
interface IAuthService<
  E extends Env = Env,
  SIRQ = TSignInRequest,
  SIRS = Record<string, unknown>,
  SURQ = TSignUpRequest,
  SURS = Record<string, unknown>,
  CPRQ = TChangePasswordRequest,
  CPRS = Record<string, unknown>,
  UIRQ = Record<string, unknown>,
  UIRS = Record<string, unknown>,
  RTRS = Record<string, unknown>,
> {
  signIn(context: TContext<E>, opts: SIRQ): Promise<SIRS>;
  signUp(context: TContext<E>, opts: SURQ): Promise<SURS>;
  changePassword(context: TContext<E>, opts: CPRQ): Promise<CPRS>;
  getUserInformation?(context: TContext<E>, opts: UIRQ): Promise<UIRS>;
  refreshToken?(context: TContext<E>): Promise<RTRS>;
}
```

### IPayloadFieldCodec and AuthenticationFieldCodecs

```ts
interface IPayloadFieldCodec<T = unknown> {
  key: string;
  serialize(opts: { value: T }): string;
  deserialize(opts: { raw: string }): T;
}
```

- `AuthenticationFieldCodecs.ROLES_CODEC` - opt-in codec packing `TJWTTokenRole[]` into `id|identifier|priority` strings.
- `AuthenticationFieldCodecs.build<T>({ key, serialize, deserialize })` - builds a custom `IPayloadFieldCodec<T>`.

## Context variables

Augmented onto Hono's `ContextVariableMap`:

| Constant | Key string | Type | Purpose |
|---|---|---|---|
| `Authentication.CURRENT_USER` | `'auth.current.user'` | `IAuthUser` | Verified caller payload |
| `Authentication.AUDIT_USER_ID` | `'audit.user.id'` | `IdType` | Verified caller `userId` |
| `Authentication.SKIP_AUTHENTICATION` | `'authentication.skip'` | `boolean` | Set `true` in earlier middleware to bypass auth |

## Constants

| Class | Members |
|---|---|
| `Authentication` | `STRATEGY_JWT` (`'jwt'`), `STRATEGY_BASIC` (`'basic'`), `STRATEGY_SERVICE` (`'service'`), `TYPE_BEARER` (`'Bearer'`), `TYPE_BASIC` (`'Basic'`), `AUTHENTICATION_STRATEGY` (`'authentication.strategy'`), `SKIP_AUTHENTICATION`, `CURRENT_USER`, `AUDIT_USER_ID` |
| `AuthenticationTokenTypes` | `TYPE_AUTHORIZATION_CODE` (`'000_AUTHORIZATION_CODE'`), `TYPE_ACCESS_TOKEN` (`'100_ACCESS_TOKEN'`), `TYPE_REFRESH_TOKEN` (`'200_REFRESH_TOKEN'`) |
| `ServiceAssertion` | `HEADER` (`'x-service-assertion'`), `TYP` (`'svc+jwt'`), `ALGORITHM` (`'EdDSA'`), `DEFAULT_REST_PATH` (`'/svc-certs'`), `DEFAULT_SIGN_LIFETIME` (60s), `DEFAULT_ACCEPT_MAX_AGE` (60s), `DEFAULT_CLOCK_TOLERANCE` (5s), `DEFAULT_JWKS_CACHE_MAX_AGE` (10m), `DEFAULT_JWKS_COOLDOWN` (30s), `resolveAcceptMaxAge(opts)` |
| `JOSEStandards` (`ConstClass`) | `JWS` (`'JWS'`), `JWKS` (`'JWKS'`) |
| `JWKSModes` (`ConstClass`) | `ISSUER` (`'issuer'`), `VERIFIER` (`'verifier'`) |
| `JWKSKeyDrivers` (`ConstClass`) | `TEXT` (`'text'`), `FILE` (`'file'`) |
| `JWKSKeyFormats` (`ConstClass`) | `PEM` (`'pem'`), `JWK` (`'jwk'`) |
| `JWKSAlgorithms` (`ConstClass`) | `ES256` (`'ES256'`), `RS256` (`'RS256'`), `EDDSA` (`'EdDSA'`) |
| `AuthenticateStrategy` (`ConstClass`) | `BASIC` (`'basic'`), `JWT` (`'jwt'`), `SERVICE` (`'service'`) |
| `AuthenticationModes` (`ConstClass`) | `ANY` (`'any'`), `ALL` (`'all'`) |

## Strategy registry and middleware

`AuthenticationStrategyRegistry` is a singleton extending `AbstractAuthRegistry<IAuthenticationStrategy>`. Each strategy binds as a singleton under `authentication.strategy.<name>`.

| Method | Signature | Description |
|---|---|---|
| `getInstance` | `static (): AuthenticationStrategyRegistry` | Returns the shared singleton |
| `register` | `(opts: { container: Container; strategies: { name: string; strategy: TClass<IAuthenticationStrategy> }[] }) => this` | Binds each strategy class as a singleton |
| `resolveStrategy` | `(opts: { name: string }) => IAuthenticationStrategy` | Resolves a strategy by name |
| `has` | `(opts: { name: string }) => boolean` | Checks registration |
| `getNames` | `() => string[]` | Lists registered names |
| `getDefaultName` | `() => string` | Returns the first registered name (throws if empty) |
| `findUnregistered` | `(opts: { names: string[] }) => string[]` | Lists names missing from the registry (empty when registry is empty) |
| `assertRegistered` | `(opts: { names: string[]; scope?: string }) => void` | Throws `400` if any name is unregistered |
| `reportUnregistered` | `(opts: { names: string[]; scope?: string }) => void` | Logs an `error` for unregistered names without throwing |
| `getKey` | `(opts: { name: string }) => TBindingKey` | Builds the strategy's DI key |
| `reset` | `() => void` | Clears all registered descriptors |

`authenticate(opts: { strategies: string[]; mode?: TAuthMode })` runs `AuthenticationProvider`: skips if `SKIP_AUTHENTICATION` or `CURRENT_USER` is set, evaluates strategies per `mode` (default `'any'`), writes `CURRENT_USER` and `AUDIT_USER_ID` on success, or throws `401` (`500` in `'all'` mode if a required strategy cannot resolve).

## Services and strategies

| Service | Base class | Key public methods |
|---|---|---|
| `JWSTokenService` | `AbstractBearerTokenService` | `extractCredentials(context)`, `verify({ type, token })`, `generate({ payload, getTokenExpiresFn?, claims? })`, `encryptPayload(payload)`, `decryptPayload({ result })`, `static assertSecretStrength({ scope, secret })`, `static resolveClaimsConfig(opts)` |
| `JWKSIssuerTokenService` | `AbstractJWKSTokenService` | Bearer methods plus `getJWKS()` (sync, throws before init) and `getJWKSAsync()` (lazy init, retries after failure) |
| `JWKSVerifierTokenService` | `AbstractJWKSTokenService` | `extractCredentials(context)`, `verify({ type, token })` (verify-only) |
| `BasicTokenService` | `BaseService` | `extractCredentials(context)`, `verify({ credentials, context })` |
| `ServiceAssertionSignerService` | `BaseService` | `isEnabled()`, `getKeyId()`, `sign({ method, path, audience })`, `createRequestHook({ audience })`, `getPublicJWKS()` |
| `ServiceAssertionVerifierService` | `BaseService` | `verify({ token, method, path })` |

`AbstractBearerTokenService.JWT_COMMON_FIELDS` is the static `Set` (`iss`, `sub`, `aud`, `jti`, `nbf`, `exp`, `iat`) excluded from AES encryption and field codecs.

| Strategy | `name` | `standard` | Injects | Registration |
|---|---|---|---|---|
| `JWSAuthenticationStrategy` | `'jwt'` | `JOSEStandards.JWS` | `JWSTokenService` | Manual |
| `JWKSIssuerAuthenticationStrategy` | `'jwt'` | `JOSEStandards.JWKS` | `JWKSIssuerTokenService` | Manual |
| `JWKSVerifierAuthenticationStrategy` | `'jwt'` | `JOSEStandards.JWKS` | `JWKSVerifierTokenService` | Manual |
| `BasicAuthenticationStrategy` | `'basic'` | - | `BasicTokenService` | Manual |
| `ServiceAuthenticationStrategy` | `'service'` | - | `ServiceAssertionVerifierService` | Automatic (`SERVICE_OPTIONS`) |

`JWKSIssuerAuthenticationStrategy` and `JWKSVerifierAuthenticationStrategy` both use `'jwt'`; register only the one matching your JWKS mode.

Generated controllers: `AuthControllerFactory.build(opts)` builds a strict `BaseRESTController` at `restPath` (`'/auth'`) injecting `serviceKey` (also exports `JWTTokenPayloadSchema`); `JWKSController` serves `/certs`; `ServiceCertsController` serves `/svc-certs`.

## Entity column helper types

See [Entity Column Helpers](./usage#entity-column-helpers) for the generated columns.

```ts
type TPermissionOptions = { idType?: 'string' | 'number' };

type TPolicyDefinitionOptions<ExtraVariant extends string = never> = {
  idType?: 'string' | 'number';
  extraVariants?: ReadonlyArray<ExtraVariant>;
};
```

- `TPermissionCommonColumns` - `code`, `name`, `method`, `subject`, `action`, `scope` (not null) and nullable `description`.
- `TPolicyDefinitionCommonColumns<ExtraVariant, Metadata>` - `metadata` (`jsonb`, defaults to `TSubsetGrantMetadata`), `variant`, `subjectType`, `targetType`, `domainType`, `action`, `effect`. `AuthModelColumn.buildPolicyDefinition` adds `subjectId`, `targetId`, and `domainId` per `idType`.
- `AuthModelColumn.buildPolicyDefinitionDomainShapeCheck(opts?: { domainTypeColumn?: string; domainIdColumn?: string }): string` - SQL `CHECK` predicate enforcing the three legal `(domain_type, domain_id)` pairs (defaults: `'domain_type'`, `'domain_id'`).

## See also

- [Authentication Overview](./) - minimal setup and mechanism choice
- [Authentication Usage](./usage) - route protection, `IAuthService`, JWKS, service assertions, and entity column helpers
- [Authentication Errors](./errors) - startup and runtime errors, codes, and fixes
