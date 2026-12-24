---
title: Crypto Reference
description: API reference for AES, RSA, ECDH, Hash, CredentialHash, key derivation, constants, and errors
difficulty: intermediate
---

# Crypto Reference

API reference for the cryptographic helpers in `@venizia/ignis-helpers`. For guided examples, see the [Crypto overview](/extensions/helpers/crypto/).

## Package entry points

- **Server (`@venizia/ignis-helpers`):** exports `AES`, `AESAlgorithms`, `RSA`, `ECDH`, `Hash`, `HashAlgorithms`, `HashOutputEncodings`, `CredentialHash`, `CredentialAlgorithms`, `AbstractCryptoAlgorithm`, `BaseCryptoAlgorithm`, all crypto constants, and their types (`AESAlgorithmType`, `TAESSecret`, `IAESKeyringEntry`, `RSAAlgorithmType`, `ECDHAlgorithmType`, `IECDHEncryptedPayload`, `IECDHExtraOptions`, `ICryptoAlgorithm`, `THashAlgorithm`, `THashOutputEncoding`, `TCredentialAlgorithm`).
- **Browser and Worker (`@venizia/ignis-helpers/core`):** exports `ECDH`, `AbstractCryptoAlgorithm`, `AESAlgorithms`, and their types with no `node:*` imports or `Buffer`.

`IAESOptions`, `IRSAExtraOptions`, and `IHashExtraOptions` are not exported; write options inline or derive them via `NonNullable<Parameters<AES['encrypt']>[0]['opts']>`.

## Key derivation (`BaseCryptoAlgorithm`)

`ECDH` extends `AbstractCryptoAlgorithm` (Web Crypto `CryptoKey`, no string KDF). `AES` and `RSA` extend `BaseCryptoAlgorithm`, which adds:

| Member | Signature | Behavior |
|---|---|---|
| `validateAlgorithmName` | `(opts: { algorithm: AlgorithmType }) => void` | Throws if `algorithm` is empty or falsy |
| `normalizeSecretKey` | `(opts: { secret: string; length: number; kdfSalt?: string; kdfIterations?: number }) => Promise<Buffer>` | Derives `length` bytes with PBKDF2-SHA256 via `crypto.subtle`; never pads or truncates |
| `getAlgorithmKeySize` | `() => number` | Parses bit size from `this.algorithm` (defaults to `DEFAULT_CIPHER_BITS`) and returns bytes (`32` for `'aes-256-gcm'`) |

| `normalizeSecretKey` option | Type | Default | Constraint |
|---|---|---|---|
| `secret` | `string` | required | Raw secret input |
| `length` | `number` | required | Output byte length |
| `kdfSalt` | `string` | `'ignis-kdf-salt-v1'` | Minimum 16 UTF-8 bytes or throws |
| `kdfIterations` | `number` | `100000` | Integer `1` to `2147483647` (`2^31 - 1`) |

Derived keys are cached in a 64-entry LRU keyed by HMAC-SHA256 under a random 32-byte per-process key. Concurrent identical calls share one promise, and failed derivations are evicted. Never change `kdfSalt` or `kdfIterations` for stored ciphertexts without migrating them.

## AES

Construct with `AES.withAlgorithm(algorithm)` or `new AES({ algorithm })`. Modes: `AESAlgorithms.AES_256_GCM` (`'aes-256-gcm'`, authenticated 16-byte tag) and `AESAlgorithms.AES_256_CBC` (`'aes-256-cbc'`, PKCS#7, no tamper detection).

| Method | Signature | Notes |
|---|---|---|
| `encrypt` | `(opts: { message: string; secret: TAESSecret; opts?: IAESOptions }) => Promise<string>` | Derives 32-byte key, generates 16-byte IV, returns versioned envelope |
| `decrypt` | `(opts: { message: string; secret: TAESSecret; opts?: IAESOptions }) => Promise<string>` | Verifies version `0x01` and tag (GCM), returns plaintext |
| `encryptFile` | `(opts: { absolutePath: string; secret: TAESSecret }) => Promise<string>` | Sync UTF-8 read, default options; returns `''` if `absolutePath` is empty |
| `decryptFile` | `(opts: { absolutePath: string; secret: TAESSecret }) => Promise<string>` | Sync UTF-8 read, default options; returns `''` if `absolutePath` is empty |

| `opts.opts` option | Type | Default (`encrypt`) | Default (`decrypt`) | Description |
|---|---|---|---|---|
| `inputEncoding` | `BufferEncoding` | `'utf-8'` | `'base64'` | Input string encoding |
| `outputEncoding` | `BufferEncoding` | `'base64'` | `'utf-8'` | Output string encoding |
| `kdfSalt` | `string` | `'ignis-kdf-salt-v1'` | `'ignis-kdf-salt-v1'` | PBKDF2 salt (>= 16 UTF-8 bytes); must match on both sides |
| `kdfIterations` | `number` | `100000` | `100000` | PBKDF2 iterations (`1` to `2^31 - 1`); must match on both sides |

**Invariants:**

- **Envelope:** `[version(1)=0x01][idLen(1)][id(idLen)][iv(16)][authTag(16, GCM only)][ciphertext]`. Key `id` max 255 UTF-8 bytes (`'0'` for a bare string).
- **Removed options:** Passing `iv` or `doThrow` throws. Every `encrypt` draws a random 16-byte IV from `crypto.getRandomValues`.
- **Keyring:** `IAESKeyringEntry[]` encrypts with entry `0` and decrypts by header `id`; throws on empty keyring, unknown `id`, or empty matched `secret`.
- **Mode and KDF mismatch:** Under `aes-256-gcm`, a mode or KDF mismatch throws. Under `aes-256-cbc`, reading GCM output or using other KDF settings usually throws a padding error, but can return garbage.
- **Shared memory:** The internal Web Crypto engine refuses `Uint8Array` views backed by `SharedArrayBuffer` (including cross-realm instances).

## RSA

Construct with `RSA.withAlgorithm()` (always `'rsa'`). Uses RSA-OAEP with SHA-1 (label hash and MGF1) and public exponent `65537`. Max plaintext size is `modulusBytes - 42` (214 bytes for 2048-bit keys). Passing `doThrow` throws.

| Method | Signature | Description |
|---|---|---|
| `generateDERKeyPair` | `(opts?: { modulus: number }) => Promise<{ publicKey: Buffer; privateKey: Buffer }>` | Exports DER `SPKI` public and `PKCS8` private keys |
| `encrypt` | `(opts: { message: string; secret: string; opts?: IRSAExtraOptions }) => Promise<string>` | Encrypts with DER `SPKI` public key |
| `decrypt` | `(opts: { message: string; secret: string; opts?: IRSAExtraOptions }) => Promise<string>` | Decrypts with DER `PKCS8` private key |

| Option | Type | Default | Applies to |
|---|---|---|---|
| `modulus` | `number` | `2048` | `generateDERKeyPair`; throws below `2048` |
| `inputEncoding.key` | `BufferEncoding` | `'base64'` | `encrypt` and `decrypt` |
| `inputEncoding.message` | `BufferEncoding` | `'utf-8'` (`encrypt`) / `'base64'` (`decrypt`) | `encrypt` and `decrypt` |
| `outputEncoding` | `BufferEncoding` | `'base64'` (`encrypt`) / `'utf-8'` (`decrypt`) | `encrypt` and `decrypt` |

## ECDH Key Exchange

P-256 ECDH key agreement + HKDF-SHA256 + AES-256-GCM over `crypto.subtle`, `btoa`, and `atob`. Available from `@venizia/ignis-helpers/core` and `@venizia/ignis-helpers`.

| `ECDH.withAlgorithm` option | Type | Default | Description |
|---|---|---|---|
| `algorithm` | `'ecdh-p256'` | `'ecdh-p256'` | **Accepted and ignored:** required by the type if passing an options object, but P-256 is always used |
| `hkdfInfo` | `string` | `'ignis-ecdh-p256-aes-256-gcm-v1'` | UTF-8 HKDF context string; both peers must match |

| Method | Signature | Description |
|---|---|---|
| `generateKeyPair` | `() => Promise<{ keyPair: CryptoKeyPair; publicKeyB64: string }>` | Non-extractable P-256 key pair (`deriveBits` only) + 65-byte base64 public key |
| `importPublicKey` | `(opts: { rawKeyB64: string }) => Promise<CryptoKey>` | Imports peer's base64 raw public key |
| `deriveAESKey` | `(opts: { privateKey: CryptoKey; peerPublicKey: CryptoKey; salt?: string }) => Promise<{ key: CryptoKey; salt: string }>` | Derives non-extractable AES-256-GCM `CryptoKey`; omits `salt` to generate a random 32-byte base64 salt (initiator sends returned `salt` to responder) |
| `encrypt` | `(opts: { message: string; secret: CryptoKey; opts?: IECDHExtraOptions }) => Promise<IECDHEncryptedPayload>` | Random 12-byte IV, 128-bit GCM tag; returns `{ iv, ct }` (base64) |
| `decrypt` | `(opts: { message: IECDHEncryptedPayload; secret: CryptoKey; opts?: IECDHExtraOptions }) => Promise<string>` | Verifies 128-bit GCM tag and decrypts UTF-8 text |

| `deriveAESKey` / `encrypt` / `decrypt` option | Type | Default | Description |
|---|---|---|---|
| `privateKey` | `CryptoKey` | required | Caller's private key (`deriveAESKey`) |
| `peerPublicKey` | `CryptoKey` | required | Peer's public key (`deriveAESKey`) |
| `salt` | `string` | random 32-byte base64 | Shared HKDF salt (`deriveAESKey`) |
| `additionalData` | `string` | omitted | Authenticated AAD (`encrypt`/`decrypt`); must match exactly; empty string `''` is silently ignored |

```typescript
import { ECDH } from '@venizia/ignis-helpers/core';

const ecdh = ECDH.withAlgorithm();
const alice = await ecdh.generateKeyPair();
const bob = await ecdh.generateKeyPair();

const bobPub = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
const alicePub = await ecdh.importPublicKey({ rawKeyB64: alice.publicKeyB64 });

const { key: aliceKey, salt } = await ecdh.deriveAESKey({
  privateKey: alice.keyPair.privateKey,
  peerPublicKey: bobPub,
});
const { key: bobKey } = await ecdh.deriveAESKey({
  privateKey: bob.keyPair.privateKey,
  peerPublicKey: alicePub,
  salt,
});

const context = 'session:42';
const encrypted = await ecdh.encrypt({
  message: 'Hello Bob',
  secret: aliceKey,
  opts: { additionalData: context },
});
const decrypted = await ecdh.decrypt({
  message: encrypted,
  secret: bobKey,
  opts: { additionalData: context },
});
```

## Hash

`Hash` extends `BaseHelper` (no `decrypt`). `Hash.withAlgorithm(algorithm)` memoizes one instance per algorithm. `THashInput` is `string | Uint8Array`; strings are UTF-8 encoded, and binary and string keys with identical UTF-8 bytes produce identical HMACs.

| Method | Signature | Description |
|---|---|---|
| `Hash.withAlgorithm` | `(algorithm: THashAlgorithm) => Hash` | Memoized instance; throws on empty or unknown algorithm |
| `digest` | `(opts: { message: THashInput \| ReadonlyArray<THashInput>; opts?: IHashExtraOptions }) => string` | Plain digest; arrays hash each part in order as one message |
| `hmac` | `(opts: { message: THashInput; secret: THashInput; opts?: IHashExtraOptions }) => string` | Keyed HMAC; throws when `secret.length === 0` |
| `verify` | `(opts: { value: THashInput; expected: string; secret?: THashInput; opts?: IHashExtraOptions }) => boolean` | Computes `digest` (when `secret` is `undefined`) or `hmac` and checks via `Hash.equals` |
| `Hash.equals` | `(opts: { value: string; expected: string }) => boolean` | Constant-time UTF-8 byte comparison via `crypto.timingSafeEqual` |

| Option (`opts.opts`) | Type | Default | Values |
|---|---|---|---|
| `outputEncoding` | `THashOutputEncoding` | `'hex'` | `HashOutputEncodings.HEX`, `BASE64`, `BASE64URL` |

`HashAlgorithms` values: `MD5` (`'md5'`), `SHA1` (`'sha1'`), `SHA256` (`'sha256'`), `SHA384` (`'sha384'`), `SHA512` (`'sha512'`).

`Hash.equals` returns `false` (never throws) on non-strings, differing byte lengths, or differing bytes, and returns `true` for two empty strings. Comparison is exact text (uppercase hex does not equal lowercase; unpadded or URL-safe base64 does not equal standard base64). `verify` with `secret: ''` throws rather than degrading to a plain digest.

## CredentialHash

Static password helper over `Bun.password` (requires Bun `>=1.5`; throws status `500` on other runtimes).

| Method | Signature | Description |
|---|---|---|
| `CredentialHash.create` | `(opts: { password: string; algorithm?: TCredentialAlgorithm; cost?: number }) => Promise<string>` | Hashes `password` with `argon2id` or `bcrypt` |
| `CredentialHash.verify` | `(opts: { password: string; hash: string }) => Promise<boolean>` | Verifies `password` against an argon2 or bcrypt hash |

| `create` option | Type | Default | Constraints |
|---|---|---|---|
| `password` | `string` | required | Non-empty string or throws |
| `algorithm` | `TCredentialAlgorithm` | `'argon2id'` | `CredentialAlgorithms.ARGON2ID` or `CredentialAlgorithms.BCRYPT` |
| `cost` | `number` | `10` (bcrypt) | Integer `4` to `31`; throws if passed with `argon2id` |

- `verify` returns `false` for empty or non-string `password` or `hash`, and throws status `500` if `hash` is not a valid password hash.
- **72-byte bcrypt rule:** `Bun.password` hashes full passwords, whereas legacy `bcrypt` libraries truncate at 72 UTF-8 bytes. For `$2a$`/`$2b$`/`$2y$` hashes where a >72-byte password fails the first check, `verify` retries with the first 72 bytes so legacy hashes still verify (a hash of an exact 72-byte password therefore also accepts longer inputs with the same 72-byte prefix). A bcrypt hash created by `CredentialHash.create` for a >72-byte password is verified only by Bun, not by the `bcrypt` package.

## Constants

| Constant | Value | Constant | Value |
|---|---|---|---|
| `DEFAULT_CIPHER_BITS` | `256` | `MINIMUM_KDF_SALT_BYTES` | `16` |
| `DEFAULT_KDF_SALT` | `'ignis-kdf-salt-v1'` | `MINIMUM_RSA_MODULUS_BITS` | `2048` |
| `DEFAULT_KDF_ITERATIONS` | `100000` | `DEFAULT_HASH_OUTPUT_ENCODING` | `'hex'` |
| `DEFAULT_KDF_DIGEST` | `'sha256'` | `DEFAULT_CREDENTIAL_ALGORITHM` | `'argon2id'` |

## Troubleshooting

| Error or symptom | Cause | Fix |
|---|---|---|
| `[validateAlgorithmName] Invalid algorithm name` | Empty or undefined `algorithm` | Pass `AESAlgorithms.AES_256_GCM`, or call `RSA.withAlgorithm()` / `ECDH.withAlgorithm()` with no argument |
| `The doThrow option was removed` / `The iv option was removed` | Removed option passed in `opts.opts` | Remove it; catch errors in `try`/`catch` and let `AES` generate IVs |
| `[BaseCryptoAlgorithm][validateKdfSalt] kdfSalt must be at least 16 bytes` | `kdfSalt` shorter than 16 UTF-8 bytes | Supply at least 16 UTF-8 bytes |
| `[AES][decrypt] Unsupported ciphertext version` | Input is not a `0x01` envelope or wrong `inputEncoding` | Match `inputEncoding` to encrypt's `outputEncoding`; re-encrypt legacy data |
| `[AES][resolveDecryptKey] No key in keyring matches ciphertext key id` | Retired key removed while rows still reference its `id` | Keep the retired entry in the keyring until rows are re-encrypted |
| `OperationError` on AES or ECDH decrypt | Wrong key, tampered data, mode/KDF/AAD mismatch, or ECDH responder did not reuse initiator `salt` | Match mode, KDF params, AAD, and share the initiator's `salt` |
| `[ECDH.fromBase64] Invalid base64 input` | Malformed or unpadded base64 | Pass `publicKeyB64`, `salt`, `iv`, and `ct` unmodified |
| `[Hash][hmac] Missing secret for HMAC-...` | Empty `secret` in `hmac` or `verify` | Supply a non-empty secret, or use `digest` / omit `secret` in `verify` |
| `[CredentialHash.verify] Invalid hash` (500) | Stored column is not a password hash | Repair the corrupted credential record |
| `[CredentialHash.create] Invalid cost \| cost applies to bcrypt only` | `cost` passed with `argon2id` | Drop `cost` for `argon2id` or pass `algorithm: CredentialAlgorithms.BCRYPT` |

## See also

- [Crypto overview](/extensions/helpers/crypto/) - guided examples and helper selector
- [Authentication Component](/extensions/components/authentication/) - JWT and password verification
- [Security Guidelines](/best-practices/security-guidelines) - cryptographic best practices
