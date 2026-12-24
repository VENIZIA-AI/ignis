---
title: Authentication Errors
description: Every startup and runtime error thrown by AuthenticateComponent, its token services, strategies, and controllers.
difficulty: intermediate
---

# Authentication Errors

Reference for every error thrown by `AuthenticateComponent` and its services, strategies, and controllers. `getError()` defaults to status `400` unless noted.

Runtime verification failures return sanitized `401` errors carrying a machine code from `AuthenticationErrors`. Underlying `verify()` reasons (expiration, bad signature) stay on `error.cause` for server logs (`logLevel: 'warn'`). `generate()` logs the cause at `error` level and throws `500` without `cause`.

## AuthenticationErrors codes

All 15 entries use status `401` and `ErrorScopes.AUTH`. Throw sites may override the text message while keeping the code and status.

| Constant | Code | Default message |
|---|---|---|
| `HEADER_MISSING` | `core.authentication.header_missing` | `Missing authorization header` |
| `SCHEME_INVALID` | `core.authentication.scheme_invalid` | `Unsupported authorization scheme` |
| `HEADER_MALFORMED` | `core.authentication.header_malformed` | `Malformed authorization header` |
| `TOKEN_MISSING` | `core.authentication.token_missing` | `Missing request token` |
| `TOKEN_INVALID` | `core.authentication.token_invalid` | `Invalid or expired token` |
| `TOKEN_PAYLOAD_INVALID` | `core.authentication.token_payload_invalid` | `Invalid token payload` |
| `CREDENTIALS_MALFORMED` | `core.authentication.credentials_malformed` | `Malformed credentials` |
| `CREDENTIALS_INVALID` | `core.authentication.credentials_invalid` | `Invalid username or password` |
| `FAILED` | `core.authentication.failed` | `Authentication failed` |
| `USER_UNRESOLVED` | `core.authentication.user_unresolved` | `Failed to identify authenticated user` |
| `ASSERTION_MISSING` | `core.authentication.service.assertion_missing` | `Missing service assertion` |
| `ASSERTION_INVALID` | `core.authentication.service.assertion_invalid` | `Invalid service assertion` |
| `CALLER_NOT_ALLOWED` | `core.authentication.service.caller_not_allowed` | `Service caller is not allowed` |
| `REQUEST_BINDING_MISMATCH` | `core.authentication.service.request_binding_mismatch` | `Service assertion does not match this request` |
| `PRINCIPAL_UNRESOLVED` | `core.authentication.service.principal_unresolved` | `Service caller resolved to no principal` |

## Component startup and configuration errors

Thrown during `AuthenticateComponent.binding()`, claims/URL validation, or token service construction. `{scope}` is `defineJWSAuth`, `defineJWKSAuth`, `defineServiceAuth`, or the token service class name.

| Message | Status | Cause and fix |
|---|---|---|
| `[AuthenticateComponent] At least one of jwtOptions, basicOptions or serviceOptions must be provided` | 400 | Bind `JWT_OPTIONS`, `BASIC_OPTIONS`, or `SERVICE_OPTIONS` |
| `[AuthenticateComponent] Unknown JOSE standard: {standard}` | 400 | Use `JOSEStandards.JWS` or `JOSEStandards.JWKS` |
| `[AuthenticateComponent] Cannot load 'jose', which JWT and service authentication need. Please install it \| Error: {reason}` | 400 | Install `jose` in your project |
| `[defineJWSAuth] Invalid jwtSecret \| Provided: {jwtSecret}` | 400 | `jwtSecret` is missing or `'unknown_secret'`; set a real secret |
| `[{scope}] jwtSecret is too short: {n} bytes, at least 32 are required \| Generate one with: openssl rand -base64 48` | 500 | Generate a secret of at least 32 UTF-8 bytes |
| `[defineJWSAuth] getTokenExpiresFn is required` | 400 | Provide `getTokenExpiresFn` returning seconds |
| `[{scope}] \`sign\` was removed \| put the issuer and the audience in \`claims: { issuer, audience }\`...` | 500 | Move `issuer`/`audience` into `claims` |
| `[{scope}] verify must be an object \| its checks (maxTokenAge, subject, ...) would be dropped silently` | 500 | Pass a plain `IJWTVerifyOptions` object or omit `verify` |
| `[{scope}] verify.{issuer\|audience} was removed \| set claims.{issuer\|audience}...` | 500 | Move `issuer`/`audience` into `claims` |
| `[{scope}] claims is required \| pass claims: { issuer: string, audience: string \| string[] }...` | 500 | Pass `claims: { issuer: '...' }` |
| `[{scope}] claims holds unknown keys {keys} \| accepted: issuer, audience` | 500 | Remove extra or misspelled keys from `claims` |
| `[{scope}] claims.issuer is required \| a non-empty string` | 500 | Set a non-empty `claims.issuer` string |
| `[{scope}] claims.audience must be a non-empty string or a non-empty list of them \| or leave it out` | 500 | Pass a non-empty string/string array or omit `audience` |
| `[{scope}] verify.algorithms is required \| the accepted JWS algorithms...` | 500 | Pass `verify: { algorithms: ['ES256'] }` on JWKS verifiers |
| `[{scope}] the algorithm 'none' is refused \| a token with no signature verifies nothing` | 500 | Remove `'none'` from `headerAlgorithm` or `verify.algorithms` |
| `[defineJWKSAuth] keys.private and keys.public are required for issuer mode` | 400 | Provide both `keys.private` and `keys.public` |
| `[defineJWKSAuth] keys.format is required and must be one of: pem, jwk` | 400 | Use `JWKSKeyFormats.PEM` or `JWKSKeyFormats.JWK` |
| `[defineJWKSAuth] kid is required for issuer mode` | 400 | Set a key ID string |
| `[defineJWKSAuth] getTokenExpiresFn is required for issuer mode` | 400 | Provide `getTokenExpiresFn` |
| `[defineJWKSAuth] jwksURL is required for verifier mode` | 400 | Set the issuer's `/certs` URL |
| `[defineJWKSAuth] Invalid JWKS mode: {mode}` | 400 | Use `JWKSModes.ISSUER` or `JWKSModes.VERIFIER` |
| `[{scope}] {label} is not a valid URL` | 500 | Pass a valid absolute URL |
| `[{scope}] {label} must use https \| scheme: {scheme}` | 500 | Use `https:` for `jwksURL` or caller URL |
| `[{scope}] {label} uses port 0 \| the host is '{host}'` | 500 | Specify a non-zero port |
| `[{scope}] {label} uses http: and the origin '{origin}' is not trusted \| use https, or list the origin in jwks.trusted` | 500 | Use `https:` or add the exact origin to `jwks.trusted` |
| `[{scope}] jwks.trusted must be a list of origins` | 500 | Pass an array of exact origin strings |
| `[{scope}] jwks.trusted holds {entry} \| list exact origins only...` | 500 | Use exact parser origins (`http://auth:3000`, `http://[fd00::1]:8443`) - no path, query, uppercase, wildcard, default port, `0.0.0.0`, `[::]`, or port `0` |
| `[defineBasicAuth] verifyCredentials function is required` | 400 | Provide `verifyCredentials` in `BASIC_OPTIONS` |
| `[defineServiceAuth] name is required \| it is the issuer this service stamps and the audience it demands` | 400 | Set `name` in `SERVICE_OPTIONS` |
| `[defineServiceAuth] resolvePrincipal is required \| the framework proves WHICH SERVICE called, the application decides who that acts as` | 400 | Provide `resolvePrincipal` in `SERVICE_OPTIONS` |
| `[defineControllers] Auth controller requires jwtOptions to be configured` | 400 | Bind `JWT_OPTIONS` when `useAuthController: true` |

`applicationSecret` is optional and never validated; omitting it leaves AES payload encryption off.

## Bearer token, JWS, and JWKS runtime errors

### AbstractBearerTokenService and ROLES_CODEC

| Message | Status / Code | Method | Cause and fix |
|---|---|---|---|
| `Unauthorized user! Missing authorization header` | 401 (`HEADER_MISSING`) | `extractCredentials` | Send `Authorization: Bearer <token>` |
| `Unauthorized user! Invalid schema of request token!` | 401 (`SCHEME_INVALID`) | `extractCredentials` | Header does not start with `Bearer` |
| `Authorization header value is invalid format. It must follow the pattern: 'Bearer xx.yy.zz'...` | 401 (`HEADER_MALFORMED`) | `extractCredentials` | Header does not split into 2 space-separated parts |
| `[verify] Invalid request token!` | 401 (`TOKEN_MISSING`) | `verify` | Token part is empty |
| `[verify] Invalid or expired token` | 401 (`TOKEN_INVALID`) | `verify` | Verification failed (expired, bad signature, wrong claims, or `cause`: `[verify] A service assertion is not a user token` when `typ: svc+jwt` hits Bearer) |
| `[generate] Invalid token payload!` | 401 (`TOKEN_PAYLOAD_INVALID`) | `generate` | Payload is null or undefined |
| `[generate] Failed to generate token` | 500 | `generate` | Signing failed; check server `error` log |
| `[decryptPayload] An encrypted claim is not a string` | 401 | `decryptPayload` | Non-standard claim is not an encrypted string (mismatched AES config or forged token) |
| `[decryptPayload] The decrypted claims carry no userId` | 401 | `decryptPayload` | Decrypted payload has no `userId` |
| `[ROLES_CODEC] The {id\|identifier} of a role cannot hold the separator "\|"` | 500 | `ROLES_CODEC.serialize` | Remove `\|` from role `id` and `identifier` |
| `[ROLES_CODEC] The priority of a role must be a whole number \| identifier: {identifier}` | 500 | `ROLES_CODEC.serialize` | Pass an integer `priority` |
| `[ROLES_CODEC] The roles field is not a list of id\|identifier\|priority strings` | 401 | `ROLES_CODEC.deserialize` | Malformed roles claim (wrapped as `TOKEN_INVALID` by `verify()`) |

### JWSTokenService, JWKSIssuerTokenService, and JWKSVerifierTokenService

| Message | Status | Source | Cause and fix |
|---|---|---|---|
| `[JWSTokenService] Invalid jwtSecret` | 500 | `JWSTokenService` | Missing `jwtSecret` in `JWS_OPTIONS` |
| `[JWSTokenService] Invalid getTokenExpiresFn` | 500 | `JWSTokenService` | Missing `getTokenExpiresFn` in `JWS_OPTIONS` |
| `[getSigningKey] Invalid jwtSecret!` | 400 | `JWSTokenService` | Uninitialized `jwtSecret` buffer |
| `[JWKSIssuerTokenService] Unknown key driver: {driver}` | 500 | `JWKSIssuerTokenService` | Use `JWKSKeyDrivers.TEXT` or `JWKSKeyDrivers.FILE` |
| `[JWKSIssuerTokenService] Invalid raw.priv key!` | 500 | `JWKSIssuerTokenService` | Empty private key content or file |
| `[JWKSIssuerTokenService] Invalid raw.pub key!` | 500 | `JWKSIssuerTokenService` | Empty public key content or file |
| `[JWKSIssuerTokenService] Invalid JWK key material` | 500 | `JWKSIssuerTokenService` | JWK parse failed, not a JSON object (`A JWK must be a JSON object`), `keys.public` had private members (`d`, `p`, `q`, `dp`, `dq`, `qi`, `k`), or `importJWK()` failed; check server `error` log |
| `[JWKSIssuerTokenService] The public key material carries PRIVATE members ({members}) \| this key would be published at the JWKS endpoint \| pass the public half in keys.public` | 500 | `JWKSIssuerTokenService` | The key about to be published at `/certs` still holds private members. With `keys.format: 'jwk'` you normally see `Invalid JWK key material` instead, and this text in the server `error` log. Pass the public half in `keys.public` |
| `[JWKSIssuerTokenService] Unknown key format: {format}` | 500 | `JWKSIssuerTokenService` | Use `JWKSKeyFormats.PEM` or `JWKSKeyFormats.JWK` |
| `[getSigningKey] Invalid privateKey!` | 400 | `JWKSIssuerTokenService` | Private key unavailable (init incomplete) |
| `[JWKSIssuerTokenService] JWKS not initialized yet. Call getJWKSAsync() instead.` | 500 | `JWKSIssuerTokenService` | Sync `getJWKS()` called before init; use `await getJWKSAsync()` |
| `[JWKSVerifierTokenService] Verifier mode cannot sign tokens` | 500 | `JWKSVerifierTokenService` | `generate()`, `getSigner()`, or `getSigningKey()` called in verifier mode |
| `[JWKSVerifierTokenService] Verifier mode has no token expiry` | 500 | `JWKSVerifierTokenService` | `getDefaultTokenExpiresFn()` called in verifier mode |

With `JWKSKeyDrivers.FILE`, filesystem errors (`ENOENT`, `EACCES`) from `readFile()` propagate unwrapped during initialization.

## Basic auth errors

| Message | Status / Code | Method | Cause and fix |
|---|---|---|---|
| `[BasicTokenService] Invalid verifyCredentials function` | 500 | `constructor` | Missing `verifyCredentials` in `BASIC_OPTIONS` |
| `Unauthorized! Missing authorization header` | 401 (`HEADER_MISSING`) | `extractCredentials` | Send `Authorization: Basic <base64>` |
| `Unauthorized! Invalid authorization schema, expected Basic` | 401 (`SCHEME_INVALID`) | `extractCredentials` | Header does not start with `Basic` |
| `Unauthorized! Invalid authorization header format` | 401 (`HEADER_MALFORMED`) | `extractCredentials` | Header does not split into 2 parts |
| `Unauthorized! Invalid base64 credentials format` | 401 (`CREDENTIALS_MALFORMED`) | `extractCredentials` | Base64 decode failed, missing `:`, or empty username |
| `Unauthorized! Invalid username or password` | 401 (`CREDENTIALS_INVALID`) | `verify` | `verifyCredentials` returned `null` |

## Service assertion errors

| Message | Status / Code | Source | Cause and fix |
|---|---|---|---|
| `Missing service assertion` | 401 (`ASSERTION_MISSING`) | `ServiceAuthenticationStrategy` | Request has no `x-service-assertion` header |
| `Invalid service assertion` | 401 (`ASSERTION_INVALID`) | `ServiceAssertionVerifierService` | Undecodable JWT, missing/non-string `iss`, missing `htm`/`htu`/`jti`, bad signature, wrong `aud`/`typ`, expired, or exceeds `acceptMaxAge`; check `warn` log `cause` |
| `Service caller is not allowed` | 401 (`CALLER_NOT_ALLOWED`) | `ServiceAssertionVerifierService` | Caller `iss` is not in `SERVICE_OPTIONS.callers` |
| `Service assertion does not match this request` | 401 (`REQUEST_BINDING_MISMATCH`) | `ServiceAssertionVerifierService` | Signed `htm`/`htu` does not match request method and percent-encoded pathname |
| `Service caller resolved to no principal` | 401 (`PRINCIPAL_UNRESOLVED`) | `ServiceAuthenticationStrategy` | `resolvePrincipal` returned `null` or no `userId` |
| `[ServiceAssertionSignerService] This service has no signing keys \| it can verify assertions but not mint them` | 500 | `ServiceAssertionSignerService` | `sign()` or `getPublicJWKS()` called without `SERVICE_OPTIONS.keys` |
| `[ServiceAssertionSignerService] Only the 'pem' key format is supported \| got: {format}` | 500 | `ServiceAssertionSignerService` | Set `keys.format` to `JWKSKeyFormats.PEM` |
| `[ServiceAssertionSignerService] The public key material carries a private exponent \| this key would be published at the certs endpoint` | 500 | `ServiceAssertionSignerService` | Pass the public PEM key in `keys.public` |

## Strategy registry, middleware, controller, and schema errors

| Message | Status / Code | Source | Cause and fix |
|---|---|---|---|
| `[getKey] Invalid name \| name: {name}` | 400 | `AuthenticationStrategyRegistry` | Empty or falsy strategy name |
| `[AuthenticationStrategyRegistry] No items registered` | 400 | `AuthenticationStrategyRegistry` | `getDefaultName()` called with no strategies registered |
| `[AuthenticationStrategyRegistry] Descriptor not found: {name}` | 400 | `AuthenticationStrategyRegistry` | Register strategy via `AuthenticationStrategyRegistry.getInstance().register(...)` after `AuthenticateComponent` (on routes, `'any'` returns `401` and `'all'` returns `500` `Authentication is not available` while logging this) |
| `[AuthenticationStrategyRegistry] Failed to resolve: {name}` | 400 | `AuthenticationStrategyRegistry` | Container returned null; check strategy constructor dependencies |
| `[{scope}] Unknown authentication strategy \| unregistered: {list} \| registered: {list}...` | 400 | `assertRegistered` | Register the missing strategy name before controllers bind |
| `Authentication failed. Tried strategies: {strategies}` | 401 (`FAILED`) | `AuthenticationProvider` | All `'any'` strategies failed or returned no `userId`; first failure is on `cause` |
| `Failed to identify authenticated user` | 401 (`USER_UNRESOLVED`) | `AuthenticationProvider` | First strategy in `'all'` mode returned no `userId` (in `'any'` mode this is caught per strategy and returned as `FAILED` with `USER_UNRESOLVED` on `cause`) |
| `Invalid authentication mode \| mode: {mode}` | 500 | `AuthenticationProvider` | `mode` is not `'any'` or `'all'` |
| `Authentication is not available` | 500 | `AuthenticationProvider` | A required strategy in `'all'` mode failed to resolve (server `error` log names it) |
| `[{controller}] Route "{method} {path}": authenticate names no strategy \| name one in authenticate.strategies, or remove authenticate for a public route` | 400 (boot) | `buildRouteMiddlewares` | Route sets `authenticate` with empty or missing `strategies` |
| `[AuthController] Failed to init auth controller \| Invalid injectable authentication service!` | 400 | `AuthControllerFactory` | Register your `IAuthService` at `controllerOpts.serviceKey` before `AuthenticateComponent` |
| `[AuthController] {refreshToken\|getUserInformation} is not supported.` | 501 | `AuthControllerFactory` | Implement the optional `IAuthService` method for that endpoint |
| `[AuthModelColumn.{buildUser\|buildPermission\|buildPolicyDefinition}] Invalid idType \| idType: {idType}` | 400 | `AuthModelColumn` | Pass `'number'` or `'string'` for `idType` |

## See also

- [Authentication Overview](./) - minimal setup and mechanism choice
- [Authentication Usage](./usage) - route protection, `IAuthService`, JWKS, service assertions, and entity column helpers
- [Authentication Reference](./api) - binding keys, option tables, services, and registry methods
