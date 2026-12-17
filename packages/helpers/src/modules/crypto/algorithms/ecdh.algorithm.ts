import { getError } from '@/modules/error';
import { AbstractCryptoAlgorithm } from './abstract.algorithm';

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;
const CIPHER = 'AES-GCM' as const;
const KEY_BITS = 256;
const IV_BYTES = 12;
const DEFAULT_HKDF_INFO = 'ignis-ecdh-p256-aes-256-gcm-v1';
const SALT_BYTES = 32;
const TAG_BITS = 128;
const BASE64_CHUNK = 0x8000;

/** The algorithm name of `ECDH`. */
export type ECDHAlgorithmType = 'ecdh-p256';

/** An `ECDH` ciphertext: `iv` and `ct` (ciphertext) are both base64 strings. */
export interface IECDHEncryptedPayload {
  iv: string;
  ct: string;
}

/** AES-GCM options for `ECDH` `encrypt` and `decrypt`. `additionalData` is authenticated but not encrypted; `decrypt` must receive the same string or it fails. An empty string is ignored. */
export interface IECDHExtraOptions {
  additionalData?: string;
}

/**
 * ECDH P-256 key exchange with HKDF-derived AES-256-GCM session encryption. It runs in a browser or a Worker as
 * well as on the server: `crypto.subtle`, `btoa` and `atob` only, no `Buffer` and no `node:*`, so it rides
 * `@venizia/ignis-helpers/core`. Server and client both use this class and speak one wire format.
 */
export class ECDH extends AbstractCryptoAlgorithm<
  ECDHAlgorithmType,
  string,
  IECDHEncryptedPayload,
  CryptoKey,
  Promise<IECDHEncryptedPayload>,
  Promise<string>,
  IECDHExtraOptions
> {
  private static readonly encoder = new TextEncoder();
  private static readonly decoder = new TextDecoder();
  private readonly hkdfInfo: Uint8Array<ArrayBuffer>;

  constructor(opts?: { algorithm: ECDHAlgorithmType; hkdfInfo?: string }) {
    super({
      scope: ECDH.name,
      identifier: 'ecdh-p256',
    });

    this.algorithm = 'ecdh-p256';
    this.hkdfInfo = ECDH.encoder.encode(opts?.hkdfInfo ?? DEFAULT_HKDF_INFO);
  }

  static withAlgorithm(opts?: { algorithm: ECDHAlgorithmType; hkdfInfo?: string }) {
    return new ECDH(opts);
  }

  async generateKeyPair(): Promise<{ keyPair: CryptoKeyPair; publicKeyB64: string }> {
    const keyPair = await crypto.subtle.generateKey(CURVE, false, ['deriveBits']);
    const raw = await crypto.subtle.exportKey('raw', keyPair.publicKey);

    return { keyPair, publicKeyB64: ECDH.toBase64(raw) };
  }

  async importPublicKey(opts: { rawKeyB64: string }): Promise<CryptoKey> {
    return crypto.subtle.importKey('raw', ECDH.fromBase64(opts.rawKeyB64), CURVE, false, []);
  }

  async deriveAESKey(opts: {
    privateKey: CryptoKey;
    peerPublicKey: CryptoKey;
    salt?: string;
  }): Promise<{ key: CryptoKey; salt: string }> {
    const { privateKey, peerPublicKey, salt: saltB64 } = opts;

    const salt = saltB64
      ? new Uint8Array(ECDH.fromBase64(saltB64))
      : crypto.getRandomValues(new Uint8Array(SALT_BYTES));

    const sharedBits = await crypto.subtle.deriveBits(
      { name: 'ECDH', public: peerPublicKey },
      privateKey,
      KEY_BITS,
    );

    const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);

    const key = await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt,
        info: this.hkdfInfo,
      },
      hkdfKey,
      { name: CIPHER, length: KEY_BITS },
      false,
      ['encrypt', 'decrypt'],
    );

    return { key, salt: ECDH.toBase64(salt) };
  }

  encrypt(opts: {
    message: string;
    secret: CryptoKey;
    opts?: IECDHExtraOptions;
  }): Promise<IECDHEncryptedPayload> {
    const { message, secret: key, opts: extra } = opts;
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

    return crypto.subtle
      .encrypt(
        {
          name: CIPHER,
          iv,
          tagLength: TAG_BITS,
          ...(extra?.additionalData && {
            additionalData: ECDH.encoder.encode(extra.additionalData),
          }),
        },
        key,
        ECDH.encoder.encode(message),
      )
      .then((ct) => {
        return { iv: ECDH.toBase64(iv), ct: ECDH.toBase64(ct) };
      });
  }

  decrypt(opts: {
    message: IECDHEncryptedPayload;
    secret: CryptoKey;
    opts?: IECDHExtraOptions;
  }): Promise<string> {
    return new Promise<string>((resolve) => {
      const { message: payload, secret: key, opts: extra } = opts;

      resolve(
        crypto.subtle
          .decrypt(
            {
              name: CIPHER,
              iv: new Uint8Array(ECDH.fromBase64(payload.iv)),
              tagLength: TAG_BITS,
              ...(extra?.additionalData && {
                additionalData: ECDH.encoder.encode(extra.additionalData),
              }),
            },
            key,
            ECDH.fromBase64(payload.ct),
          )
          .then((decrypted) => {
            return ECDH.decoder.decode(decrypted);
          }),
      );
    });
  }

  private static toBase64(data: ArrayBuffer | Uint8Array): string {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    let binary = '';

    for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
    }

    return btoa(binary);
  }

  private static fromBase64(base64: string): ArrayBuffer {
    if (!base64.length || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) {
      throw getError({ message: '[ECDH.fromBase64] Invalid base64 input' });
    }

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    return bytes.buffer;
  }
}
