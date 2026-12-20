import { AesEngine } from '#src/modules/crypto/algorithms/aes.engine';
import { describe, expect, test } from 'bun:test';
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

  test('the key, the IV and the input are checked the same way', async () => {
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

  test('bytes made in another realm are accepted: their buffer is no instance of this realm ArrayBuffer', async () => {
    const foreign: unknown = vm.runInNewContext('new Uint8Array([1, 2, 3, 4])');

    if (!(foreign instanceof Uint8Array) && !ArrayBuffer.isView(foreign)) {
      throw new TypeError('the other realm did not answer bytes');
    }

    expect(foreign instanceof Uint8Array).toBe(false);

    const sealed = await AesEngine.seal({
      algorithm: 'aes-256-gcm',
      key: KEY,
      iv: IV,
      plain: new Uint8Array(foreign.buffer),
    });

    expect(sealed.cipherText.length).toBe(4);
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
