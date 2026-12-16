import { HttpResponseReader } from '@/modules/network/http-request/fetcher/common/response-reader';
import { NativeFetcher } from '@/modules/network/http-request/fetcher/native-fetcher';
import { UrlFetchError } from '@/modules/network/utilities/url-safety/common/errors';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import { afterAll, describe, expect, test } from 'bun:test';

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: () => {
    return Response.json(
      { message: 'raw', normalized: { text: 'Name is required', code: 'validation.required' } },
      { status: 422 },
    );
  },
});

afterAll(async () => {
  await server.stop(true);
});

describe('HttpResponseReader.fromFetchError', () => {
  test("reads the server's envelope from the body a fetcher's refused answer kept", async () => {
    const failure = await RejectionUtility.rejectionOf({
      task: new NativeFetcher({ name: 'n' }).get({ url: `http://127.0.0.1:${server.port}/` }),
    });

    if (!(failure instanceof UrlFetchError)) {
      throw new Error('expected a UrlFetchError');
    }

    const error = await HttpResponseReader.fromFetchError({
      error: failure,
      context: '[Client][write] 422 | /tickets',
    });

    expect(error.statusCode).toBe(422);
    expect(error.normalized.text).toBe('Name is required');
    expect(error.normalized.code).toBe('validation.required');
  });

  test("without context, the error from a fetcher's refused answer has the server's text as message", async () => {
    const failure = await RejectionUtility.rejectionOf({
      task: new NativeFetcher({ name: 'n' }).get({ url: `http://127.0.0.1:${server.port}/` }),
    });

    if (!(failure instanceof UrlFetchError)) {
      throw new Error('expected a UrlFetchError');
    }

    const error = await HttpResponseReader.fromFetchError({
      error: failure,
    });

    expect(error.message).toBe('Name is required');
  });

  test('an error that kept no body is described by its status alone', async () => {
    const error = await HttpResponseReader.fromFetchError({
      error: new UrlFetchError({ message: 'x', status: 503, url: 'http://x' }),
      context: '[Client][read] 503 | /tickets',
    });

    expect(error.statusCode).toBe(503);
    expect(error.normalized.text).toBe('HTTP 503');
  });

  test('a hand-built error with a status no Response takes (0) is a bad gateway, not a RangeError', async () => {
    const error = await HttpResponseReader.fromFetchError({
      error: new UrlFetchError({ message: 'x', status: 0, url: 'http://x' }),
      context: '[Client][read] 0 | /tickets',
    });

    expect(error.statusCode).toBe(502);
  });
});
