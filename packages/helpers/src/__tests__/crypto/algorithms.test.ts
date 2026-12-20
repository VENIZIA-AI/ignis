/** Crypto Algorithms Test Suite */

import { AES, ECDH, RSA } from '#src/modules/crypto/algorithms/index';
import type { IECDHEncryptedPayload } from '#src/modules/crypto/algorithms/index';
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import C from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Rejection } from './rejection.ts';

const SECRET_32 = 'abcdefghijklmnopqrstuvwxyz012345'; // exactly 32 chars

const SECRET_SHORT = 'short';

const SECRET_LONG = 'this-secret-is-longer-than-thirty-two-characters-definitely';

describe('Crypto Algorithms', () => {
  describe('BaseCryptoAlgorithm', () => {
    describe('Construction & Validation', () => {
      test('TC-001: should construct with valid algorithm name', () => {
        const aes = AES.withAlgorithm('aes-256-cbc');
        expect(aes).toBeDefined();
        expect(aes.algorithm).toBe('aes-256-cbc');
      });

      test('TC-002: should store algorithm name on instance', () => {
        const aes = AES.withAlgorithm('aes-256-gcm');
        expect(aes.algorithm).toBe('aes-256-gcm');
      });

      test('TC-003: should throw on empty algorithm name', () => {
        expect(() => {
          return new AES({ algorithm: '' as any });
        }).toThrow();
      });
    });

    describe('normalizeSecretKey (PBKDF2)', () => {
      let aes: AES;

      beforeAll(() => {
        aes = AES.withAlgorithm('aes-256-cbc');
      });

      test('TC-004: derives a Buffer of the requested length from a short secret', async () => {
        const result = await aes['normalizeSecretKey']({ secret: 'abc', length: 8 });
        expect(Buffer.isBuffer(result)).toBe(true);
        expect(result.length).toBe(8);
      });

      test('TC-005: derives full length from a long secret (no truncation)', async () => {
        const result = await aes['normalizeSecretKey']({ secret: SECRET_LONG, length: 32 });
        expect(result.length).toBe(32);
      });

      test('TC-006: derivation is deterministic for same secret + length', async () => {
        const a = await aes['normalizeSecretKey']({ secret: SECRET_32, length: 32 });
        const b = await aes['normalizeSecretKey']({ secret: SECRET_32, length: 32 });
        expect(a.equals(b)).toBe(true);
      });

      test('TC-007: different secrets derive different keys', async () => {
        const a = await aes['normalizeSecretKey']({ secret: 'secret-a', length: 32 });
        const b = await aes['normalizeSecretKey']({ secret: 'secret-b', length: 32 });
        expect(a.equals(b)).toBe(false);
      });

      test('TC-008: handles empty secret (still derives requested length)', async () => {
        const result = await aes['normalizeSecretKey']({ secret: '', length: 4 });
        expect(result.length).toBe(4);
      });

      test('TC-008b: derived key is NOT the raw secret bytes (padEnd removed)', async () => {
        const result = await aes['normalizeSecretKey']({ secret: SECRET_32, length: 32 });
        // Legacy padEnd returned the secret verbatim; PBKDF2 must not.
        expect(result.toString('utf-8')).not.toBe(SECRET_32);
      });
    });

    describe('getAlgorithmKeySize', () => {
      test('TC-009: should parse 256-bit key size from aes-256-cbc', () => {
        const aes = AES.withAlgorithm('aes-256-cbc');
        expect(aes['getAlgorithmKeySize']()).toBe(32);
      });

      test('TC-010: should parse 256-bit key size from aes-256-gcm', () => {
        const aes = AES.withAlgorithm('aes-256-gcm');
        expect(aes['getAlgorithmKeySize']()).toBe(32);
      });

      for (const { name, bytes } of [
        { name: 'aes', bytes: 32 },
        { name: 'aes-192-cbc', bytes: 24 },
      ]) {
        test(`${name} is ${bytes} bytes`, () => {
          const aes = AES.withAlgorithm('aes-256-cbc');
          Reflect.set(aes, 'algorithm', name);

          expect(aes['getAlgorithmKeySize']()).toBe(bytes);
        });
      }

      test("a key size that is no number keeps the read's error as the cause", () => {
        const aes = AES.withAlgorithm('aes-256-cbc');
        Reflect.set(aes, 'algorithm', 'chacha20-poly1305');

        expect(() => {
          return aes['getAlgorithmKeySize']();
        }).toThrow(
          expect.objectContaining({
            cause: expect.objectContaining({ message: '[toNumber] "poly1305" is not a number' }),
          }),
        );
      });

      for (const name of ['chacha20-poly1305', 'aes-100-cbc', 'aes-0-cbc', 'aes--cbc']) {
        test(`${name} names no whole number of bytes, and is refused`, () => {
          const aes = AES.withAlgorithm('aes-256-cbc');
          Reflect.set(aes, 'algorithm', name);

          expect(() => {
            return aes['getAlgorithmKeySize']();
          }).toThrow(name);
        });
      }
    });
  });

  describe('AES', () => {
    describe('Factory', () => {
      test('TC-011: withAlgorithm should create aes-256-cbc instance', () => {
        const aes = AES.withAlgorithm('aes-256-cbc');
        expect(aes).toBeInstanceOf(AES);
        expect(aes.algorithm).toBe('aes-256-cbc');
      });

      test('TC-012: withAlgorithm should create aes-256-gcm instance', () => {
        const aes = AES.withAlgorithm('aes-256-gcm');
        expect(aes).toBeInstanceOf(AES);
        expect(aes.algorithm).toBe('aes-256-gcm');
      });
    });

    describe('AES-256-CBC', () => {
      let aes: AES;

      beforeAll(() => {
        aes = AES.withAlgorithm('aes-256-cbc');
      });

      test('TC-013: encrypt/decrypt roundtrip with default options', async () => {
        const plaintext = 'Hello, Ignis!';
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        expect(encrypted).not.toBe(plaintext);

        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_32 });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-014: encrypt/decrypt roundtrip with short secret (PBKDF2-derived)', async () => {
        const plaintext = 'pad my secret';
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_SHORT });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_SHORT });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-015: encrypt/decrypt roundtrip with long secret (PBKDF2-derived)', async () => {
        const plaintext = 'truncate my secret';
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_LONG });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_LONG });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-016: a chosen IV is refused: the removed iv option is not ignored', async () => {
        const failure = await Rejection.messageOf({
          promise: aes.encrypt({
            message: 'explicit iv test',
            secret: SECRET_32,
            opts: { iv: C.randomBytes(16) } as never,
          }),
        });

        expect(failure).toContain('The iv option was removed');
        expect(failure).toContain('fresh random IV');
      });

      test('TC-017: same plaintext produces different ciphertext (random IV)', async () => {
        const plaintext = 'randomness check';
        const e1 = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        const e2 = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        expect(e1).not.toBe(e2);
      });

      // A wrong key is NOT a deterministic failure: about one random IV in 256 leaves valid PKCS#7
      // padding, so the cipher returns garbage instead of throwing (measured 76 of 20000 runs).
      // The two contract tests therefore fail on a malformed message, which always fails.
      test('TC-018: decrypt of a malformed message throws by default', async () => {
        const result2 = await Rejection.messageOf({
          promise: aes.decrypt({ message: 'not-a-ciphertext', secret: SECRET_32 }),
        });
        expect(result2).toBeString();
      });

      test('TC-019: a failed decrypt always throws; the removed doThrow option is refused, not ignored', async () => {
        const message = 'not-a-ciphertext';
        const failure = await Rejection.messageOf({
          promise: aes.decrypt({ message, secret: SECRET_32 }),
        });
        const removed = await Rejection.messageOf({
          promise: aes.decrypt({ message, secret: SECRET_32, opts: { doThrow: false } as never }),
        });

        expect(failure).toBeString();
        expect(failure).not.toContain('doThrow');
        expect(removed).toContain('The doThrow option was removed');
      });

      test('TC-019b: a wrong secret never yields the plaintext, whichever way it fails', async () => {
        const encrypted = await aes.encrypt({ message: 'secret data', secret: SECRET_32 });

        for (let attempt = 0; attempt < 200; attempt += 1) {
          const sealed = await aes.encrypt({ message: 'secret data', secret: SECRET_32 });
          // CBC has no authentication tag, so a wrong key either throws or decrypts to garbage; it never gives the plaintext.
          const outcome = await Rejection.outcomeOf({
            promise: aes.decrypt({ message: sealed, secret: 'wrong-secret-key' }),
          });

          if ('value' in outcome) {
            expect(outcome.value).not.toBe('secret data');
          }
        }

        expect(encrypted).not.toBe('secret data');
      });

      test('TC-020: a failed encrypt throws and never returns the message as the result', async () => {
        const aesInvalid = new AES({ algorithm: 'aes-256-cbc' });
        // Force an error with a secret nothing can derive a key from
        const failure = await Rejection.messageOf({
          promise: aesInvalid.encrypt({ message: 'test', secret: '' }),
        });
        const removed = await Rejection.messageOf({
          promise: aesInvalid.encrypt({
            message: 'test',
            secret: SECRET_32,
            opts: { doThrow: false } as never,
          }),
        });

        expect(failure).toBeString();
        expect(failure).not.toContain('removed');
        expect(removed).toContain('The doThrow option was removed');
      });

      test('TC-021: encrypt/decrypt empty string', async () => {
        const encrypted = await aes.encrypt({ message: '', secret: SECRET_32 });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_32 });
        expect(decrypted).toBe('');
      });

      test('TC-022: encrypt/decrypt unicode content', async () => {
        const plaintext = '你好世界 🌍 こんにちは مرحبا';
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_32 });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-023: encrypt/decrypt long message (10KB)', async () => {
        const plaintext = 'A'.repeat(10 * 1024);
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_32 });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-024: encrypt/decrypt with hex output encoding', async () => {
        const plaintext = 'hex encoding test';
        const encrypted = await aes.encrypt({
          message: plaintext,
          secret: SECRET_32,
          opts: { outputEncoding: 'hex' },
        });
        const decrypted = await aes.decrypt({
          message: encrypted,
          secret: SECRET_32,
          opts: { inputEncoding: 'hex' },
        });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-025: encrypt/decrypt JSON payload', async () => {
        const payload = JSON.stringify({
          userId: 1,
          role: 'admin',
          permissions: ['read', 'write'],
        });
        const encrypted = await aes.encrypt({ message: payload, secret: SECRET_32 });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_32 });
        expect(JSON.parse(decrypted)).toEqual(JSON.parse(payload));
      });
    });

    describe('AES-256-GCM', () => {
      let aes: AES;

      beforeAll(() => {
        aes = AES.withAlgorithm('aes-256-gcm');
      });

      test('TC-026: encrypt/decrypt roundtrip with default options', async () => {
        const plaintext = 'GCM mode test';
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        expect(encrypted).not.toBe(plaintext);

        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_32 });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-027: encrypt/decrypt with short secret', async () => {
        const plaintext = 'GCM short secret';
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_SHORT });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_SHORT });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-028: encrypt/decrypt with long secret', async () => {
        const plaintext = 'GCM long secret';
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_LONG });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_LONG });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-029: GCM detects tampered ciphertext (auth tag integrity)', async () => {
        const encrypted = await aes.encrypt({ message: 'tamper test', secret: SECRET_32 });

        // Flip a byte in the middle of the ciphertext
        const buf = Buffer.from(encrypted, 'base64');
        buf[buf.length - 1] ^= 0xff;
        const tampered = buf.toString('base64');

        const result4 = await Rejection.messageOf({
          promise: aes.decrypt({ message: tampered, secret: SECRET_32 }),
        });
        expect(result4).toBeString();
      });

      test('TC-030: same plaintext produces different ciphertext (random IV)', async () => {
        const plaintext = 'GCM randomness';
        const e1 = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        const e2 = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        expect(e1).not.toBe(e2);
      });

      test('TC-031: decrypt with wrong secret should throw', async () => {
        const encrypted = await aes.encrypt({ message: 'GCM secret', secret: SECRET_32 });
        const result5 = await Rejection.messageOf({
          promise: aes.decrypt({ message: encrypted, secret: 'wrong-key' }),
        });
        expect(result5).toBeString();
      });

      test('TC-032: decrypt with a wrong secret throws, and the ciphertext is never handed back', async () => {
        const encrypted = await aes.encrypt({ message: 'GCM no throw', secret: SECRET_32 });
        const failure = await Rejection.messageOf({
          promise: aes.decrypt({ message: encrypted, secret: 'wrong-key' }),
        });

        expect(failure).toBeString();
      });

      test('TC-033: encrypt/decrypt unicode content in GCM', async () => {
        const plaintext = '안녕하세요 🎉 Ω≈ç√∫';
        const encrypted = await aes.encrypt({ message: plaintext, secret: SECRET_32 });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_32 });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-034: encrypt/decrypt empty string in GCM', async () => {
        const encrypted = await aes.encrypt({ message: '', secret: SECRET_32 });
        const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET_32 });
        expect(decrypted).toBe('');
      });

      test('TC-035: GCM never reuses an IV: every encryption of one message carries its own', async () => {
        const ivs = new Set<string>();

        for (let attempt = 0; attempt < 500; attempt += 1) {
          const result3 = await aes.encrypt({ message: 'same message', secret: SECRET_32 });
          const sealed = Buffer.from(result3, 'base64');
          // [version(1)][idLen(1)][id(idLen)][iv(16)]...
          const start = 2 + (sealed[1] ?? 0);

          ivs.add(sealed.subarray(start, start + 16).toString('hex'));
        }

        expect(ivs.size).toBe(500);
      });

      test('TC-036: encrypt/decrypt with hex encoding in GCM', async () => {
        const plaintext = 'hex gcm test';
        const encrypted = await aes.encrypt({
          message: plaintext,
          secret: SECRET_32,
          opts: { outputEncoding: 'hex' },
        });
        const decrypted = await aes.decrypt({
          message: encrypted,
          secret: SECRET_32,
          opts: { inputEncoding: 'hex' },
        });
        expect(decrypted).toBe(plaintext);
      });
    });

    describe('Key rotation (keyring)', () => {
      const OLD = { id: '1', secret: 'old-secret-value-for-rotation' };
      const NEW = { id: '2', secret: 'new-secret-value-for-rotation' };

      test('TC-R01: keyring decrypts data written under the current key', async () => {
        const aes = AES.withAlgorithm('aes-256-gcm');
        const enc = await aes.encrypt({ message: 'rotate me', secret: [OLD] });
        const result6 = await aes.decrypt({ message: enc, secret: [OLD] });
        expect(result6).toBe('rotate me');
      });

      test('TC-R02: after rotation, old ciphertext still decrypts and new writes use the new key', async () => {
        const aes = AES.withAlgorithm('aes-256-gcm');

        // Written before rotation (current key = OLD, tagged id "1").
        const legacy = await aes.encrypt({ message: 'legacy data', secret: [OLD] });

        // Rotate: NEW becomes current (keyring[0]); OLD retained so old data still reads.
        const keyring = [NEW, OLD];

        const result7 = await aes.decrypt({ message: legacy, secret: keyring });
        expect(result7).toBe('legacy data');

        const fresh = await aes.encrypt({ message: 'fresh data', secret: keyring });
        const result8 = await aes.decrypt({ message: fresh, secret: keyring });
        expect(result8).toBe('fresh data');
      });

      test('TC-R03: a keyring missing the ciphertext key id throws', async () => {
        const aes = AES.withAlgorithm('aes-256-gcm');
        const enc = await aes.encrypt({ message: 'orphan', secret: [OLD] }); // tagged id "1"
        const result9 = await Rejection.messageOf({
          promise: aes.decrypt({ message: enc, secret: [NEW] }),
        });
        expect(result9).toBeString();
      });

      test('TC-R04: a bare string secret still works (single-key mode)', async () => {
        const aes = AES.withAlgorithm('aes-256-cbc');
        const enc = await aes.encrypt({ message: 'single key', secret: 'plain-secret' });
        const result10 = await aes.decrypt({ message: enc, secret: 'plain-secret' });
        expect(result10).toBe('single key');
      });
    });

    describe('Cross-algorithm Isolation', () => {
      test('TC-037: CBC ciphertext cannot be decrypted by GCM', async () => {
        const cbc = AES.withAlgorithm('aes-256-cbc');
        const gcm = AES.withAlgorithm('aes-256-gcm');

        const encrypted = await cbc.encrypt({ message: 'cross test', secret: SECRET_32 });
        const result11 = await Rejection.messageOf({
          promise: gcm.decrypt({ message: encrypted, secret: SECRET_32 }),
        });
        expect(result11).toBeString();
      });

      test('TC-038: GCM ciphertext cannot be decrypted by CBC', async () => {
        const cbc = AES.withAlgorithm('aes-256-cbc');
        const gcm = AES.withAlgorithm('aes-256-gcm');

        const encrypted = await gcm.encrypt({ message: 'cross test', secret: SECRET_32 });
        const result12 = await Rejection.messageOf({
          promise: cbc.decrypt({ message: encrypted, secret: SECRET_32 }),
        });
        expect(result12).toBeString();
      });
    });

    describe('File Operations', () => {
      let aes: AES;
      let tmpDir: string;
      let tmpFilePath: string;

      beforeAll(() => {
        aes = AES.withAlgorithm('aes-256-cbc');
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ignis-crypto-test-'));
        tmpFilePath = path.join(tmpDir, 'test-file.txt');
      });

      afterAll(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      });

      test('TC-039: encryptFile/decryptFile roundtrip', async () => {
        const content = 'File encryption test content\nwith multiple lines\nand unicode: 日本語';
        fs.writeFileSync(tmpFilePath, content, 'utf-8');

        const encrypted = await aes.encryptFile({ absolutePath: tmpFilePath, secret: SECRET_32 });
        expect(encrypted).not.toBe(content);
        expect(encrypted.length).toBeGreaterThan(0);

        // Write encrypted content and decrypt
        const encryptedFilePath = path.join(tmpDir, 'encrypted.txt');
        fs.writeFileSync(encryptedFilePath, encrypted, 'utf-8');

        const decrypted = await aes.decryptFile({
          absolutePath: encryptedFilePath,
          secret: SECRET_32,
        });
        expect(decrypted).toBe(content);
      });

      test('TC-040: encryptFile with empty path returns empty string', async () => {
        const result13 = await aes.encryptFile({ absolutePath: '', secret: SECRET_32 });
        expect(result13).toBe('');
      });

      test('TC-041: decryptFile with empty path returns empty string', async () => {
        const result14 = await aes.decryptFile({ absolutePath: '', secret: SECRET_32 });
        expect(result14).toBe('');
      });

      test('TC-042: encryptFile with JSON file content', async () => {
        const jsonContent = JSON.stringify({ key: 'value', nested: { arr: [1, 2, 3] } });
        const jsonPath = path.join(tmpDir, 'test.json');
        fs.writeFileSync(jsonPath, jsonContent, 'utf-8');

        const encrypted = await aes.encryptFile({ absolutePath: jsonPath, secret: SECRET_32 });

        const encPath = path.join(tmpDir, 'test.json.enc');
        fs.writeFileSync(encPath, encrypted, 'utf-8');

        const decrypted = await aes.decryptFile({ absolutePath: encPath, secret: SECRET_32 });
        expect(JSON.parse(decrypted)).toEqual(JSON.parse(jsonContent));
      });
    });
  });

  describe('RSA', () => {
    let rsa: RSA;
    let keyPair: { publicKey: Buffer; privateKey: Buffer };

    beforeAll(async () => {
      rsa = RSA.withAlgorithm();
      const result15 = await rsa.generateDERKeyPair();
      keyPair = result15;
    });

    describe('Factory & Key Generation', () => {
      test('TC-043: withAlgorithm creates RSA instance', () => {
        expect(rsa).toBeInstanceOf(RSA);
        expect(rsa.algorithm).toBe('rsa');
      });

      test('TC-044: generateDERKeyPair returns public and private keys', () => {
        expect(keyPair.publicKey).toBeInstanceOf(Buffer);
        expect(keyPair.privateKey).toBeInstanceOf(Buffer);
        expect(keyPair.publicKey.length).toBeGreaterThan(0);
        expect(keyPair.privateKey.length).toBeGreaterThan(0);
      });

      test('TC-045: generateDERKeyPair with default modulus (2048)', async () => {
        const keys = await rsa.generateDERKeyPair();
        // 2048-bit DER public key is roughly 294 bytes
        expect(keys.publicKey.length).toBeGreaterThan(200);
      });

      test('TC-046: a modulus below 2048 is rejected, not generated', async () => {
        const result16 = await Rejection.messageOf({
          promise: rsa.generateDERKeyPair({ modulus: 1024 }),
        });
        expect(result16).toBeString();
      });

      test('TC-046b: the rejection names the size and the floor, so a caller can act on it', async () => {
        let caught: unknown;

        try {
          await rsa.generateDERKeyPair({ modulus: 512 });
        } catch (error) {
          caught = error;
        }

        expect((caught as Error).message).toContain('512');
        expect((caught as Error).message).toContain('2048');
      });

      test('TC-046c: a modulus above the floor is still accepted', async () => {
        const keys = await rsa.generateDERKeyPair({ modulus: 3072 });
        expect(keys.publicKey.length).toBeGreaterThan(keyPair.publicKey.length);
      });

      test('TC-047: each key pair is unique', async () => {
        const keys2 = await rsa.generateDERKeyPair();
        expect(keys2.publicKey.equals(keyPair.publicKey)).toBe(false);
        expect(keys2.privateKey.equals(keyPair.privateKey)).toBe(false);
      });
    });

    describe('Encrypt / Decrypt', () => {
      let pubKeyB64: string;
      let privKeyB64: string;

      beforeAll(() => {
        pubKeyB64 = keyPair.publicKey.toString('base64');
        privKeyB64 = keyPair.privateKey.toString('base64');
      });

      test('TC-048: encrypt/decrypt roundtrip with default options', async () => {
        const plaintext = 'RSA roundtrip test';
        const encrypted = await rsa.encrypt({ message: plaintext, secret: pubKeyB64 });
        expect(encrypted).not.toBe(plaintext);

        const decrypted = await rsa.decrypt({ message: encrypted, secret: privKeyB64 });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-049: encrypt/decrypt short message', async () => {
        const plaintext = 'Hi';
        const encrypted = await rsa.encrypt({ message: plaintext, secret: pubKeyB64 });
        const decrypted = await rsa.decrypt({ message: encrypted, secret: privKeyB64 });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-050: encrypt/decrypt unicode message', async () => {
        const plaintext = '🔑 Clé secrète 密钥';
        const encrypted = await rsa.encrypt({ message: plaintext, secret: pubKeyB64 });
        const decrypted = await rsa.decrypt({ message: encrypted, secret: privKeyB64 });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-051: same plaintext produces different ciphertext (OAEP padding)', async () => {
        const plaintext = 'RSA randomness';
        const e1 = await rsa.encrypt({ message: plaintext, secret: pubKeyB64 });
        const e2 = await rsa.encrypt({ message: plaintext, secret: pubKeyB64 });
        expect(e1).not.toBe(e2);
      });

      test('TC-052: decrypt with wrong private key should throw', async () => {
        const otherKeys = await rsa.generateDERKeyPair();
        const wrongPrivKey = otherKeys.privateKey.toString('base64');

        const encrypted = await rsa.encrypt({ message: 'wrong key test', secret: pubKeyB64 });
        const result17 = await Rejection.messageOf({
          promise: rsa.decrypt({ message: encrypted, secret: wrongPrivKey }),
        });
        expect(result17).toBeString();
      });

      test('TC-053: decrypt with the wrong key throws, and the ciphertext is never handed back', async () => {
        const otherKeys = await rsa.generateDERKeyPair();
        const wrongPrivKey = otherKeys.privateKey.toString('base64');

        const encrypted = await rsa.encrypt({ message: 'no throw test', secret: pubKeyB64 });
        const failure = await Rejection.messageOf({
          promise: rsa.decrypt({ message: encrypted, secret: wrongPrivKey }),
        });

        expect(failure).toBeString();
      });

      test('TC-054: the removed doThrow option is refused by RSA, not ignored', async () => {
        const encrypting = await Rejection.messageOf({
          promise: rsa.encrypt({
            message: 'bad key',
            secret: 'not-a-real-key',
            opts: { doThrow: false } as never,
          }),
        });
        const decrypting = await Rejection.messageOf({
          promise: rsa.decrypt({
            message: 'x',
            secret: 'not-a-real-key',
            opts: { doThrow: true } as never,
          }),
        });

        expect(encrypting).toContain('The doThrow option was removed');
        expect(decrypting).toContain('The doThrow option was removed');
      });

      test('TC-055: encrypt with an invalid key throws', async () => {
        const result18 = await Rejection.messageOf({
          promise: rsa.encrypt({ message: 'bad key', secret: 'not-a-real-key' }),
        });
        expect(result18).toBeString();
      });

      test('TC-056: encrypt/decrypt with hex encoding', async () => {
        const plaintext = 'hex encoding rsa';
        const encrypted = await rsa.encrypt({
          message: plaintext,
          secret: pubKeyB64,
          opts: { outputEncoding: 'hex' },
        });
        const decrypted = await rsa.decrypt({
          message: encrypted,
          secret: privKeyB64,
          opts: {
            inputEncoding: { key: 'base64', message: 'hex' },
            outputEncoding: 'utf-8',
          },
        });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-057: encrypt/decrypt JSON payload', async () => {
        const payload = JSON.stringify({ token: 'abc123', role: 'admin' });
        const encrypted = await rsa.encrypt({ message: payload, secret: pubKeyB64 });
        const decrypted = await rsa.decrypt({ message: encrypted, secret: privKeyB64 });
        expect(JSON.parse(decrypted)).toEqual(JSON.parse(payload));
      });
    });
  });

  describe('ECDH', () => {
    describe('Factory', () => {
      test('TC-058: withAlgorithm creates ECDH instance with default options', () => {
        const ecdh = ECDH.withAlgorithm();
        expect(ecdh).toBeInstanceOf(ECDH);
        expect(ecdh.algorithm).toBe('ecdh-p256');
      });

      test('TC-059: withAlgorithm accepts custom hkdfInfo', () => {
        const ecdh = ECDH.withAlgorithm({ algorithm: 'ecdh-p256', hkdfInfo: 'custom-info' });
        expect(ecdh).toBeInstanceOf(ECDH);
        expect(ecdh.algorithm).toBe('ecdh-p256');
      });

      test('TC-060: constructor without arguments creates valid instance', () => {
        const ecdh = new ECDH();
        expect(ecdh.algorithm).toBe('ecdh-p256');
      });
    });

    describe('Key Generation', () => {
      let ecdh: ECDH;

      beforeAll(() => {
        ecdh = ECDH.withAlgorithm();
      });

      test('TC-061: generateKeyPair returns keyPair and publicKeyB64', async () => {
        const result = await ecdh.generateKeyPair();
        expect(result.keyPair).toBeDefined();
        expect(result.keyPair.publicKey).toBeDefined();
        expect(result.keyPair.privateKey).toBeDefined();
        expect(typeof result.publicKeyB64).toBe('string');
        expect(result.publicKeyB64.length).toBeGreaterThan(0);
      });

      test('TC-062: each key pair is unique', async () => {
        const kp1 = await ecdh.generateKeyPair();
        const kp2 = await ecdh.generateKeyPair();
        expect(kp1.publicKeyB64).not.toBe(kp2.publicKeyB64);
      });

      test('TC-063: publicKeyB64 is valid base64', async () => {
        const { publicKeyB64 } = await ecdh.generateKeyPair();
        const decoded = Buffer.from(publicKeyB64, 'base64');
        // P-256 uncompressed public key = 65 bytes (0x04 + 32 + 32)
        expect(decoded.length).toBe(65);
      });
    });

    describe('Key Import', () => {
      let ecdh: ECDH;

      beforeAll(() => {
        ecdh = ECDH.withAlgorithm();
      });

      test('TC-064: importPublicKey roundtrip (export then import)', async () => {
        const { publicKeyB64 } = await ecdh.generateKeyPair();
        const imported = await ecdh.importPublicKey({ rawKeyB64: publicKeyB64 });
        expect(imported).toBeDefined();
        expect(imported.type).toBe('public');
      });

      test('TC-065: importPublicKey with invalid base64 should throw', async () => {
        const result19 = await Rejection.messageOf({
          promise: ecdh.importPublicKey({ rawKeyB64: 'not-valid-key' }),
        });
        expect(result19).toBeString();
      });
    });

    describe('Key Derivation', () => {
      let ecdh: ECDH;

      beforeAll(() => {
        ecdh = ECDH.withAlgorithm();
      });

      test('TC-066: deriveAESKey produces a CryptoKey and salt', async () => {
        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();

        const bobPub = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const { key, salt } = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub,
        });

        expect(key).toBeDefined();
        expect(key.type).toBe('secret');
        expect(typeof salt).toBe('string');
        expect(salt.length).toBeGreaterThan(0);
      });

      test('TC-067: symmetric derivation — Alice→Bob and Bob→Alice produce same key', async () => {
        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();

        const bobPubImported = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const alicePubImported = await ecdh.importPublicKey({ rawKeyB64: alice.publicKeyB64 });

        const { key: keyAB, salt } = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPubImported,
        });
        const { key: keyBA } = await ecdh.deriveAESKey({
          privateKey: bob.keyPair.privateKey,
          peerPublicKey: alicePubImported,
          salt,
        });

        // Encrypt with one, decrypt with the other to prove equivalence
        const plaintext = 'symmetric derivation proof';
        const encrypted = await ecdh.encrypt({ message: plaintext, secret: keyAB });
        const decrypted = await ecdh.decrypt({ message: encrypted, secret: keyBA });
        expect(decrypted).toBe(plaintext);
      });
    });

    describe('Encrypt / Decrypt', () => {
      let ecdh: ECDH;
      let sharedKey: CryptoKey;

      beforeAll(async () => {
        ecdh = ECDH.withAlgorithm();
        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();
        const bobPub = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const derived = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub,
        });
        sharedKey = derived.key;
      });

      test('TC-068: encrypt/decrypt roundtrip', async () => {
        const plaintext = 'ECDH encrypted message';
        const encrypted = await ecdh.encrypt({ message: plaintext, secret: sharedKey });
        expect(encrypted.iv).toBeDefined();
        expect(encrypted.ct).toBeDefined();

        const decrypted = await ecdh.decrypt({ message: encrypted, secret: sharedKey });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-069: encrypted payload has iv and ct as base64 strings', async () => {
        const encrypted = await ecdh.encrypt({ message: 'format check', secret: sharedKey });
        expect(typeof encrypted.iv).toBe('string');
        expect(typeof encrypted.ct).toBe('string');

        // IV should be 12 bytes → 16 chars in base64
        const ivBytes = Buffer.from(encrypted.iv, 'base64');
        expect(ivBytes.length).toBe(12);
      });

      test('TC-070: same plaintext produces different ciphertext (random IV)', async () => {
        const plaintext = 'ECDH randomness';
        const e1 = await ecdh.encrypt({ message: plaintext, secret: sharedKey });
        const e2 = await ecdh.encrypt({ message: plaintext, secret: sharedKey });
        expect(e1.iv).not.toBe(e2.iv);
        expect(e1.ct).not.toBe(e2.ct);
      });

      test('TC-071: decrypt with wrong key should throw', async () => {
        const charlie = await ecdh.generateKeyPair();
        const dave = await ecdh.generateKeyPair();
        const davePub = await ecdh.importPublicKey({ rawKeyB64: dave.publicKeyB64 });
        const { key: wrongKey } = await ecdh.deriveAESKey({
          privateKey: charlie.keyPair.privateKey,
          peerPublicKey: davePub,
        });

        const encrypted = await ecdh.encrypt({ message: 'wrong key test', secret: sharedKey });
        const result20 = await Rejection.messageOf({
          promise: ecdh.decrypt({ message: encrypted, secret: wrongKey }),
        });
        expect(result20).toBeString();
      });

      test('TC-072: decrypt tampered ciphertext should throw', async () => {
        const encrypted = await ecdh.encrypt({ message: 'tamper test', secret: sharedKey });

        // Tamper with the ciphertext
        const ctBuf = Buffer.from(encrypted.ct, 'base64');
        ctBuf[0] ^= 0xff;
        const tampered: IECDHEncryptedPayload = {
          iv: encrypted.iv,
          ct: ctBuf.toString('base64'),
        };

        const result21 = await Rejection.messageOf({
          promise: ecdh.decrypt({ message: tampered, secret: sharedKey }),
        });
        expect(result21).toBeString();
      });

      test('TC-073: encrypt/decrypt empty string', async () => {
        const encrypted = await ecdh.encrypt({ message: '', secret: sharedKey });
        const decrypted = await ecdh.decrypt({ message: encrypted, secret: sharedKey });
        expect(decrypted).toBe('');
      });

      test('TC-074: encrypt/decrypt unicode content', async () => {
        const plaintext = '🔐 Привет Мир 加密 テスト';
        const encrypted = await ecdh.encrypt({ message: plaintext, secret: sharedKey });
        const decrypted = await ecdh.decrypt({ message: encrypted, secret: sharedKey });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-075: encrypt/decrypt large message (10KB)', async () => {
        const plaintext = 'B'.repeat(10 * 1024);
        const encrypted = await ecdh.encrypt({ message: plaintext, secret: sharedKey });
        const decrypted = await ecdh.decrypt({ message: encrypted, secret: sharedKey });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-076: encrypt/decrypt JSON payload', async () => {
        const payload = JSON.stringify({ session: 'xyz', data: [1, 2, 3] });
        const encrypted = await ecdh.encrypt({ message: payload, secret: sharedKey });
        const decrypted = await ecdh.decrypt({ message: encrypted, secret: sharedKey });
        expect(JSON.parse(decrypted)).toEqual(JSON.parse(payload));
      });
    });

    describe('Full Key Exchange Flow', () => {
      test('TC-077: complete Alice→Bob key exchange and bidirectional messaging', async () => {
        const ecdh = ECDH.withAlgorithm();

        // 1. Both parties generate key pairs
        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();

        // 2. Exchange public keys and import
        const alicePubForBob = await ecdh.importPublicKey({ rawKeyB64: alice.publicKeyB64 });
        const bobPubForAlice = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });

        // 3. Derive shared keys (initiator generates salt, responder uses it)
        const { key: aliceKey, salt } = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPubForAlice,
        });
        const { key: bobKey } = await ecdh.deriveAESKey({
          privateKey: bob.keyPair.privateKey,
          peerPublicKey: alicePubForBob,
          salt,
        });

        // 4. Alice sends to Bob
        const aliceMsg = 'Hello Bob, this is Alice!';
        const encrypted = await ecdh.encrypt({ message: aliceMsg, secret: aliceKey });
        const bobReceives = await ecdh.decrypt({ message: encrypted, secret: bobKey });
        expect(bobReceives).toBe(aliceMsg);

        // 5. Bob replies to Alice
        const bobMsg = 'Hello Alice, this is Bob!';
        const bobEncrypted = await ecdh.encrypt({ message: bobMsg, secret: bobKey });
        const aliceReceives = await ecdh.decrypt({ message: bobEncrypted, secret: aliceKey });
        expect(aliceReceives).toBe(bobMsg);
      });

      test('TC-078: different hkdfInfo produces incompatible keys', async () => {
        const ecdh1 = ECDH.withAlgorithm({ algorithm: 'ecdh-p256', hkdfInfo: 'app-1' });
        const ecdh2 = ECDH.withAlgorithm({ algorithm: 'ecdh-p256', hkdfInfo: 'app-2' });

        const alice = await ecdh1.generateKeyPair();
        const bob = await ecdh1.generateKeyPair();

        // Import bob's pub key in both instances
        const bobPub1 = await ecdh1.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const bobPub2 = await ecdh2.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const alicePub1 = await ecdh1.importPublicKey({ rawKeyB64: alice.publicKeyB64 });

        // Derive with different hkdfInfo but same salt
        const { key: key1, salt: salt1 } = await ecdh1.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub1,
        });
        const { key: key2 } = await ecdh2.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub2,
          salt: salt1,
        });
        const { key: bobKey1 } = await ecdh1.deriveAESKey({
          privateKey: bob.keyPair.privateKey,
          peerPublicKey: alicePub1,
          salt: salt1,
        });

        // Encrypt with key1, try decrypt with key2 - should fail (different hkdfInfo)
        const encrypted = await ecdh1.encrypt({ message: 'hkdf test', secret: key1 });
        const result22 = await Rejection.messageOf({
          promise: ecdh2.decrypt({ message: encrypted, secret: key2 }),
        });
        expect(result22).toBeString();

        // But key1 and bobKey1 (same hkdfInfo + same salt) should work
        const decrypted = await ecdh1.decrypt({ message: encrypted, secret: bobKey1 });
        expect(decrypted).toBe('hkdf test');
      });

      test('TC-079: third party cannot decrypt without shared secret', async () => {
        const ecdh = ECDH.withAlgorithm();

        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();
        const eve = await ecdh.generateKeyPair();

        const bobPub = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const alicePub = await ecdh.importPublicKey({ rawKeyB64: alice.publicKeyB64 });

        // Eve tries to derive a key with Alice's public key
        const { key: eveKey } = await ecdh.deriveAESKey({
          privateKey: eve.keyPair.privateKey,
          peerPublicKey: alicePub,
        });

        // Alice encrypts for Bob
        const { key: aliceKey } = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub,
        });
        const encrypted = await ecdh.encrypt({ message: 'secret for bob', secret: aliceKey });

        // Eve cannot decrypt
        const result23 = await Rejection.messageOf({
          promise: ecdh.decrypt({ message: encrypted, secret: eveKey }),
        });
        expect(result23).toBeString();
      });
    });

    describe('Salt-based Key Derivation', () => {
      let ecdh: ECDH;

      beforeAll(() => {
        ecdh = ECDH.withAlgorithm();
      });

      test('TC-080: salt roundtrip — initiator salt used by responder yields same key', async () => {
        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();
        const bobPub = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const alicePub = await ecdh.importPublicKey({ rawKeyB64: alice.publicKeyB64 });

        // Initiator generates salt
        const { key: aliceKey, salt } = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub,
        });

        // Responder uses the same salt
        const { key: bobKey } = await ecdh.deriveAESKey({
          privateKey: bob.keyPair.privateKey,
          peerPublicKey: alicePub,
          salt,
        });

        const plaintext = 'salt roundtrip test';
        const encrypted = await ecdh.encrypt({ message: plaintext, secret: aliceKey });
        const decrypted = await ecdh.decrypt({ message: encrypted, secret: bobKey });
        expect(decrypted).toBe(plaintext);
      });

      test('TC-081: different salt produces incompatible keys (same key pair)', async () => {
        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();
        const bobPub = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });

        // Two derivations without shared salt → random salts → different keys
        const { key: key1 } = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub,
        });
        const { key: key2 } = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub,
        });

        const encrypted = await ecdh.encrypt({ message: 'salt isolation', secret: key1 });
        const result24 = await Rejection.messageOf({
          promise: ecdh.decrypt({ message: encrypted, secret: key2 }),
        });
        expect(result24).toBeString();
      });
    });

    describe('AAD (Additional Authenticated Data)', () => {
      let ecdh: ECDH;
      let sharedKey: CryptoKey;

      beforeAll(async () => {
        ecdh = ECDH.withAlgorithm();
        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();
        const bobPub = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const derived = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub,
        });
        sharedKey = derived.key;
      });

      test('TC-082: encrypt with AAD, decrypt with matching AAD succeeds', async () => {
        const encrypted = await ecdh.encrypt({
          message: 'aad test',
          secret: sharedKey,
          opts: { additionalData: 'context-A' },
        });
        const decrypted = await ecdh.decrypt({
          message: encrypted,
          secret: sharedKey,
          opts: { additionalData: 'context-A' },
        });
        expect(decrypted).toBe('aad test');
      });

      test('TC-083: decrypt without AAD when encrypted with AAD throws', async () => {
        const encrypted = await ecdh.encrypt({
          message: 'aad required',
          secret: sharedKey,
          opts: { additionalData: 'context-A' },
        });
        const result25 = await Rejection.messageOf({
          promise: ecdh.decrypt({ message: encrypted, secret: sharedKey }),
        });
        expect(result25).toBeString();
      });

      test('TC-084: decrypt with wrong AAD throws', async () => {
        const encrypted = await ecdh.encrypt({
          message: 'wrong aad',
          secret: sharedKey,
          opts: { additionalData: 'context-A' },
        });
        const result26 = await Rejection.messageOf({
          promise: ecdh.decrypt({
            message: encrypted,
            secret: sharedKey,
            opts: { additionalData: 'context-B' },
          }),
        });
        expect(result26).toBeString();
      });
    });

    describe('Input Validation', () => {
      let ecdh: ECDH;
      let sharedKey: CryptoKey;

      beforeAll(async () => {
        ecdh = ECDH.withAlgorithm();
        const alice = await ecdh.generateKeyPair();
        const bob = await ecdh.generateKeyPair();
        const bobPub = await ecdh.importPublicKey({ rawKeyB64: bob.publicKeyB64 });
        const derived = await ecdh.deriveAESKey({
          privateKey: alice.keyPair.privateKey,
          peerPublicKey: bobPub,
        });
        sharedKey = derived.key;
      });

      test('TC-085: importPublicKey with malformed base64 throws validation error', async () => {
        const result27 = await Rejection.messageOf({
          promise: ecdh.importPublicKey({ rawKeyB64: '!!invalid!!' }),
        });
        expect(result27).toContain('Invalid base64');
      });

      test('TC-086: tampered IV causes decrypt to throw', async () => {
        const encrypted = await ecdh.encrypt({ message: 'iv tamper test', secret: sharedKey });

        const ivBuf = Buffer.from(encrypted.iv, 'base64');
        ivBuf[0] ^= 0xff;
        const tampered: IECDHEncryptedPayload = {
          iv: ivBuf.toString('base64'),
          ct: encrypted.ct,
        };

        const result28 = await Rejection.messageOf({
          promise: ecdh.decrypt({ message: tampered, secret: sharedKey }),
        });
        expect(result28).toBeString();
      });
    });
  });
});

/** Two contract gaps left by the PBKDF2 envelope change. */
describe('AES contract after the envelope change', () => {
  const KEYRING_SECRET = 'abcdefghijklmnopqrstuvwxyz012345';

  test('an empty secret in the keyring is refused by name, not by an opaque crypto error', async () => {
    const aes = AES.withAlgorithm('aes-256-gcm');
    const encrypted = await aes.encrypt({
      message: 'payload',
      secret: [{ id: '1', secret: KEYRING_SECRET }],
    });

    let caught: unknown;

    try {
      await aes.decrypt({ message: encrypted, secret: [{ id: '1', secret: '' }] });
    } catch (error) {
      caught = error;
    }

    // resolveEncryptKey already guards this; the decrypt side must say the same thing.
    expect((caught as Error).message).toContain('resolveDecryptKey');
  });

  test('decrypt takes no iv - the envelope carries it, so accepting one would be a lie', async () => {
    const aes = AES.withAlgorithm('aes-256-cbc');
    const encrypted = await aes.encrypt({ message: 'payload', secret: KEYRING_SECRET });

    const failure = await Rejection.messageOf({
      promise: aes.decrypt({
        message: encrypted,
        secret: KEYRING_SECRET,
        // @ts-expect-error `iv` is not an option: the envelope carries the IV.
        opts: { iv: Buffer.alloc(16, 7) },
      }),
    });

    // The envelope wins regardless, so a supplied IV is refused instead of being quietly ignored.
    expect(failure).toContain('The iv option was removed');
  });
});

describe('kdfSalt / kdfIterations (per-deployment KDF override)', () => {
  const SECRET = 'abcdefghijklmnopqrstuvwxyz012345';
  const CUSTOM_SALT_A = 'deployment-a-salt-0123456789';
  const CUSTOM_SALT_B = 'deployment-b-salt-9876543210';

  test('KDF-001: default derivation is pinned - the shipped salt/iterations must never change', async () => {
    const aes = AES.withAlgorithm('aes-256-cbc');
    const key = await aes['normalizeSecretKey']({ secret: 'my-secret-passphrase', length: 32 });

    // Computed with the literal shipped values, not read from the module's own constants,
    // so a change to DEFAULT_KDF_SALT/DEFAULT_KDF_ITERATIONS fails this test.
    const expected = C.pbkdf2Sync(
      'my-secret-passphrase',
      'ignis-kdf-salt-v1',
      100_000,
      32,
      'sha256',
    );
    expect(key.equals(expected)).toBe(true);
    expect(key.toString('hex')).toBe(
      'e43a1ec1e939d4a221343c803e918dfab5934a9ac2f57f93abd70cccbdf6750c',
    );
  });

  test('KDF-002: omitting kdfSalt keeps encrypt/decrypt byte-for-byte compatible with the pre-change default', async () => {
    const aes = AES.withAlgorithm('aes-256-gcm');
    const encrypted = await aes.encrypt({
      message: 'legacy default payload',
      secret: SECRET,
    });
    const decrypted = await aes.decrypt({ message: encrypted, secret: SECRET });
    expect(decrypted).toBe('legacy default payload');
  });

  test('KDF-003: two different salts produce different ciphertext for the same input', async () => {
    const aes = AES.withAlgorithm('aes-256-cbc');
    const iv = Buffer.alloc(16, 3);
    // The IV is fixed by the test only, with the random source stubbed, so the two outputs differ by the salt alone.
    const stub = spyOn(crypto, 'getRandomValues').mockImplementation(((array: Uint8Array) => {
      array.set(iv);

      return array;
    }) as never);

    try {
      const encryptedA = await aes.encrypt({
        message: 'same plaintext',
        secret: SECRET,
        opts: { kdfSalt: CUSTOM_SALT_A },
      });
      const encryptedB = await aes.encrypt({
        message: 'same plaintext',
        secret: SECRET,
        opts: { kdfSalt: CUSTOM_SALT_B },
      });

      expect(encryptedA).not.toBe(encryptedB);
    } finally {
      stub.mockRestore();
    }
  });

  test('KDF-004: ciphertext decrypts only with the salt it was encrypted under', async () => {
    const aes = AES.withAlgorithm('aes-256-gcm');
    const encrypted = await aes.encrypt({
      message: 'isolated payload',
      secret: SECRET,
      opts: { kdfSalt: CUSTOM_SALT_A },
    });

    const decrypted = await aes.decrypt({
      message: encrypted,
      secret: SECRET,
      opts: { kdfSalt: CUSTOM_SALT_A },
    });
    expect(decrypted).toBe('isolated payload');

    const result = await Rejection.messageOf({
      promise: aes.decrypt({
        message: encrypted,
        secret: SECRET,
        opts: { kdfSalt: CUSTOM_SALT_B },
      }),
    });
    expect(result).toBeString();
    // Omitting kdfSalt on decrypt falls back to the shipped default, which is also the wrong key here.
    const result2 = await Rejection.messageOf({
      promise: aes.decrypt({ message: encrypted, secret: SECRET }),
    });
    expect(result2).toBeString();
  });

  test('KDF-005: a different kdfIterations value derives a different key', async () => {
    const aes = AES.withAlgorithm('aes-256-cbc');
    const keyDefault = await aes['normalizeSecretKey']({ secret: SECRET, length: 32 });
    const keyOther = await aes['normalizeSecretKey']({
      secret: SECRET,
      length: 32,
      kdfIterations: 50_000,
    });
    expect(keyDefault.equals(keyOther)).toBe(false);
  });

  test('KDF-006: an empty kdfSalt is refused, not silently accepted', async () => {
    const aes = AES.withAlgorithm('aes-256-cbc');
    const result3 = await Rejection.messageOf({
      promise: aes.encrypt({ message: 'x', secret: SECRET, opts: { kdfSalt: '' } }),
    });
    expect(result3).toMatch(/kdfSalt/);
  });

  test('KDF-007: a kdfSalt shorter than the 16-byte minimum is refused', async () => {
    const aes = AES.withAlgorithm('aes-256-cbc');
    const result4 = await Rejection.messageOf({
      promise: aes.encrypt({ message: 'x', secret: SECRET, opts: { kdfSalt: 'short-salt' } }),
    });
    expect(result4).toMatch(/kdfSalt/);
  });

  test('KDF-008: a kdfSalt at exactly the 16-byte minimum is accepted', async () => {
    const aes = AES.withAlgorithm('aes-256-cbc');
    const sixteenBytes = '0123456789abcdef';
    expect(sixteenBytes.length).toBe(16);
    const encrypted = await aes.encrypt({
      message: 'boundary',
      secret: SECRET,
      opts: { kdfSalt: sixteenBytes },
    });
    const decrypted = await aes.decrypt({
      message: encrypted,
      secret: SECRET,
      opts: { kdfSalt: sixteenBytes },
    });
    expect(decrypted).toBe('boundary');
  });

  test('KDF-009: the minimum is measured in UTF-8 bytes, not JS string length', async () => {
    const aes = AES.withAlgorithm('aes-256-cbc');
    // 8 CJK characters = 24 UTF-8 bytes, well over the 16-byte minimum, despite a short .length.
    const multiByteSalt = '盐值盐值盐值盐值';
    expect(multiByteSalt.length).toBe(8);
    expect(Buffer.byteLength(multiByteSalt, 'utf-8')).toBe(24);

    const encrypted = await aes.encrypt({
      message: 'multibyte salt',
      secret: SECRET,
      opts: { kdfSalt: multiByteSalt },
    });
    const decrypted = await aes.decrypt({
      message: encrypted,
      secret: SECRET,
      opts: { kdfSalt: multiByteSalt },
    });
    expect(decrypted).toBe('multibyte salt');
  });
});
