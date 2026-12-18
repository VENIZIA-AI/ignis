import { afterEach, describe, expect, test } from 'bun:test';
import { LoggerFactory } from '#src/modules/logger/factory/index';
import {
  type IQueryStringOptions,
  NativeFetcher,
  NativeFetchNetworkRequest,
} from '#src/modules/network/index';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  LoggerFactory.reset();
});

interface ICaptured {
  url?: string;
  init?: RequestInit;
}

const captureRequest = (): ICaptured => {
  const captured: ICaptured = {};

  Reflect.set(globalThis, 'fetch', (input: unknown, init?: RequestInit) => {
    captured.url = String(input);
    captured.init = init;

    return Promise.resolve(new Response(null, { status: 204 }));
  });

  return captured;
};

const buildFetcher = (opts?: { queryString?: IQueryStringOptions }) => {
  return new NativeFetcher({
    name: 'body-test',
    defaultConfigs: {},
    queryString: opts?.queryString,
  });
};

// The body type is `BodyInit`; a plain object is JSON-encoded at runtime, so these cases feed one through `JSON.parse` (typed `any`).
describe('NativeFetcher - body', () => {
  test('a plain object is JSON-encoded', async () => {
    const captured = captureRequest();

    await buildFetcher().post({ url: 'http://example.test/a', body: JSON.parse('{"a":1}') });

    expect(captured.init?.body).toBe('{"a":1}');
  });

  test('an array is JSON-encoded', async () => {
    const captured = captureRequest();

    await buildFetcher().post({ url: 'http://example.test/a', body: JSON.parse('[1,{"b":2}]') });

    expect(captured.init?.body).toBe('[1,{"b":2}]');
  });

  test('null and undefined send no body', async () => {
    const captured = captureRequest();

    await buildFetcher().post({ url: 'http://example.test/a', body: null });
    expect(captured.init?.body).toBeUndefined();

    await buildFetcher().post({ url: 'http://example.test/a' });
    expect(captured.init?.body).toBeUndefined();
  });

  test('every raw body kind passes through untouched', async () => {
    const raw: Array<NonNullable<RequestInit['body']>> = [
      '{"already":"json"}',
      new Blob(['x']),
      new ArrayBuffer(4),
      new Uint8Array([1, 2]),
      Buffer.from('x'),
      new FormData(),
      new URLSearchParams({ a: '1' }),
      new ReadableStream(),
    ];

    for (const body of raw) {
      const captured = captureRequest();

      await buildFetcher().post({ url: 'http://example.test/a', body });

      expect(captured.init?.body).toBe(body);
    }
  });
});

describe('NativeFetcher - worker', () => {
  test('getWorker() is the fetch the fetcher sends with', () => {
    expect(buildFetcher().getWorker()).toBe(fetch);
  });

  test('and through a network request', () => {
    const request = new NativeFetchNetworkRequest({
      name: 'worker-test',
      networkOptions: { baseURL: 'http://example.test' },
    });

    expect(request.getWorker()).toBe(fetch);
  });
});

describe('NativeFetcher - query string options', () => {
  const filter = { where: { id: 1 } };

  test('the default writes an object param as an empty value and skips an undefined', async () => {
    const captured = captureRequest();

    await buildFetcher().get({ url: 'http://example.test/a', params: { filter, q: undefined } });

    expect(captured.url).toBe('http://example.test/a?filter=');
  });

  test('the ARDOR options send the filter as JSON and skip an undefined', async () => {
    const captured = captureRequest();

    await buildFetcher({ queryString: { nullish: 'skip', nested: 'json' } }).get({
      url: 'http://example.test/a?x=1',
      params: { filter, q: undefined, ids: [1, 2] },
    });

    expect(captured.url).toBe(
      `http://example.test/a?x=1&filter=${encodeURIComponent(JSON.stringify(filter))}&ids=%5B1%2C2%5D`,
    );
  });

  test('NativeFetchNetworkRequest carries the options to its fetcher and keeps them out of RequestInit', async () => {
    const captured = captureRequest();
    const request = new NativeFetchNetworkRequest({
      name: 'qs-test',
      networkOptions: {
        baseURL: 'http://example.test',
        queryString: { nullish: 'skip', nested: 'json' },
      },
    });

    await request.getNetworkService().get({
      url: request.getRequestURL({ paths: ['items'] }),
      params: { filter },
    });

    expect(captured.url).toBe(
      `http://example.test/items?filter=${encodeURIComponent(JSON.stringify(filter))}`,
    );
    expect(Object.keys(captured.init ?? {})).not.toContain('queryString');
  });
});

describe('NativeFetcher - logging', () => {
  test('a logger with only debug and info is accepted, and gets one debug line without the body', async () => {
    captureRequest();
    const lines: string[] = [];
    const logger = {
      debug: (message: string, ...args: unknown[]) => {
        return lines.push(`${message} ${JSON.stringify(args)}`);
      },
      info: () => {
        return undefined;
      },
    };

    await buildFetcher().post(
      {
        url: 'http://example.test/a',
        body: JSON.parse('{"secret":"pw"}'),
        headers: { authorization: 'Bearer SUPER_SECRET_TOKEN' },
      },
      logger,
    );

    expect(lines.length).toBe(1);
    expect(lines[0]).toContain('http://example.test/a');
    expect(lines[0]).not.toContain('SUPER_SECRET_TOKEN');
    expect(lines[0]).not.toContain('pw');
  });

  test('the debug line names the headers and carries no header value', async () => {
    captureRequest();
    const lines: string[] = [];
    const logger = {
      debug: (_message: string, ...args: unknown[]) => {
        return lines.push(JSON.stringify(args));
      },
      info: () => {
        return undefined;
      },
    };

    // A header no key list would know: its value stays out because no value is written at all.
    await buildFetcher().post(
      { url: 'http://example.test/a', headers: { 'x-door-code': '4812-opaque' } },
      logger,
    );

    expect(lines[0]).toContain('x-door-code');
    expect(lines[0]).not.toContain('4812-opaque');
  });

  test('with no logger, no provider logger is built - a request writes no line of its own', async () => {
    captureRequest();
    let resolved = 0;
    const lines: Array<string> = [];

    const record = (message: string) => {
      return lines.push(message);
    };

    LoggerFactory.use({
      provider: {
        get: () => {
          resolved += 1;

          return {
            debug: record,
            info: record,
            warn: record,
            error: record,
            emerg: record,
            log: (_level, message) => {
              return record(message);
            },
            for: () => {
              throw new Error('a request must not derive a logger');
            },
          };
        },
      },
    });
    // `use()` re-points the loggers other suites in this process created, which builds one each: count from here.
    resolved = 0;

    const request = new NativeFetchNetworkRequest({
      name: 'no-logger',
      networkOptions: { baseURL: 'http://example.test', headers: { a: 'b' } },
    });
    await request.getNetworkService().send({ url: request.getRequestURL({ paths: ['x'] }) });

    expect(resolved).toBe(0);
    expect(lines).toEqual([]);
  });
});

describe('NativeFetcher - headers', () => {
  const headersOf = (captured: ICaptured) => {
    return Object.fromEntries(new Headers(captured.init?.headers));
  };

  test('the default headers survive a call that passes none', async () => {
    const captured = captureRequest();
    const fetcher = new NativeFetcher({
      name: 'h',
      defaults: { headers: { 'content-type': 'application/json', 'x-app': 'one' } },
    });

    await fetcher.get({ url: 'http://example.test/a' });

    expect(headersOf(captured)).toEqual({ 'content-type': 'application/json', 'x-app': 'one' });
  });

  test("a call's headers merge over the defaults header by header, and the call wins", async () => {
    const captured = captureRequest();
    const fetcher = new NativeFetcher({
      name: 'h',
      defaults: { headers: { 'content-type': 'application/json', 'x-app': 'one' } },
    });

    await fetcher.post({
      url: 'http://example.test/a',
      headers: { authorization: 'Bearer t', 'X-App': 'two' },
    });

    expect(headersOf(captured)).toEqual({
      'content-type': 'application/json',
      'x-app': 'two',
      authorization: 'Bearer t',
    });
  });

  test('a null header removes a default, so a body can leave the content type to fetch', async () => {
    const captured = captureRequest();
    const fetcher = new NativeFetcher({
      name: 'h',
      defaults: { headers: { 'content-type': 'application/json', 'x-app': 'one' } },
    });

    await fetcher.post({
      url: 'http://example.test/a',
      headers: { 'content-type': null, authorization: 'Bearer t' },
    });

    expect(headersOf(captured)).toEqual({ 'x-app': 'one', authorization: 'Bearer t' });
  });

  test('no headers anywhere sends none', async () => {
    const captured = captureRequest();

    await buildFetcher().get({ url: 'http://example.test/a' });

    expect(headersOf(captured)).toEqual({});
  });
});
