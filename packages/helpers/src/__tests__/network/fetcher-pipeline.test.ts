/**
 * The pipeline every fetcher shares, over a real HTTP server on loopback: the status check, the schema, `acceptStatus`,
 * `defaults`, the three hooks, retries, the body cap, the deadline and the caller's signal. The guard has its own files.
 */

import { DurationUnits } from '#src/common/constants/duration';
import { SizeUnits } from '#src/common/constants/size';
import { FetchSchemaError } from '#src/modules/network/http-request/fetcher/common/errors';
import { NativeFetcher } from '#src/modules/network/http-request/fetcher/native-fetcher';
import { URLFetchError } from '#src/modules/network/url/safety/common/errors';
import type { IRetryBackoffOptions } from '#src/modules/retry/common/types';
import { Rejection } from '@venizia/dev-configs/testing';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { z } from 'zod';

interface IHit {
  method: string;
  path: string;
  headers: Headers;
  body: string;
}

const hits: IHit[] = [];

const counters = new Map<string, number>();

/** Counts the visits to `path`, so a route can fail the first times and then answer. */
const visit = (path: string): number => {
  const count = (counters.get(path) ?? 0) + 1;
  counters.set(path, count);

  return count;
};

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: async (request) => {
    const url = new URL(request.url);
    const path = url.pathname;
    const body = await request.text();
    hits.push({
      method: request.method,
      path,
      headers: request.headers,
      body,
    });

    switch (path) {
      case '/user': {
        return Response.json({ id: 7, name: 'Ada' });
      }
      case '/wrong': {
        return Response.json({ id: 'not-a-number', secret: 'top-secret-value' });
      }
      case '/html': {
        return new Response('<html>nope</html>', { headers: { 'content-type': 'text/html' } });
      }
      case '/empty': {
        return new Response(null, { status: 200 });
      }
      case '/404': {
        return Response.json({ error: 'missing' }, { status: 404 });
      }
      case '/503': {
        return new Response('down', { status: 503, headers: { 'retry-after': '0' } });
      }
      case '/flaky': {
        return visit(path) < 3 ? new Response('no', { status: 503 }) : new Response('yes');
      }
      case '/flaky-429': {
        return visit(path) < 2
          ? new Response('slow down', { status: 429, headers: { 'retry-after': '1' } })
          : new Response('ok');
      }
      case '/huge-retry-after': {
        return new Response('slow down', {
          status: 429,
          headers: { 'retry-after': '10000000000000' },
        });
      }
      case '/post-flaky': {
        return visit(path) < 2 ? new Response('no', { status: 500 }) : new Response('created');
      }
      case '/slow': {
        await Bun.sleep(300);

        return new Response('late');
      }
      case '/big': {
        return new Response('x'.repeat(5000));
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

const lastHit = () => {
  return hits[hits.length - 1];
};

beforeAll(() => {
  hits.length = 0;
});

afterAll(async () => {
  await server.stop(true);
});

const buildFetcher = (opts?: ConstructorParameters<typeof NativeFetcher>[0]) => {
  return new NativeFetcher(opts ?? { name: 'pipeline' });
};

const User = z.object({ id: z.number(), name: z.string() });

describe('the status check', () => {
  test('a 2xx answers the raw Response, as it always did', async () => {
    const response = await buildFetcher().get({ url: `${base}/user` });

    expect(response).toBeInstanceOf(Response);
    const json: unknown = await response.json();
    expect(json).toEqual({ id: 7, name: 'Ada' });
  });

  test('any other status throws a URLFetchError with the status, the url, the headers and the response', async () => {
    const fetcher = buildFetcher();
    const error = await Rejection.of({ task: fetcher.get({ url: `${base}/404` }) });

    expect(URLFetchError.is(error)).toBe(true);
    const typed = error as URLFetchError;
    expect(typed.status).toBe(404);
    expect(typed.url).toBe(`${base}/404`);
    expect(typed.headers.get('content-type')).toContain('json');
    expect(typed.response?.status).toBe(404);
    expect(typed.statusCode).toBe(400);
  });

  test('acceptStatus is the one opt-out: a 404 can be data', async () => {
    const response = await buildFetcher().get({
      url: `${base}/404`,
      acceptStatus: (status) => {
        return status === 404 || status < 300;
      },
    });

    expect(response.status).toBe(404);
    const json: unknown = await response.json();
    expect(json).toEqual({ error: 'missing' });
  });

  test('a 3xx the client followed is judged on its final answer', async () => {
    const response = await buildFetcher().get({ url: `${base}/redirect` });

    const json: unknown = await response.json();
    expect(json).toEqual({ id: 7, name: 'Ada' });
  });
});

describe('the schema', () => {
  test('a body that fits answers { data, status, headers, response } with the type z.infer gives', async () => {
    const parsed = await buildFetcher().get({ url: `${base}/user`, schema: User });
    const name: string = parsed.data.name;

    expect(name).toBe('Ada');
    expect(parsed.data.id).toBe(7);
    expect(parsed.status).toBe(200);
    expect(parsed.headers.get('content-type')).toContain('json');
    expect(parsed.response).toBeInstanceOf(Response);
  });

  test('every verb and send take a schema', async () => {
    const fetcher = buildFetcher();
    const sent = await fetcher.send({ url: `${base}/user`, schema: User });
    const posted = await fetcher.post({ url: `${base}/user`, schema: User });
    const put = await fetcher.put({ url: `${base}/user`, schema: User });
    const patched = await fetcher.patch({ url: `${base}/user`, schema: User });
    const deleted = await fetcher.delete({ url: `${base}/user`, schema: User });
    const queried = await fetcher.query({ url: `${base}/user`, schema: User });

    for (const parsed of [sent, posted, put, patched, deleted, queried]) {
      expect(parsed.data.id).toBe(7);
    }
  });

  test('a mismatch is a FetchSchemaError (502) naming paths and rules, never the body', async () => {
    const error = await Rejection.of({
      task: buildFetcher().get({ url: `${base}/wrong`, schema: User }),
    });

    expect(FetchSchemaError.is(error)).toBe(true);
    const typed = error as FetchSchemaError;
    expect(typed.statusCode).toBe(502);
    expect(typed.status).toBe(200);
    expect(
      typed.issues.map((issue) => {
        return issue.path.join('.');
      }),
    ).toContain('id');
    expect(typed.message).not.toContain('top-secret-value');
    expect(JSON.stringify(typed.issues)).not.toContain('top-secret-value');
  });

  test('a body that is not JSON, and an empty one, are mismatches too', async () => {
    const fetcher = buildFetcher();
    const notJSON = await Rejection.of({
      task: fetcher.get({ url: `${base}/html`, schema: User }),
    });
    const empty = await Rejection.of({
      task: fetcher.get({ url: `${base}/empty`, schema: User }),
    });

    expect(FetchSchemaError.is(notJSON)).toBe(true);
    expect((notJSON as FetchSchemaError).issues[0].code).toBe('invalid_json');
    expect(FetchSchemaError.is(empty)).toBe(true);
  });

  test('without a schema nothing is parsed and the raw response is returned', async () => {
    const response = await buildFetcher().get({ url: `${base}/wrong` });

    expect(response.status).toBe(200);
  });
});

describe('defaults', () => {
  test('headers merge per header with the call winning, and null removes a default', async () => {
    const fetcher = buildFetcher({
      name: 'defaults',
      defaults: { headers: { 'x-app': 'one', 'x-gone': 'here' } },
    });

    await fetcher.get({
      url: `${base}/user`,
      headers: { 'x-call': 'two', 'x-gone': null, 'X-App': 'three' },
    });

    expect(lastHit().headers.get('x-app')).toBe('three');
    expect(lastHit().headers.get('x-call')).toBe('two');
    expect(lastHit().headers.get('x-gone')).toBeNull();
  });

  test('a default timeout applies, and a call timeout replaces it', async () => {
    const fetcher = buildFetcher({
      name: 'timeout',
      defaults: { timeout: { value: 50, unit: DurationUnits.MILLISECOND } },
    });

    const timedOut = await Rejection.of({
      task: fetcher.get({ url: `${base}/slow` }),
    });
    expect(timedOut).toBeInstanceOf(DOMException);
    expect((timedOut as DOMException).name).toBe('TimeoutError');

    const response = await fetcher.get({
      url: `${base}/slow`,
      timeout: { value: 2000, unit: DurationUnits.MILLISECOND },
    });
    const body = await response.text();
    expect(body).toBe('late');
  });

  test('a default retry applies, and a call can stop it with maxAttempts: 1', async () => {
    counters.delete('/flaky');
    const fetcher = buildFetcher({
      name: 'retry-defaults',
      defaults: {
        retry: {
          maxAttempts: 4,
          backoff: {
            initialDelay: { value: 1, unit: DurationUnits.MILLISECOND },
            maxDelay: { value: 2, unit: DurationUnits.MILLISECOND },
          },
        },
      },
    });

    const response = await fetcher.get({ url: `${base}/flaky` });
    const body = await response.text();
    expect(body).toBe('yes');

    counters.delete('/flaky');
    const stopped = await Rejection.of({
      task: fetcher.get({ url: `${base}/flaky`, retry: { maxAttempts: 1 } }),
    });
    expect(URLFetchError.is(stopped)).toBe(true);
  });

  test('a default maxSize applies to the body', async () => {
    const fetcher = buildFetcher({
      name: 'cap',
      defaults: { maxSize: { value: 100, unit: SizeUnits.BYTE } },
    });

    const error = await Rejection.of({ task: fetcher.get({ url: `${base}/big` }) });

    expect(error instanceof Error ? error.message : String(error)).toContain(
      'Body exceeds the cap',
    );
  });
});

describe('hooks', () => {
  test('onRequest runs before every send, and what it sets on the headers is sent', async () => {
    let calls = 0;
    const fetcher = buildFetcher({
      name: 'hooks',
      hooks: {
        onRequest: ({ headers, method, url, attempt }) => {
          calls += 1;
          headers.set('x-signed', `${method} ${new URL(url).pathname} #${attempt}`);
        },
      },
    });

    await fetcher.get({ url: `${base}/user` });

    expect(calls).toBe(1);
    expect(lastHit().headers.get('x-signed')).toBe('GET /user #1');
  });

  test('onRequest runs again for each retry attempt, so a signature is fresh', async () => {
    counters.delete('/flaky');
    const signed: string[] = [];
    const fetcher = buildFetcher({
      name: 'hooks-retry',
      hooks: {
        onRequest: ({ headers, attempt }) => {
          headers.set('x-attempt', String(attempt));
          signed.push(`attempt ${attempt}`);
        },
      },
    });

    await fetcher.get({
      url: `${base}/flaky`,
      retry: {
        maxAttempts: 3,
        backoff: {
          initialDelay: { value: 1, unit: DurationUnits.MILLISECOND },
          maxDelay: { value: 2, unit: DurationUnits.MILLISECOND },
        },
      },
    });

    expect(signed).toEqual(['attempt 1', 'attempt 2', 'attempt 3']);
    expect(lastHit().headers.get('x-attempt')).toBe('3');
  });

  test('the url of the request cannot be assigned: a hook cannot send the call elsewhere', async () => {
    const fetcher = buildFetcher({
      name: 'hooks-url',
      hooks: {
        onRequest: (request) => {
          Reflect.set(request, 'url', 'http://evil.test/');

          if (request.url !== `${base}/user`) {
            throw new Error('the url changed');
          }
        },
      },
    });

    const before = hits.length;
    const response = await fetcher.get({ url: `${base}/user` });

    expect(response.status).toBe(200);
    expect(hits.length).toBe(before + 1);
    expect(lastHit().path).toBe('/user');
  });

  test('onResponse runs once per attempt, before the status check and the schema', async () => {
    const seen: number[] = [];
    const fetcher = buildFetcher({
      name: 'hooks-response',
      hooks: {
        onResponse: ({ status, headers, duration }) => {
          seen.push(status);
          expect(headers).toBeInstanceOf(Headers);
          expect(duration.unit).toBe(DurationUnits.MILLISECOND);
          expect(duration.value).toBeGreaterThanOrEqual(0);
        },
      },
    });

    await Rejection.of({ task: fetcher.get({ url: `${base}/404` }) });
    await Rejection.of({
      task: fetcher.get({ url: `${base}/wrong`, schema: User }),
    });

    expect(seen).toEqual([404, 200]);
  });

  test('onError runs once with the final error, which is then rethrown', async () => {
    counters.delete('/flaky');
    const errors: unknown[] = [];
    const fetcher = buildFetcher({
      name: 'hooks-error',
      hooks: {
        onError: ({ error, attempt }) => {
          errors.push([error, attempt]);
        },
      },
    });

    const failure = await Rejection.of({
      task: fetcher.get({
        url: `${base}/503`,
        retry: {
          maxAttempts: 2,
          backoff: {
            initialDelay: { value: 1, unit: DurationUnits.MILLISECOND },
            maxDelay: { value: 2, unit: DurationUnits.MILLISECOND },
          },
        },
      }),
    });

    expect(URLFetchError.is(failure)).toBe(true);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toEqual([failure, 2]);
  });

  test('onError sees a timeout, a network failure and a schema mismatch', async () => {
    const errorNames: string[] = [];
    const fetcher = buildFetcher({
      name: 'hooks-errorNames',
      hooks: {
        onError: ({ error }) => {
          errorNames.push(
            error instanceof Error || error instanceof DOMException ? error.name : 'other',
          );
        },
      },
    });

    await Rejection.of({
      task: fetcher.get({
        url: `${base}/slow`,
        timeout: { value: 20, unit: DurationUnits.MILLISECOND },
      }),
    });
    await Rejection.of({ task: fetcher.get({ url: 'http://127.0.0.1:1/' }) });
    await Rejection.of({
      task: fetcher.get({ url: `${base}/wrong`, schema: User }),
    });

    expect(errorNames[0]).toBe('TimeoutError');
    expect(errorNames).toHaveLength(3);
    expect(errorNames[2]).toBe('FetchSchemaError');
  });

  test('a hook that throws fails the call, and onError sees that failure', async () => {
    const seen: string[] = [];
    const fetcher = buildFetcher({
      name: 'hooks-throw',
      hooks: {
        onRequest: () => {
          throw new Error('cannot sign');
        },
        onError: ({ error }) => {
          seen.push((error as Error).message);
        },
      },
    });

    const failure = await Rejection.of({
      task: fetcher.get({ url: `${base}/user` }),
    });

    expect((failure as Error).message).toBe('cannot sign');
    expect(seen).toEqual(['cannot sign']);
  });
});

describe('retry', () => {
  const FAST: IRetryBackoffOptions = {
    initialDelay: { value: 1, unit: DurationUnits.MILLISECOND },
    maxDelay: { value: 2, unit: DurationUnits.MILLISECOND },
  };

  test('a 5xx is retried until it answers', async () => {
    counters.delete('/flaky');
    const retries: number[] = [];

    const response = await buildFetcher().get({
      url: `${base}/flaky`,
      retry: {
        maxAttempts: 3,
        backoff: FAST,
        onRetry: ({ attempt }) => {
          retries.push(attempt);
        },
      },
    });

    const body = await response.text();
    expect(body).toBe('yes');
    expect(retries).toEqual([1, 2]);
  });

  test('a 4xx, a 3xx the caller does not accept and a schema mismatch are not retried', async () => {
    const fetcher = buildFetcher();
    const before = hits.length;

    await Rejection.of({
      task: fetcher.get({ url: `${base}/404`, retry: { maxAttempts: 3, backoff: FAST } }),
    });
    await Rejection.of({
      task: fetcher.get({
        url: `${base}/redirect`,
        maxRedirects: 0,
        retry: { maxAttempts: 3, backoff: FAST },
      }),
    });
    await Rejection.of({
      task: fetcher.get({
        url: `${base}/wrong`,
        schema: User,
        retry: { maxAttempts: 3, backoff: FAST },
      }),
    });

    expect(hits.length - before).toBe(3);
  });

  test('a timeout and a network error are retried', async () => {
    const attempts: number[] = [];
    const error = await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/slow`,
        timeout: { value: 20, unit: DurationUnits.MILLISECOND },
        retry: {
          maxAttempts: 3,
          backoff: FAST,
          onRetry: ({ attempt }) => {
            attempts.push(attempt);
          },
        },
      }),
    });

    expect((error as DOMException).name).toBe('TimeoutError');
    expect(attempts).toEqual([1, 2]);

    const network: number[] = [];
    await Rejection.of({
      task: buildFetcher().get({
        url: 'http://127.0.0.1:1/',
        retry: {
          maxAttempts: 2,
          backoff: FAST,
          onRetry: ({ attempt }) => {
            network.push(attempt);
          },
        },
      }),
    });
    expect(network).toEqual([1]);
  });

  test('a 429 Retry-After is honoured as the least wait, inside the total budget', async () => {
    counters.delete('/flaky-429');
    const delays: number[] = [];
    const startedAt = Date.now();

    const response = await buildFetcher().get({
      url: `${base}/flaky-429`,
      retry: {
        maxAttempts: 2,
        backoff: {
          initialDelay: { value: 1, unit: DurationUnits.MILLISECOND },
          maxDelay: { value: 5000, unit: DurationUnits.MILLISECOND },
        },
        onRetry: ({ nextDelay }) => {
          delays.push(nextDelay.value);
        },
      },
    });

    const body = await response.text();
    expect(body).toBe('ok');
    expect(delays).toEqual([1000]);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(950);
  });

  test('a Retry-After that does not fit maxTotalMs ends the retries and rethrows the 429', async () => {
    counters.delete('/flaky-429');

    const error = await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/flaky-429`,
        retry: {
          maxAttempts: 3,
          maxTotal: { value: 200, unit: DurationUnits.MILLISECOND },
          backoff: FAST,
        },
      }),
    });

    expect(URLFetchError.is(error)).toBe(true);
    expect((error as URLFetchError).status).toBe(429);
  });

  test('an unsafe-huge Retry-After header rethrows the 429, not an option error', async () => {
    const error = await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/huge-retry-after`,
        retry: { maxAttempts: 3, backoff: FAST },
      }),
    });

    expect(URLFetchError.is(error) && error.status).toBe(429);
  });

  test("the caller's shouldRetry replaces the default decision", async () => {
    const before = hits.length;

    await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/404`,
        retry: {
          maxAttempts: 3,
          backoff: FAST,
          shouldRetry: ({ error }) => {
            return URLFetchError.is(error);
          },
        },
      }),
    });

    expect(hits.length - before).toBe(3);
  });

  test('a POST is retried because the caller passed retry, and not otherwise', async () => {
    counters.delete('/post-flaky');
    const fetcher = buildFetcher();

    const first = await Rejection.of({
      task: fetcher.post({ url: `${base}/post-flaky`, body: { a: 1 } }),
    });
    expect(URLFetchError.is(first)).toBe(true);

    counters.delete('/post-flaky');
    const retried = await fetcher.post({
      url: `${base}/post-flaky`,
      body: { a: 1 },
      retry: { maxAttempts: 2, backoff: FAST },
    });
    const body = await retried.text();
    expect(body).toBe('created');
    expect(lastHit().body).toBe('{"a":1}');
  });

  test("the caller's own abort stops the retries", async () => {
    const controller = new AbortController();
    const reason = new Error('user cancelled');
    let attempts = 0;

    const pending = await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/503`,
        signal: controller.signal,
        retry: {
          maxAttempts: 5,
          backoff: {
            initialDelay: { value: 50, unit: DurationUnits.MILLISECOND },
            maxDelay: { value: 50, unit: DurationUnits.MILLISECOND },
          },
          onRetry: () => {
            attempts += 1;
            controller.abort(reason);
          },
        },
      }),
    });

    expect(pending).toBe(reason);
    expect(attempts).toBe(1);
  });
});

describe('the body cap', () => {
  test('a declared length over maxSize is refused before the body is read', async () => {
    const error = await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/big`,
        maxSize: { value: 100, unit: SizeUnits.BYTE },
      }),
    });

    expect(error instanceof Error ? error.message : String(error)).toContain(
      'Body exceeds the cap | declared: 5000',
    );
  });

  test('maxSize in kilobytes caps a body at whole bytes', async () => {
    const response = await buildFetcher().get({
      url: `${base}/big`,
      maxSize: { value: 8, unit: SizeUnits.KILOBYTE },
    });

    const body = await response.text();
    expect(body.length).toBe(5000);
  });

  test('a malformed maxSize is refused before the call is sent', async () => {
    const error = await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/big`,
        maxSize: { value: -1, unit: SizeUnits.BYTE },
      }),
    });

    expect(error instanceof Error ? error.message : String(error)).toContain('maxSize must be');
  });

  test('a body inside the cap is returned whole', async () => {
    const response = await buildFetcher().get({
      url: `${base}/big`,
      maxSize: { value: 10_000, unit: SizeUnits.BYTE },
    });

    const body = await response.text();
    expect(body.length).toBe(5000);
  });

  test('a body that lies about its length is cut off while it streams', async () => {
    const liar = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: () => {
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('x'.repeat(4000)));
              controller.enqueue(new TextEncoder().encode('x'.repeat(4000)));
              controller.close();
            },
          }),
        );
      },
    });

    try {
      const response = await buildFetcher().get({
        url: `http://127.0.0.1:${liar.port}/`,
        maxSize: { value: 5000, unit: SizeUnits.BYTE },
      });
      const error = await Rejection.of({ task: response.text() });

      expect(error instanceof Error ? error.message : String(error)).toContain(
        'Body exceeds the cap',
      );
    } finally {
      await liar.stop(true);
    }
  });

  test('with a schema the body is read inside the cap too', async () => {
    const error = await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/user`,
        schema: User,
        maxSize: { value: 5, unit: SizeUnits.BYTE },
      }),
    });

    expect(error instanceof Error ? error.message : String(error)).toContain(
      'Body exceeds the cap',
    );
  });
});

describe('the deadline and the signal', () => {
  test('the timeout is per attempt and is a TimeoutError', async () => {
    const error = await Rejection.of({
      task: buildFetcher().get({
        url: `${base}/slow`,
        timeout: { value: 30, unit: DurationUnits.MILLISECOND },
      }),
    });

    expect((error as DOMException).name).toBe('TimeoutError');
  });

  test("a caller's abort rejects with the caller's own reason, apart from a timeout", async () => {
    const controller = new AbortController();
    const reason = new Error('stop');
    const pending = Rejection.of({
      task: buildFetcher().get({
        url: `${base}/slow`,
        timeout: { value: 5000, unit: DurationUnits.MILLISECOND },
        signal: controller.signal,
      }),
    });

    setTimeout(() => {
      return controller.abort(reason);
    }, 20);

    const rejected = await pending;
    expect(rejected).toBe(reason);
  });

  test('an already aborted signal never reaches the server', async () => {
    const controller = new AbortController();
    controller.abort(new Error('before'));
    const before = hits.length;

    const error = await Rejection.of({
      task: buildFetcher().get({ url: `${base}/user`, signal: controller.signal }),
    });

    expect(error instanceof Error ? error.message : String(error)).toBe('before');
    expect(hits.length).toBe(before);
  });
});

describe('redirects', () => {
  test('maxRedirects: 0 hands back the 3xx as a URLFetchError with its location', async () => {
    const error = await Rejection.of({
      task: buildFetcher().get({ url: `${base}/redirect`, maxRedirects: 0 }),
    });

    expect(URLFetchError.is(error)).toBe(true);
    expect((error as URLFetchError).status).toBe(302);
    expect((error as URLFetchError).location).toBe('/user');
  });

  test('maxRedirects: 0 with acceptStatus accepting the 3xx returns it', async () => {
    const response = await buildFetcher().get({
      url: `${base}/redirect`,
      maxRedirects: 0,
      acceptStatus: (status) => {
        return status < 400;
      },
    });

    expect(response.status).toBe(302);
  });

  test('a positive maxRedirects walks the redirect by hand', async () => {
    const response = await buildFetcher().get({ url: `${base}/redirect`, maxRedirects: 2 });

    const json: unknown = await response.json();
    expect(json).toEqual({ id: 7, name: 'Ada' });
  });
});

describe('a call with a guard and no engine', () => {
  test('says what to pass, and sends nothing', async () => {
    const before = hits.length;
    const error = await Rejection.of({
      task: buildFetcher().get({ url: `${base}/user`, guard: {} }),
    });

    expect(error instanceof Error ? error.message : String(error)).toContain(
      'guardEngine: URLGuard',
    );
    expect(hits.length).toBe(before);
  });
});
