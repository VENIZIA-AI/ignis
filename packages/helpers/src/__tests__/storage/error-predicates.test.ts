import { StorageResult } from '#src/modules/storage/common/storage-result';
import { describe, expect, test } from 'bun:test';

describe('StorageResult error predicates', () => {
  test('isNotFoundError reads the status, the code or the name', () => {
    const notFoundErrors = [
      { statusCode: 404 },
      { status: 404 },
      { code: 'NoSuchKey' },
      { name: 'NotFound' },
      Object.assign(new Error('gone'), { code: 'NoSuchBucket' }),
    ];

    for (const error of notFoundErrors) {
      expect(StorageResult.isNotFoundError({ error })).toBe(true);
    }

    for (const error of [undefined, null, 404, 'NoSuchKey', {}, { status: '404' }, { code: 1 }]) {
      expect(StorageResult.isNotFoundError({ error })).toBe(false);
    }
  });

  test('isPreconditionFailedError reads the status', () => {
    expect(StorageResult.isPreconditionFailedError({ error: { statusCode: 412 } })).toBe(true);
    expect(StorageResult.isPreconditionFailedError({ error: { status: 412 } })).toBe(true);

    for (const error of [undefined, null, 412, {}, { status: 404 }]) {
      expect(StorageResult.isPreconditionFailedError({ error })).toBe(false);
    }
  });
});
