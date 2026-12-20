import { BindingKey, type TBindingKey } from '#src/helpers/inversion/index';
import type {
  TChangePasswordRequest,
  TSignInRequest,
  TSignUpRequest,
} from '../../models/requests/index.ts';
import type { TBasicTokenServiceOptions } from './types/basic.ts';
import type {
  IJWKSIssuerOptions,
  IJWKSVerifierOptions,
  IJWSTokenServiceOptions,
  TJWTTokenServiceOptions,
} from './types/jwt.ts';
import type { TAuthenticationRESTOptions } from './types/rest.ts';
import type { IServiceAuthOptions } from './types/service.ts';

/**
 * Container binding keys under which the authenticate component stores each strategy's options and the service-certs
 * controller path. Each key names ONE value type. `JWT_OPTIONS` is the one an application binds; the keys marked
 * internal are bound by the component from it, and a service injects them.
 */
export class AuthenticateBindingKeys {
  static readonly REST_OPTIONS = BindingKey.build<TAuthenticationRESTOptions>({
    key: '@app/authenticate/rest-options',
  });

  /** The `REST_OPTIONS` key typed for your own request bodies: `bind<TAuthenticationRESTOptions<SIRQ, SURQ, CPRQ>>({ key: AuthenticateBindingKeys.restOptions<SIRQ, SURQ, CPRQ>() })`. */
  static restOptions<
    SIRQ = TSignInRequest,
    SURQ = TSignUpRequest,
    CPRQ = TChangePasswordRequest,
  >(): TBindingKey<TAuthenticationRESTOptions<SIRQ, SURQ, CPRQ>> {
    // A key built for `unknown` is the key of any `T`: the brand is bivariant. Same key text as `REST_OPTIONS`.
    return BindingKey.build<unknown>({ key: AuthenticateBindingKeys.REST_OPTIONS });
  }

  /** What an application binds for JWT or JWKS: the options with their `standard` (JWS or JWKS). */
  static readonly JWT_OPTIONS = BindingKey.build<TJWTTokenServiceOptions>({
    key: '@app/authenticate/jwt-options',
  });

  /** Internal. The inner options of a JWS setup, bound by the component from `JWT_OPTIONS` and injected by `JWSTokenService`. */
  static readonly JWS_OPTIONS = BindingKey.build<IJWSTokenServiceOptions>({
    key: '@app/authenticate/jws-options',
  });

  /** Internal. The options of a JWKS issuer, bound by the component from `JWT_OPTIONS` and injected by `JWKSIssuerTokenService`. */
  static readonly JWKS_ISSUER_OPTIONS = BindingKey.build<IJWKSIssuerOptions>({
    key: '@app/authenticate/jwks-issuer-options',
  });

  /** Internal. The options of a JWKS verifier, bound by the component from `JWT_OPTIONS` and injected by `JWKSVerifierTokenService`. */
  static readonly JWKS_VERIFIER_OPTIONS = BindingKey.build<IJWKSVerifierOptions>({
    key: '@app/authenticate/jwks-verifier-options',
  });

  static readonly BASIC_OPTIONS = BindingKey.build<TBasicTokenServiceOptions>({
    key: '@app/authenticate/basic-options',
  });

  static readonly SERVICE_OPTIONS = BindingKey.build<IServiceAuthOptions>({
    key: '@app/authenticate/service-options',
  });

  static readonly SERVICE_CERTS_PATH = BindingKey.build<string>({
    key: '@app/authenticate/service-certs-path',
  });
}
