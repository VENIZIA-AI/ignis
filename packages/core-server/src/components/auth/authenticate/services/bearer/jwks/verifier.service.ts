import {
  DurationMultipliers,
  DurationUnits,
  HTTP,
  type IDuration,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import {
  AuthenticateBindingKeys,
  type IJWTTokenPayload,
  inject,
  type TBindingKeyValue,
  type TGetTokenExpiresFn,
} from '@venizia/ignis-kernel';
import { type Env } from 'hono';
import type { createRemoteJWKSet, SignJWT } from 'jose';
import { JoseLoader } from '../../jose-loader/index.ts';
import { JWKSURLPolicy } from '../../jwks-url-policy/index.ts';
import { AbstractJWKSTokenService } from './abstract.service.ts';

const DEFAULT_CACHE_TTL: IDuration = { value: 12, unit: DurationUnits.HOUR };

const DEFAULT_COOLDOWN: IDuration = { value: 30, unit: DurationUnits.SECOND };

/** Verifies tokens against a remote JWKS fetched from `jwksURL`. The key set is cached for `cacheTTL` (default 12 hours) with a `cooldown` refetch cooldown (default 30 seconds). */
export class JWKSVerifierTokenService<E extends Env = Env> extends AbstractJWKSTokenService<E> {
  protected jwksVerifier: ReturnType<typeof createRemoteJWKSet> | null = null;

  constructor(
    @inject({ key: AuthenticateBindingKeys.JWKS_VERIFIER_OPTIONS })
    protected options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWKS_VERIFIER_OPTIONS>,
  ) {
    super({ scope: JWKSVerifierTokenService.name });
    this.configureClaims({ options: this.options });
    this.configurePayloadEncryption({
      aesAlgorithm: this.options.aesAlgorithm,
      applicationSecret: this.options.applicationSecret,
      fieldCodecs: this.options.fieldCodecs,
    });
  }

  protected override async initialize(): Promise<void> {
    const { createRemoteJWKSet } = await JoseLoader.load();
    const jwksURL = JWKSURLPolicy.assertURL({
      scope: JWKSVerifierTokenService.name,
      label: 'jwksURL',
      url: this.options.jwksURL,
      trusted: this.options.jwks?.trusted,
    });
    this.jwksVerifier = createRemoteJWKSet(jwksURL, {
      cacheMaxAge: DurationMultipliers.requireMilliseconds({
        duration: this.options.cacheTTL ?? DEFAULT_CACHE_TTL,
        name: 'cacheTTL',
      }),
      cooldownDuration: DurationMultipliers.requireMilliseconds({
        duration: this.options.cooldown ?? DEFAULT_COOLDOWN,
        name: 'cooldown',
      }),
    });

    this.initialized = true;

    this.logger
      .for(this.initialize.name)
      .info('JWKS verifier initialized | origin: %s', jwksURL.origin);
  }

  protected override async doVerify(token: string): Promise<IJWTTokenPayload> {
    await this.ensureInitialized();
    const { jwtVerify } = await JoseLoader.load();
    const result = await jwtVerify<IJWTTokenPayload>(
      token,
      this.jwksVerifier!,
      this.verifyOptions!,
    );

    return this.decryptPayload({ result });
  }

  override async getSigner(_opts: {
    payload: IJWTTokenPayload;
    getTokenExpiresFn: TGetTokenExpiresFn;
  }): Promise<SignJWT> {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: '[JWKSVerifierTokenService] Verifier mode cannot sign tokens',
    });
  }

  protected override getSigningKey(): never {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: '[JWKSVerifierTokenService] Verifier mode cannot sign tokens',
    });
  }

  protected override getDefaultTokenExpiresFn(): never {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: '[JWKSVerifierTokenService] Verifier mode has no token expiry',
    });
  }
}
