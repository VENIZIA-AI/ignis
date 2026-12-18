/** The attempt signal of a fetch call that has both a caller signal and a timeout, over a real server on loopback. */

import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { DurationUnits } from '#src/common/constants/duration';
import { Rejection } from '@venizia/dev-configs/testing';
import { getError } from '#src/modules/error/index';
import { NativeFetcher } from '#src/modules/network/http-request/fetcher/native-fetcher';
import type { TNullable } from '#src/common/types/index';

let flakyVisits = 0;

let okVisits = 0;

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: async (request) => {
    switch (new URL(request.url).pathname) {
      case '/slow': {
        await Bun.sleep(500);

        return new Response('late');
      }
      case '/flaky': {
        flakyVisits += 1;

        return new Response('body', { status: flakyVisits % 2 === 1 ? 503 : 200 });
      }
      case '/stream': {
        let end: ReturnType<typeof setTimeout> | undefined;

        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('first'));
              end = setTimeout(() => {
                return controller.close();
              }, 10_000);
            },
            cancel() {
              clearTimeout(end);
            },
          }),
        );
      }
      default: {
        okVisits += 1;

        return new Response('ok');
      }
    }
  },
});

const base = `http://127.0.0.1:${server.port}`;

const unhandled: unknown[] = [];

const onUnhandled = (error: unknown) => {
  unhandled.push(error);
};

process.on('unhandledRejection', onUnhandled);

afterAll(async () => {
  process.off('unhandledRejection', onUnhandled);
  await server.stop(true);
});

/** Both paths: the built-in `AbortSignal.any`, and the fallback with the built-in taken away. */
const PATHS = ['native', 'fallback'] as const;

const NATIVE = Object.getOwnPropertyDescriptor(AbortSignal, 'any');

if (!NATIVE) {
  throw getError({ message: 'These tests need a runtime that has AbortSignal.any' });
}

const usePath = (path: (typeof PATHS)[number]) => {
  beforeEach(() => {
    if (path === 'fallback') {
      Reflect.deleteProperty(AbortSignal, 'any');
    }
  });

  afterEach(() => {
    Object.defineProperty(AbortSignal, 'any', NATIVE);
  });
};

describe.each(PATHS)('a fetch with a caller signal and a timeout (%s)', (path) => {
  usePath(path);

  const fetcher = new NativeFetcher({ name: 'abort-signals' });

  const newController = () => {
    return new AbortController();
  };

  beforeEach(() => {
    flakyVisits = 0;
    okVisits = 0;
  });

  test('takes this path', () => {
    expect(typeof AbortSignal.any).toBe(path === 'native' ? 'function' : 'undefined');
  });

  test('answers when nothing aborts', async () => {
    const response = await fetcher.get({
      url: `${base}/ok`,
      timeout: { value: 1000, unit: DurationUnits.MILLISECOND },
      signal: newController().signal,
    });

    const result = await response.text();
    expect(result).toBe('ok');
  });

  test('throws the very reason the caller aborted with', async () => {
    const controller = newController();
    const reason = { why: 'user left' };
    setTimeout(() => {
      return controller.abort(reason);
    }, 20);

    const error = await Rejection.of({
      task: fetcher.get({
        url: `${base}/slow`,
        timeout: { value: 2000, unit: DurationUnits.MILLISECOND },
        signal: controller.signal,
      }),
    });

    expect(error).toBe(reason);
  });

  test('hands an already aborted signal on with its reason, and no request arrives', async () => {
    const reason = { why: 'too late' };
    const sent: TNullable<AbortSignal>[] = [];
    const recording = new NativeFetcher({
      name: 'abort-signals-recording',
      fetch: (url, init) => {
        sent.push(init.signal);

        return fetch(url, init);
      },
    });

    const error = await Rejection.of({
      task: recording.get({
        url: `${base}/ok`,
        timeout: { value: 2000, unit: DurationUnits.MILLISECOND },
        signal: AbortSignal.abort(reason),
      }),
    });

    expect(error).toBe(reason);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.reason).toBe(reason);
    expect(okVisits).toBe(0);
  });

  test('times out with a TimeoutError', async () => {
    const error = await Rejection.of({
      task: fetcher.get({
        url: `${base}/slow`,
        timeout: { value: 30, unit: DurationUnits.MILLISECOND },
        signal: newController().signal,
      }),
    });

    expect(error).toMatchObject({ name: 'TimeoutError' });
  });

  test('the caller still cancels the body after the headers', async () => {
    const controller = newController();
    const response = await fetcher.get({
      url: `${base}/stream`,
      timeout: { value: 4000, unit: DurationUnits.MILLISECOND },
      signal: controller.signal,
    });
    const reason = new Error('stop reading');
    setTimeout(() => {
      return controller.abort(reason);
    }, 20);

    const error = await Rejection.of({ task: response.text() });

    expect(error).toBe(reason);
  });

  test('the timeout still cancels the body after the headers', async () => {
    const response = await fetcher.get({
      url: `${base}/stream`,
      timeout: { value: 1500, unit: DurationUnits.MILLISECOND },
      signal: newController().signal,
    });

    const error = await Rejection.of({ task: response.text() });

    expect(error).toMatchObject({ name: 'TimeoutError' });
  });

  test('retries, each attempt with its own signal', async () => {
    const sent: TNullable<AbortSignal>[] = [];
    const recording = new NativeFetcher({
      name: 'abort-signals-retry',
      fetch: (url, init) => {
        sent.push(init.signal);

        return fetch(url, init);
      },
    });

    const response = await recording.get({
      url: `${base}/flaky`,
      timeout: { value: 1000, unit: DurationUnits.MILLISECOND },
      signal: newController().signal,
      retry: {
        maxAttempts: 2,
        backoff: {
          initialDelay: { value: 1, unit: DurationUnits.MILLISECOND },
          maxDelay: { value: 2, unit: DurationUnits.MILLISECOND },
        },
      },
    });

    expect(response.status).toBe(200);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toBeDefined();
    expect(sent[1]).not.toBe(sent[0]);
  });

  test('leaves no unhandled rejection', async () => {
    await Bun.sleep(150);

    expect(unhandled).toEqual([]);
  });
});
