import { HTTP, type TNullable, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { getError, Parser } from '@venizia/ignis-helpers/core';
import {
  AuthenticateBindingKeys,
  type IJWKSIssuerOptions,
  type IJWTIssueClaims,
  type IJWTTokenPayload,
  inject,
  JWKSKeyDrivers,
  JWKSKeyFormats,
  type TBindingKeyValue,
  type TGetTokenExpiresFn,
} from '@venizia/ignis-kernel';
import { type Env } from 'hono';
import type { CryptoKey, JWK } from 'jose';
import { readFile } from 'node:fs/promises';
import { JoseLoader } from '../../jose-loader/index.ts';
import { AbstractJWKSTokenService } from './abstract.service.ts';

/** Signs tokens with a private key loaded from `IJWKSIssuerOptions` and exposes the matching public keys as a JWKS via `getJWKSAsync()`. */
export class JWKSIssuerTokenService<E extends Env = Env> extends AbstractJWKSTokenService<E> {
  protected privateKey: TNullable<CryptoKey | Uint8Array> = null;
  protected publicKey: TNullable<CryptoKey | Uint8Array> = null;
  protected jwks: { keys: JWK[] } | null = null;

  constructor(
    @inject({ key: AuthenticateBindingKeys.JWKS_ISSUER_OPTIONS })
    protected options: TBindingKeyValue<typeof AuthenticateBindingKeys.JWKS_ISSUER_OPTIONS>,
  ) {
    super({ scope: JWKSIssuerTokenService.name });

    this.configureClaims({ options: this.options, pinnedAlgorithms: [this.options.algorithm] });
    this.configurePayloadEncryption({
      aesAlgorithm: this.options.aesAlgorithm,
      applicationSecret: this.options.applicationSecret,
      fieldCodecs: this.options.fieldCodecs,
    });
  }

  protected override async initialize(): Promise<void> {
    const { keys, algorithm } = this.options;

    const raw = await this.resolveKeyContent({ keys });
    const built = await this.parseKeyMaterial({ raw, algorithm, keys });

    this.privateKey = built.priv;
    this.publicKey = built.pub;

    const { exportJWK } = await JoseLoader.load();
    const publicJWK = await exportJWK(this.publicKey!);

    // Belt and braces. `assertPublicJWK` already refused a private JWK on the way IN, but this is
    // the exact object an unauthenticated `/certs` serves - the last place to notice a signing key
    // about to be published, whatever route the material took to get here.
    this.assertPublicJWK({ jwk: publicJWK });

    publicJWK.kid = this.options.kid;
    publicJWK.alg = algorithm;
    publicJWK.use = 'sig';

    this.jwks = { keys: [publicJWK] };

    this.initialized = true;

    this.logger
      .for(this.initialize.name)
      .info(
        'JWKS issuer initialized | driver: %s | format: %s | kid: %s',
        keys.driver,
        keys.format,
        this.options.kid,
      );
  }

  protected async resolveKeyContent(opts: { keys: IJWKSIssuerOptions['keys'] }) {
    const { keys } = opts;

    switch (keys.driver) {
      case JWKSKeyDrivers.FILE: {
        const [priv, pub] = await Promise.all([
          readFile(keys.private, 'utf-8'),
          readFile(keys.public, 'utf-8'),
        ]);

        return { priv, pub };
      }
      case JWKSKeyDrivers.TEXT: {
        return {
          priv: keys.private,
          pub: keys.public,
        };
      }
      default: {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          message: `[JWKSIssuerTokenService] Unknown key driver: ${keys.driver}`,
        });
      }
    }
  }

  /**
   * Refuses a JWK carrying private material where a PUBLIC key is expected.
   *
   * The `pem` format cannot reach this state - `importSPKI` rejects a private PEM outright. The
   * `jwk` format can: `importJWK` imports whatever it is handed, and a private JWK marked
   * `"ext": true` yields an EXTRACTABLE key, so `exportJWK` then carries `d` straight into the
   * document `/certs` serves without authentication. Measured on jose 6.2.3: with `ext: true` the
   * round trip returns `d`; without it, export throws. So the only thing standing between a
   * mis-pasted key and a published signing key was an optional flag on attacker-irrelevant input.
   *
   * Named members, not a blanket scan: `d` covers EC/OKP and RSA's private exponent, and the CRT
   * members are the rest of an RSA private key.
   */
  protected assertPublicJWK(opts: { jwk: JWK }): void {
    const PRIVATE_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k'] as const;

    const present = PRIVATE_MEMBERS.filter((member) => {
      return opts.jwk[member] !== undefined;
    });

    if (present.length === 0) {
      return;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: `[JWKSIssuerTokenService] The public key material carries PRIVATE members (${present.join(', ')}) | this key would be published at the JWKS endpoint | pass the public half in keys.public`,
    });
  }

  protected async parseKeyMaterial(opts: {
    raw: { priv: string; pub: string };
    algorithm: IJWKSIssuerOptions['algorithm'];
    keys: IJWKSIssuerOptions['keys'];
  }) {
    const { raw, algorithm, keys } = opts;

    if (!raw.priv) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[JWKSIssuerTokenService] Invalid raw.priv key!',
      });
    }

    if (!raw.pub) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[JWKSIssuerTokenService] Invalid raw.pub key!',
      });
    }

    const { importJWK, importPKCS8, importSPKI } = await JoseLoader.load();

    switch (keys.format) {
      case JWKSKeyFormats.PEM: {
        const [priv, pub] = await Promise.all([
          importPKCS8(raw.priv, algorithm),
          importSPKI(raw.pub, algorithm),
        ]);

        return { priv, pub };
      }
      case JWKSKeyFormats.JWK: {
        try {
          const parsed = {
            priv: this.parseJWK({ json: raw.priv }),
            pub: this.parseJWK({ json: raw.pub }),
          };

          this.assertPublicJWK({ jwk: parsed.pub });

          const [priv, pub] = await Promise.all([
            importJWK(parsed.priv, algorithm),
            importJWK(parsed.pub, algorithm),
          ]);

          return { priv, pub };
        } catch (error) {
          this.logger
            .for(this.parseKeyMaterial.name)
            .error('Invalid JWK key material | Error: %s', error);
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: '[JWKSIssuerTokenService] Invalid JWK key material',
          });
        }
      }
      default: {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          message: `[JWKSIssuerTokenService] Unknown key format: ${keys.format}`,
        });
      }
    }
  }

  private parseJWK(opts: { json: string }): Record<string, unknown> {
    const key: unknown = JSON.parse(opts.json);

    if (!Parser.isPlainRecord(key)) {
      throw getError({ message: '[JWKSIssuerTokenService] A JWK must be a JSON object' });
    }

    return key;
  }

  protected override async doVerify(token: string): Promise<IJWTTokenPayload> {
    await this.ensureInitialized();
    const { jwtVerify } = await JoseLoader.load();
    const result = await jwtVerify<IJWTTokenPayload>(token, this.publicKey!, this.verifyOptions!);

    return this.decryptPayload({ result });
  }

  override async getSigner(opts: {
    payload: IJWTTokenPayload;
    getTokenExpiresFn: TGetTokenExpiresFn;
    claims?: IJWTIssueClaims;
  }) {
    await this.ensureInitialized();
    const { SignJWT } = await JoseLoader.load();

    const now = Math.floor(Date.now() / 1000);
    const [expiresIn, encryptedPayload] = await Promise.all([
      opts.getTokenExpiresFn(),
      this.encryptPayload(opts.payload),
    ]);

    const signer = new SignJWT({ ...encryptedPayload })
      .setProtectedHeader({ alg: this.options.algorithm, kid: this.options.kid })
      .setIssuedAt()
      .setExpirationTime(now + expiresIn)
      .setNotBefore(now);

    return this.applySignClaims({ signer, payload: encryptedPayload, claims: opts.claims });
  }

  protected override getSigningKey(): TValueOrPromise<Uint8Array | CryptoKey> {
    if (!this.privateKey) {
      throw getError({ message: '[getSigningKey] Invalid privateKey!' });
    }

    return this.privateKey;
  }

  protected override getDefaultTokenExpiresFn(): TGetTokenExpiresFn {
    return this.options.getTokenExpiresFn;
  }

  getJWKS(): { keys: JWK[] } {
    if (!this.jwks) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[JWKSIssuerTokenService] JWKS not initialized yet. Call getJWKSAsync() instead.',
      });
    }

    return this.jwks;
  }

  async getJWKSAsync(): Promise<{ keys: JWK[] }> {
    await this.ensureInitialized();

    return this.jwks!;
  }
}
