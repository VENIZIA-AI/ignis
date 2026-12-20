import {
  HTTP,
  type ISize,
  SizeMultipliers,
  SizeUnits,
  type TValueOrPromise,
} from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import {
  AuthenticateBindingKeys,
  type IJWTIssueClaims,
  type IJWTTokenPayload,
  inject,
  type TBindingKeyValue,
  type TGetTokenExpiresFn,
} from '@venizia/ignis-kernel';
import { type Env } from 'hono';
import { JoseLoader } from '../jose-loader/index.ts';
import { AbstractBearerTokenService } from './abstract.service.ts';

/** Symmetric JWT (JWS) token service with optional AES-encrypted payloads. */
export class JWSTokenService<E extends Env = Env> extends AbstractBearerTokenService<E> {
  /** The shortest `jwtSecret` accepted, in bytes: an HMAC key is as strong as it is long, and 32 bytes is the size of a SHA-256 output. */
  private static readonly MIN_SECRET_SIZE: ISize = { value: 32, unit: SizeUnits.BYTE };

  protected jwtSecret: Uint8Array;

  /**
   * Refuses a `jwtSecret` shorter than `MIN_SECRET_SIZE` (counted in UTF-8 bytes, not
   * characters), saying how to make one. The secret is never echoed. The component calls it at boot and the
   * service when it is built.
   */
  static assertSecretStrength(opts: { scope: string; secret: string }): void {
    const bytes = new TextEncoder().encode(opts.secret).length;
    const minBytes = SizeMultipliers.requireBytes({
      size: JWSTokenService.MIN_SECRET_SIZE,
      name: 'JWSTokenService.MIN_SECRET_SIZE',
    });

    if (bytes >= minBytes) {
      return;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: `[${opts.scope}] jwtSecret is too short: ${bytes} bytes, at least ${minBytes} are required | Generate one with: openssl rand -base64 48`,
    });
  }

  constructor(
    @inject({ key: AuthenticateBindingKeys.JWS_OPTIONS })
    protected options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWS_OPTIONS>,
  ) {
    super({ scope: JWSTokenService.name });

    const { aesAlgorithm, jwtSecret, applicationSecret, getTokenExpiresFn } = options ?? {};

    if (!jwtSecret) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[JWSTokenService] Invalid jwtSecret',
      });
    }

    if (!getTokenExpiresFn) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[JWSTokenService] Invalid getTokenExpiresFn',
      });
    }

    this.configureClaims({
      options,
      pinnedAlgorithms: [options.headerAlgorithm ?? 'HS256'],
    });
    JWSTokenService.assertSecretStrength({ scope: JWSTokenService.name, secret: jwtSecret });

    this.configurePayloadEncryption({
      aesAlgorithm,
      applicationSecret,
      fieldCodecs: options.fieldCodecs,
    });
    this.jwtSecret = new TextEncoder().encode(this.options.jwtSecret);
  }

  protected override async doVerify(token: string): Promise<IJWTTokenPayload> {
    const { jwtVerify } = await JoseLoader.load();
    const decodedToken = await jwtVerify<IJWTTokenPayload>(
      token,
      this.jwtSecret,
      this.verifyOptions!,
    );

    return this.decryptPayload({ result: decodedToken });
  }

  override async getSigner(opts: {
    payload: IJWTTokenPayload;
    getTokenExpiresFn: TGetTokenExpiresFn;
    claims?: IJWTIssueClaims;
  }) {
    const { SignJWT } = await JoseLoader.load();
    const now = Math.floor(Date.now() / 1000);
    const [expiresIn, encryptedPayload] = await Promise.all([
      opts.getTokenExpiresFn(),
      this.encryptPayload(opts.payload),
    ]);

    const signer = new SignJWT(Object.assign({}, encryptedPayload))
      .setProtectedHeader({ alg: this.options.headerAlgorithm ?? 'HS256' })
      .setIssuedAt()
      .setExpirationTime(now + expiresIn)
      .setNotBefore(now);

    return this.applySignClaims({ signer, payload: encryptedPayload, claims: opts.claims });
  }

  protected override getSigningKey(): TValueOrPromise<Uint8Array> {
    if (!this.jwtSecret) {
      throw getError({ message: '[getSigningKey] Invalid jwtSecret!' });
    }

    return this.jwtSecret;
  }

  protected override getDefaultTokenExpiresFn(): TGetTokenExpiresFn {
    return this.options.getTokenExpiresFn;
  }
}
