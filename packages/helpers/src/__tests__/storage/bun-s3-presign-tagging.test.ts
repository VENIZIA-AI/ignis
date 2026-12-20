/** BunS3Helper - presignPut/presignGet (real S3Client, no network) and getObjectTags/replaceObjectTags (stubbed fetch) (Task 4) */

import { DurationUnits } from '#src/common/index';
import { BunS3Helper } from '#src/modules/storage/bun-s3/index';
import { StoragePresignDefaults, StorageResult } from '#src/modules/storage/common/index';
import { afterEach, describe, expect, test } from 'bun:test';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

/** Replaces `fetch` with `handler`; the replacement keeps the real `preconnect` so it still has the full `typeof fetch` shape. */
const stubFetch = (
  handler: (input: Parameters<typeof fetch>[0], init?: RequestInit) => Promise<Response>,
) => {
  globalThis.fetch = Object.assign(handler, { preconnect: originalFetch.preconnect });
};

const buildHelper = (): BunS3Helper => {
  return new BunS3Helper({
    accessKey: 'test-access-key',
    secretKey: 'test-secret-key',
    // Unreachable on purpose - fact 1 says presign signs locally with no network call.
    endpoint: { default: 'http://127.0.0.1:1' },
  });
};

describe('BunS3Helper.presignPut / presignGet - real S3Client, unreachable endpoint', () => {
  test('presignPut embeds the bucket and key in the path, and honors the caller expiresIn', async () => {
    const url = await buildHelper().presignPut({
      bucket: { name: 'assets' },
      object: { key: 'reports/q1.csv' },
      expiresIn: { unit: DurationUnits.SECOND, value: 120 },
    });

    expect(url).toContain('/assets/reports/q1.csv');
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('120');
  });

  test('presignPut without expiresIn falls back to the PUT default constant', async () => {
    const url = await buildHelper().presignPut({
      bucket: { name: 'assets' },
      object: { key: 'file.png' },
    });

    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe(
      String(
        StorageResult.toExpirySeconds({
          expiresIn: StoragePresignDefaults.PUT_EXPIRES_IN,
          operation: 'test',
        }),
      ),
    );
  });

  test('presignPut never sets response-content-type - fact 2 says it is a no-op on PUT', async () => {
    const url = await buildHelper().presignPut({
      bucket: { name: 'assets' },
      object: { key: 'file.png' },
    });

    expect(new URL(url).searchParams.has('response-content-type')).toBe(false);
  });

  test('presignGet embeds the bucket and key, and honors the caller expiresIn', async () => {
    const url = await buildHelper().presignGet({
      bucket: { name: 'assets' },
      object: { key: 'reports/q1.csv' },
      expiresIn: { unit: DurationUnits.SECOND, value: 30 },
    });

    expect(url).toContain('/assets/reports/q1.csv');
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('30');
  });

  test('presignGet without expiresIn falls back to the GET default constant', async () => {
    const url = await buildHelper().presignGet({
      bucket: { name: 'assets' },
      object: { key: 'file.png' },
    });

    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe(
      String(
        StorageResult.toExpirySeconds({
          expiresIn: StoragePresignDefaults.GET_EXPIRES_IN,
          operation: 'test',
        }),
      ),
    );
  });

  test('presignGet with responseContentType sets the response-content-type override', async () => {
    const url = await buildHelper().presignGet({
      bucket: { name: 'assets' },
      object: { key: 'file.png' },
      responseContentType: 'image/png',
    });

    expect(new URL(url).searchParams.get('response-content-type')).toBe('image/png');
  });
});

describe('BunS3Helper.getObjectTags / replaceObjectTags - stubbed fetch', () => {
  test('getObjectTags sends GET with the tagging query and parses the response', async () => {
    let capturedURL = '';
    let capturedMethod = '';

    stubFetch((input, init) => {
      capturedURL = String(input);
      capturedMethod = init?.method ?? '';
      const xml =
        '<Tagging><TagSet><Tag><Key>temp</Key><Value>true</Value></Tag></TagSet></Tagging>';

      return Promise.resolve(new Response(xml, { status: 200 }));
    });

    const tags = await buildHelper().getObjectTags({
      bucket: { name: 'assets' },
      object: { key: 'file.png' },
    });

    expect(capturedMethod).toBe('GET');
    expect(capturedURL).toContain('/assets/file.png');
    expect(capturedURL.endsWith('?tagging=')).toBe(true);
    expect(tags).toEqual({ temp: 'true' });
  });

  test('getObjectTags returns an empty object on a 404 - not a throw', async () => {
    stubFetch(() => {
      return Promise.resolve(new Response('', { status: 404 }));
    });

    const tags = await buildHelper().getObjectTags({
      bucket: { name: 'assets' },
      object: { key: 'missing.png' },
    });

    expect(tags).toEqual({});
  });

  test('getObjectTags throws a getError carrying the status and body on a 500', async () => {
    stubFetch(() => {
      return Promise.resolve(new Response('internal error', { status: 500 }));
    });

    let error: unknown;

    try {
      await buildHelper().getObjectTags({
        bucket: { name: 'assets' },
        object: { key: 'file.png' },
      });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('500');
    expect((error as Error).message).toContain('internal error');
  });

  test('replaceObjectTags sends PUT with the tagging query and the built XML body', async () => {
    let capturedURL = '';
    let capturedMethod = '';
    let capturedBody = '';

    stubFetch((input, init) => {
      capturedURL = String(input);
      capturedMethod = init?.method ?? '';
      capturedBody = String(init?.body ?? '');

      return Promise.resolve(new Response('', { status: 200 }));
    });

    await buildHelper().replaceObjectTags({
      bucket: { name: 'assets' },
      object: { key: 'file.png' },
      tags: { temp: 'true' },
    });

    expect(capturedMethod).toBe('PUT');
    expect(capturedURL).toContain('/assets/file.png');
    expect(capturedURL.endsWith('?tagging=')).toBe(true);
    expect(capturedBody).toBe(
      '<Tagging><TagSet><Tag><Key>temp</Key><Value>true</Value></Tag></TagSet></Tagging>',
    );
  });

  test('replaceObjectTags throws a getError carrying the status and body on a non-2xx response', async () => {
    stubFetch(() => {
      return Promise.resolve(new Response('denied', { status: 403 }));
    });

    let error: unknown;

    try {
      await buildHelper().replaceObjectTags({
        bucket: { name: 'assets' },
        object: { key: 'file.png' },
        tags: {},
      });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('403');
    expect((error as Error).message).toContain('denied');
  });
});
