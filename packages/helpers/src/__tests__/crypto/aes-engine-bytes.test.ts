import { AesEngine } from '#src/modules/crypto/algorithms/aes.engine';
import { describe, expect, test } from 'bun:test';
import { types } from 'node:util';
import vm from 'node:vm';
import { Rejection } from './rejection.ts';

const KEY = new Uint8Array(32).fill(7);

const IV = new Uint8Array(16).fill(3);

describe('AesEngine: bytes Web Crypto accepts', () => {
  test('a view on a SharedArrayBuffer is refused with a message that names it', async () => {
    const plain = new Uint8Array(new SharedArrayBuffer(4));
    const message = await Rejection.messageOf({
      promise: AesEngine.seal({ algorithm: 'aes-256-gcm', key: KEY, iv: IV, plain }),
    });

    expect(message).toContain('plain must not be backed by a SharedArrayBuffer');
  });

  test('the key and the IV are checked the same way', async () => {
    const shared = new Uint8Array(new SharedArrayBuffer(32));
    const keyMessage = await Rejection.messageOf({
      promise: AesEngine.seal({
        algorithm: 'aes-256-gcm',
        key: shared,
        iv: IV,
        plain: new Uint8Array(4),
      }),
    });
    const ivMessage = await Rejection.messageOf({
      promise: AesEngine.seal({
        algorithm: 'aes-256-cbc',
        key: KEY,
        iv: new Uint8Array(new SharedArrayBuffer(16)),
        plain: new Uint8Array(4),
      }),
    });

    expect(keyMessage).toContain('key must not be backed by a SharedArrayBuffer');
    expect(ivMessage).toContain('iv must not be backed by a SharedArrayBuffer');
  });

  test('a buffer made in another realm is accepted: it is no instance of this realm ArrayBuffer', async () => {
    const foreign: unknown = vm.runInNewContext('new ArrayBuffer(4)');

    if (!types.isArrayBuffer(foreign)) {
      throw new TypeError('the other realm did not answer an ArrayBuffer');
    }

    expect(foreign instanceof ArrayBuffer).toBe(false);

    const sealed = await AesEngine.seal({
      algorithm: 'aes-256-gcm',
      key: KEY,
      iv: IV,
      plain: new Uint8Array(foreign),
    });

    expect(sealed.cipherText.length).toBe(4);
  });

  test('a shared buffer made in another realm is refused too', async () => {
    const foreign: unknown = vm.runInNewContext('new SharedArrayBuffer(4)');

    if (!types.isSharedArrayBuffer(foreign)) {
      throw new TypeError('the other realm did not answer a SharedArrayBuffer');
    }

    expect(foreign instanceof SharedArrayBuffer).toBe(false);

    const message = await Rejection.messageOf({
      promise: AesEngine.seal({
        algorithm: 'aes-256-gcm',
        key: KEY,
        iv: IV,
        plain: new Uint8Array(foreign),
      }),
    });

    expect(message).toContain('plain must not be backed by a SharedArrayBuffer');
  });

  test('open names the cipher text it refuses', async () => {
    const message = await Rejection.messageOf({
      promise: AesEngine.open({
        algorithm: 'aes-256-cbc',
        key: KEY,
        iv: IV,
        cipherText: new Uint8Array(new SharedArrayBuffer(16)),
        authTag: null,
      }),
    });

    expect(message).toContain('cipherText must not be backed by a SharedArrayBuffer');
  });

  test('a Buffer and a plain Uint8Array round-trip', async () => {
    const sealed = await AesEngine.seal({
      algorithm: 'aes-256-gcm',
      key: Buffer.from(KEY),
      iv: IV,
      plain: Buffer.from('hello'),
    });
    const opened = await AesEngine.open({
      algorithm: 'aes-256-gcm',
      key: KEY,
      iv: IV,
      cipherText: sealed.cipherText,
      authTag: sealed.authTag,
    });

    expect(Buffer.from(opened).toString()).toBe('hello');
  });
});
