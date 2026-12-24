---
title: Crypto
description: AES symmetric encryption, RSA asymmetric encryption, ECDH key exchange, Hash digests and HMACs, and CredentialHash passwords
difficulty: intermediate
---

# Crypto

How do you seal sensitive fields at rest, verify webhooks, exchange session keys with a browser, and store user passwords without misconfiguring raw cipher primitives?

Think of these helpers as pre-built locks instead of loose tumblers. One seals data with a shared key and detects tampering, another checks a signature in constant time, and a third slows down password guessing on purpose. Hand-rolling raw cipher calls risks IV reuse, truncated keys, timing leaks from `===`, and fast hashes used on passwords.

Backend services import these classes from `@venizia/ignis-helpers`. `ECDH` also ships in `@venizia/ignis-helpers/core` so browsers and servers share one wire format without Node builtins.

## Choosing a helper

| Class | Secret type | Async | Best for |
|---|---|---|---|
| `AES` | `string` or `IAESKeyringEntry[]` | Yes | Data at rest, bulk encryption, key rotation |
| `RSA` | `string` (base64 DER key) | Yes | Public-key encryption of small payloads |
| `ECDH` | `CryptoKey` | Yes | Ephemeral session keys with forward secrecy |
| `Hash` | `string` or `Uint8Array` (HMAC only) | No | Digests, keyed HMACs, constant-time checks |
| `CredentialHash` | None | Yes | User passwords (requires Bun `>=1.5`) |

## Symmetric encryption with AES

Create an instance with `AES.withAlgorithm(algorithm)` and `await` `encrypt` and `decrypt`. Use `AESAlgorithms.AES_256_GCM` for new code because it adds a 16-byte authentication tag that catches tampering; `AESAlgorithms.AES_256_CBC` has no tamper detection.

```typescript
import { AES, AESAlgorithms, AppEnvs } from '@venizia/ignis-helpers';

const aes = AES.withAlgorithm(AESAlgorithms.AES_256_GCM);
const secret = AppEnvs.getRequired('APP_ENV_ENCRYPTION_SECRET');
const kdfSalt = AppEnvs.getRequired('APP_ENV_KDF_SALT');

const encrypted = await aes.encrypt({
  message: 'Sensitive record payload',
  secret,
  opts: { kdfSalt },
});

const decrypted = await aes.decrypt({
  message: encrypted,
  secret,
  opts: { kdfSalt },
});
```

> [!WARNING] Default KDF salt is public and shared
> Omitting `kdfSalt` derives the key with `'ignis-kdf-salt-v1'`, which is identical across every deployment. Pass your own `kdfSalt` (at least 16 UTF-8 bytes) for per-deployment isolation, and pass the exact same `kdfSalt` and `kdfIterations` on decrypt.

Every `encrypt` call generates a fresh random 16-byte IV. `AES` and `RSA` never return the input on failure and reject the removed `doThrow` option (`AES` also rejects the removed `iv` option; `RSA` ignores `iv`). Only `AES-256-GCM` guarantees wrong-key and tamper errors; `AES-256-CBC` can decrypt to silent garbage with the wrong key.

`encryptFile({ absolutePath, secret })` and `decryptFile({ absolutePath, secret })` read UTF-8 files synchronously, return `''` on an empty path, and use only the default KDF salt and iteration count. Read the file yourself and call `encrypt` or `decrypt` when you need a custom `kdfSalt`.

### Rotating keys with a keyring

Pass an `IAESKeyringEntry[]` array as `secret`. `encrypt` uses the first entry and writes its `id` into the envelope; `decrypt` picks the matching `id`. Prepend new keys and keep retired ones until old rows are re-encrypted.

```typescript
import { AES, AESAlgorithms, AppEnvs } from '@venizia/ignis-helpers';

const aes = AES.withAlgorithm(AESAlgorithms.AES_256_GCM);
const kdfSalt = AppEnvs.getRequired('APP_ENV_KDF_SALT');

const keyring = [
  { id: 'v2', secret: AppEnvs.getRequired('APP_ENV_SECRET_V2') },
  { id: 'v1', secret: AppEnvs.getRequired('APP_ENV_SECRET_V1') },
];

const sealed = await aes.encrypt({ message: 'Customer token', secret: keyring, opts: { kdfSalt } });
const opened = await aes.decrypt({ message: sealed, secret: keyring, opts: { kdfSalt } });
```

## Digests, HMACs, and constant-time checks

`Hash` runs synchronous digests and keyed HMACs. Always check webhook signatures and tokens with `verify` or `Hash.equals` instead of `===` so timing differences do not leak prefix bytes.

```typescript
import { AppEnvs, Hash, HashAlgorithms } from '@venizia/ignis-helpers';

const sha256 = Hash.withAlgorithm(HashAlgorithms.SHA256);
const webhookSecret = AppEnvs.getRequired('APP_ENV_WEBHOOK_SECRET');
const payload = '{"event":"order.paid"}';

const checksum = sha256.digest({ message: payload });
const signature = sha256.hmac({ message: payload, secret: webhookSecret });

const isSignatureValid = sha256.verify({
  value: payload,
  secret: webhookSecret,
  expected: signature,
});

const isSameChecksum = Hash.equals({ value: checksum, expected: checksum });
```

> [!WARNING] Never use MD5, SHA1, or Hash for passwords
> `HashAlgorithms.MD5` and `HashAlgorithms.SHA1` are cryptographically weak and exist only for legacy wire-protocol compatibility. Never hash passwords with `Hash`; use `CredentialHash` instead.

## Storing and checking passwords

`CredentialHash` uses `Bun.password` (requires Bun `>=1.5`). `create` writes `argon2id` by default, or `bcrypt` with `algorithm: CredentialAlgorithms.BCRYPT`. `verify` checks both argon2 and bcrypt hashes without forcing a rehash.

```typescript
import { CredentialAlgorithms, CredentialHash } from '@venizia/ignis-helpers';

const hashAndCheck = async (opts: { password: string }) => {
  const argonHash = await CredentialHash.create({ password: opts.password });
  const matches = await CredentialHash.verify({ password: opts.password, hash: argonHash });
  const bcryptHash = await CredentialHash.create({
    password: opts.password,
    algorithm: CredentialAlgorithms.BCRYPT,
  });

  return { argonHash, bcryptHash, matches };
};
```

## Public-key encryption and ECDH

Use `RSA` to seal small payloads (up to 214 bytes with a 2048-bit key) with a base64 DER `SPKI` public key and open them with the `PKCS8` private key.

```typescript
import { RSA } from '@venizia/ignis-helpers';

const rsa = RSA.withAlgorithm();
const { publicKey, privateKey } = await rsa.generateDERKeyPair();

const encrypted = await rsa.encrypt({
  message: 'short-session-token',
  secret: publicKey.toString('base64'),
});
const decrypted = await rsa.decrypt({
  message: encrypted,
  secret: privateKey.toString('base64'),
});
```

For ephemeral AES-256-GCM session keys between a browser (`@venizia/ignis-helpers/core`) and a server, see [ECDH Key Exchange](/extensions/helpers/crypto/reference#ecdh-key-exchange).

## See also

- [Crypto Reference](/extensions/helpers/crypto/reference) - full API tables, ECDH flow, bcrypt 72-byte rules, and errors
- [Authentication Component](/extensions/components/authentication/) - JWT and password verification
- [Security Guidelines](/best-practices/security-guidelines) - application cryptographic practices
