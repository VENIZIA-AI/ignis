/** The shared pipeline with axios as the client: the same status check, schema, defaults, hooks and retries. */

import { DurationUnits } from '#src/common/constants/duration';
import {
  AxiosFetcher,
  AxiosNetworkRequest,
  type IAxiosNetworkRequestOptions,
  type IAxiosRequestOptions,
} from '#src/modules/network/http-request/fetcher/axios-fetcher';
import { FetchSchemaError } from '#src/modules/network/http-request/fetcher/common/errors';
import { URLFetchError } from '#src/modules/network/url/safety/common/errors';
import type { IRetryBackoffOptions } from '#src/modules/retry/common/types';
import { Rejection } from '@venizia/dev-configs/testing';
import { afterAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';

const hits: Array<{ path: string; headers: Headers; body: string }> = [];

let flaky = 0;

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    const body = await request.text();
    hits.push({ path: pathname, headers: request.headers, body });

    switch (pathname) {
      case '/user': {
        return Response.json({ id: 7, name: 'Ada' });
      }
      case '/wrong': {
        return Response.json({ id: 'x', secret: 'top-secret-value' });
      }
      case '/404': {
        return Response.json({ error: 'missing' }, { status: 404 });
      }
      case '/flaky': {
        flaky += 1;

        return flaky < 3 ? new Response('no', { status: 503 }) : new Response('yes');
      }
      case '/slow': {
        await Bun.sleep(300);

        return new Response('late');
      }
      case '/redirect': {
        return new Response(null, { status: 302, headers: { location: '/user' } });
      }
      default: {
        return new Response('plain');
      }
    }
  },
});

const base = `http://127.0.0.1:${server.port}`;

const User = z.object({ id: z.number(), name: z.string() });

const FAST: IRetryBackoffOptions = {
  initialDelay: { value: 1, unit: DurationUnits.MILLISECOND },
  maxDelay: { value: 2, unit: DurationUnits.MILLISECOND },
};

afterAll(async () => {
  await server.stop(true);
});

describe('AxiosFetcher - the pipeline', () => {
  test('a 2xx answers the AxiosResponse, with the parsed json in data', async () => {
    const fetcher = new AxiosFetcher({ name: 'a' });
    const response = await fetcher.get({ url: `${base}/user` });

    expect(response.status).toBe(200);
    expect(response.data).toEqual({ id: 7, name: 'Ada' });
  });

  test('any other status throws a URLFetchError<AxiosResponse>; acceptStatus is the opt-out', async () => {
    const fetcher = new AxiosFetcher({ name: 'a' });
    const error = await Rejection.of({ task: fetcher.get({ url: `${base}/404` }) });

    expect(URLFetchError.is(error)).toBe(true);
    expect((error as URLFetchError<unknown>).status).toBe(404);
    expect((error as URLFetchError<unknown>).headers.get('content-type')).toContain('json');

    const accepted = await fetcher.get({
      url: `${base}/404`,
      acceptStatus: (status) => {
        return status === 404;
      },
    });
    expect(accepted.status).toBe(404);
  });

  test('a schema answers { data, status, headers, response }, and a mismatch is a FetchSchemaError without the body', async () => {
    const fetcher = new AxiosFetcher({ name: 'a' });
    const parsed = await fetcher.get({ url: `${base}/user`, schema: User });

    expect(parsed.data.name).toBe('Ada');
    expect(parsed.response.status).toBe(200);

    const error = await Rejection.of({
      task: fetcher.get({ url: `${base}/wrong`, schema: User }),
    });

    expect(FetchSchemaError.is(error)).toBe(true);
    expect((error as FetchSchemaError).message).not.toContain('top-secret-value');
  });

  test('send has no type argument: the data is unknown until a schema says otherwise', async () => {
    const fetcher = new AxiosFetcher({ name: 'a' });
    const response = await fetcher.send({ url: `${base}/user` });
    const data: unknown = response.data;

    expect(data).toEqual({ id: 7, name: 'Ada' });
  });

  test('defaults: headers merge per header, a null removes one, a timeout applies per attempt', async () => {
    const fetcher = new AxiosFetcher({
      name: 'a',
      defaults: {
        headers: { 'x-app': 'one', 'x-gone': 'here' },
        timeout: { value: 50, unit: DurationUnits.MILLISECOND },
      },
    });

    const error = await Rejection.of({
      task: fetcher.get({ url: `${base}/slow` }),
    });
    expect((error as DOMException).name).toBe('TimeoutError');

    await fetcher.get({ url: `${base}/user`, headers: { 'x-gone': null, 'x-call': '2' } });
    const hit = hits[hits.length - 1];

    expect(hit.headers.get('x-app')).toBe('one');
    expect(hit.headers.get('x-call')).toBe('2');
    expect(hit.headers.get('x-gone')).toBeNull();
  });

  test('hooks: onRequest per attempt, onResponse per attempt, onError once; retry reuses the shared helper', async () => {
    flaky = 0;
    const events: string[] = [];
    const fetcher = new AxiosFetcher({
      name: 'a',
      hooks: {
        onRequest: ({ attempt, headers }) => {
          events.push(`request ${attempt}`);
          headers.set('x-attempt', String(attempt));
        },
        onResponse: ({ status }) => {
          events.push(`response ${status}`);
        },
        onError: () => {
          events.push('error');
        },
      },
    });

    const response = await fetcher.get({
      url: `${base}/flaky`,
      retry: { maxAttempts: 3, backoff: FAST },
    });

    expect(response.data).toBe('yes');
    expect(events).toEqual([
      'request 1',
      'response 503',
      'request 2',
      'response 503',
      'request 3',
      'response 200',
    ]);
    expect(hits[hits.length - 1].headers.get('x-attempt')).toBe('3');

    await Rejection.of({ task: fetcher.get({ url: `${base}/404` }) });
    expect(
      events.filter((event) => {
        return event === 'error';
      }),
    ).toHaveLength(1);
  });

  test('maxRedirects: 0 hands back the 3xx as a URLFetchError, a positive one walks by hand', async () => {
    const fetcher = new AxiosFetcher({ name: 'a' });
    const error = await Rejection.of({
      task: fetcher.get({ url: `${base}/redirect`, maxRedirects: 0 }),
    });

    expect((error as URLFetchError<unknown>).status).toBe(302);
    expect((error as URLFetchError<unknown>).location).toBe('/user');

    const followed = await fetcher.get({ url: `${base}/redirect`, maxRedirects: 2 });
    expect(followed.data).toEqual({ id: 7, name: 'Ada' });
  });

  test('a guarded call without the engine says what to pass', async () => {
    const fetcher = new AxiosFetcher({ name: 'a' });
    const error = await Rejection.of({
      task: fetcher.get({ url: `${base}/user`, guard: {} }),
    });

    expect((error as Error).message).toContain('guardEngine: URLGuard');
  });

  test('a caller agent is refused with a guard: it could connect elsewhere than the vetted address', async () => {
    const engine = {
      createRoute: () => {
        return {
          vet: async () => {
            return { url: new URL(`${base}/user`), addresses: ['127.0.0.1'] };
          },
        };
      },
    };
    const fetcher = new AxiosFetcher({ name: 'a', guardEngine: engine });
    const error = await Rejection.of({
      task: fetcher.get({ url: `${base}/user`, guard: {}, httpAgent: {} }),
    });

    expect((error as Error).message).toContain('cannot set httpAgent');
  });
});

describe('AxiosNetworkRequest', () => {
  test('keeps its defaults: a json content type and a 60s timeout, and a 404 now throws', async () => {
    const request = new AxiosNetworkRequest({
      name: 'a',
      networkOptions: { baseURL: base },
    });
    const fetcher = request.getNetworkService();

    await fetcher.get({ url: request.getRequestURL({ paths: ['user'] }) });
    expect(hits[hits.length - 1].headers.get('content-type')).toContain('application/json');

    const error = await Rejection.of({
      task: fetcher.get({ url: request.getRequestURL({ paths: ['404'] }) }),
    });
    expect(URLFetchError.is(error)).toBe(true);
  });
});

describe('IAxiosRequestOptions - the body is sent from body', () => {
  test('an axios data is a type error, not a silently dropped field', () => {
    const options: IAxiosRequestOptions = {
      url: 'http://127.0.0.1/user',
      // @ts-expect-error - pass body: data would be dropped
      data: { name: 'Ada' },
    };

    expect(options.url).toBe('http://127.0.0.1/user');
  });
});

describe('AxiosNetworkRequest and AxiosFetcher - data is not an option anywhere', () => {
  test('networkOptions and defaultConfigs refuse an axios data', () => {
    const networkOptions: IAxiosNetworkRequestOptions['networkOptions'] = {
      // @ts-expect-error - every call sends its own body, so a default data would be overwritten
      data: {},
    };
    const defaultConfigs: ConstructorParameters<typeof AxiosFetcher>[0]['defaultConfigs'] = {
      // @ts-expect-error - same for the fetcher's default configs
      data: {},
    };

    expect([networkOptions, defaultConfigs]).toHaveLength(2);
  });

  test('validateStatus and paramsSerializer are type errors on a call and on the defaults', () => {
    const call: IAxiosRequestOptions = {
      url: 'http://127.0.0.1/user',
      // @ts-expect-error - which statuses throw is acceptStatus
      validateStatus: () => {
        return true;
      },
      // @ts-expect-error - params are written into the url by the pipeline
      paramsSerializer: {
        serialize: () => {
          return '';
        },
      },
    };
    const networkOptions: IAxiosNetworkRequestOptions['networkOptions'] = {
      // @ts-expect-error - which statuses throw is acceptStatus
      validateStatus: () => {
        return true;
      },
    };

    expect([call, networkOptions]).toHaveLength(2);
  });

  test('a timeout rejects with a TimeoutError, not an AxiosError', async () => {
    const fetcher = new AxiosFetcher({ name: 'timeout', defaultConfigs: {} });
    const error = await Rejection.of({
      task: fetcher.get({
        url: `${base}/slow`,
        timeout: { value: 50, unit: DurationUnits.MILLISECOND },
      }),
    });

    expect(error).toMatchObject({ name: 'TimeoutError' });
  });
});
