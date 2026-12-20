import type { IHTTPRequestContext } from '#src/http/common/types';
import { HTTPDataSource } from '#src/http/datasource';
import { Rejection } from '@venizia/dev-configs/testing';
import { HTTPHeader } from '@venizia/ignis-helpers/core';
import type { THTTPHeaders } from '@venizia/ignis-helpers/core';
import { afterEach, describe, expect, test } from 'bun:test';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

// Headers pass through `new Headers()` as fetch does - a spread would keep `undefined` and hide the bug.
const stubFetch = (responses: Array<{ status: number; body?: unknown; contentRange?: string }>) => {
  const attempts: Array<{ url: string; headers: Record<string, string> }> = [];
  let index = 0;

  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    attempts.push({
      url: String(url),
      headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()),
    });

    const spec = responses[Math.min(index, responses.length - 1)];
    index += 1;

    return new Response(JSON.stringify(spec.body ?? []), {
      status: spec.status,
      headers: spec.contentRange ? { 'content-range': spec.contentRange } : {},
    });
  }) as never;

  return attempts;
};

describe('the 401 retry re-resolves the token and rebuilds every header', () => {
  test('the second attempt carries the newly resolved token', async () => {
    const attempts = stubFetch([{ status: 401 }, { status: 200, contentRange: 'items 0-0/1' }]);
    const tokens = ['stale', 'fresh'];

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      onUnauthorized: () => {
        return true;
      },
      resolvers: {
        authToken: () => {
          return { value: tokens.shift() ?? 'exhausted' };
        },
      },
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(attempts).toHaveLength(2);
    expect(attempts[0].headers.authorization).toBe('Bearer stale');
    expect(attempts[1].headers.authorization).toBe('Bearer fresh');
  });

  test('a token with no provider sends no provider header, on BOTH attempts', async () => {
    const attempts = stubFetch([{ status: 401 }, { status: 200, contentRange: 'items 0-0/1' }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      onUnauthorized: () => {
        return true;
      },
      resolvers: {
        authToken: () => {
          return { value: 'token-without-provider' };
        },
      },
    });

    await dataSource.read({ paths: ['tickets'] });

    for (const attempt of attempts) {
      expect(attempt.headers['x-auth-provider']).toBeUndefined();
    }
  });

  test('a provider that IS there is sent, on both attempts', async () => {
    const attempts = stubFetch([{ status: 401 }, { status: 200, contentRange: 'items 0-0/1' }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      onUnauthorized: () => {
        return true;
      },
      resolvers: {
        authToken: () => {
          return { value: 'v', provider: 'keycloak' };
        },
      },
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(
      attempts.map((attempt) => {
        return attempt.headers['x-auth-provider'];
      }),
    ).toEqual(['keycloak', 'keycloak']);
  });

  test('no retry without the hook - one attempt, and it throws', async () => {
    const attempts = stubFetch([{ status: 401 }]);
    const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });

    await Rejection.expect({
      task: dataSource.read({ paths: ['tickets'] }),
      message: /401/,
    });
    expect(attempts).toHaveLength(1);
  });
});

describe('an explicit token is never overridden by a lookup', () => {
  test('the resolver is not consulted when authToken is given', async () => {
    const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);
    let resolverCalls = 0;

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      authToken: { value: 'explicit' },
      resolvers: {
        authToken: () => {
          resolverCalls += 1;

          return { value: 'from-resolver' };
        },
      },
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(attempts[0].headers.authorization).toBe('Bearer explicit');
    expect(resolverCalls).toBe(0);
  });

  test('no token sends no authorization header', async () => {
    const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);
    const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });

    await dataSource.read({ paths: ['tickets'] });

    expect(attempts[0].headers.authorization).toBeUndefined();
  });
});

describe('the recovery hook decides, not the transport', () => {
  test('a hook answering false leaves the 401 standing, with one attempt', async () => {
    const attempts = stubFetch([{ status: 401 }]);
    let asked = 0;

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      onUnauthorized: () => {
        asked += 1;

        return false;
      },
    });

    await Rejection.expect({
      task: dataSource.read({ paths: ['tickets'] }),
      message: /401/,
    });

    expect(asked).toBe(1);
    expect(attempts).toHaveLength(1);
  });

  test('a second 401 is the answer, not a third attempt', async () => {
    const attempts = stubFetch([{ status: 401 }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      onUnauthorized: () => {
        return true;
      },
    });

    await Rejection.expect({
      task: dataSource.read({ paths: ['tickets'] }),
      message: /401/,
    });

    expect(attempts).toHaveLength(2);
  });

  test('the hook runs before the retry re-resolves the token', async () => {
    const attempts = stubFetch([{ status: 401 }, { status: 200, contentRange: 'items 0-0/1' }]);
    let stored = 'stale';

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        authToken: () => {
          return { value: stored };
        },
      },
      onUnauthorized: () => {
        stored = 'refreshed';

        return true;
      },
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(
      attempts.map((attempt) => {
        return attempt.headers.authorization;
      }),
    ).toEqual(['Bearer stale', 'Bearer refreshed']);
  });
});

describe('x-request-count belongs to the connector', () => {
  const refusedHeaders: Array<THTTPHeaders> = [
    { 'X-Request-Count': 'true' },
    [['x-request-count', 'false']],
    new Headers({ 'x-REQUEST-count': '1' }),
  ];

  for (const headers of refusedHeaders) {
    const entries = [...HTTPHeader.merge({ layers: [headers] }).entries()];

    test(`a caller value is refused: ${JSON.stringify(entries)}`, () => {
      expect(() => {
        return new HTTPDataSource({ baseURL: 'https://api.example.com', headers });
      }).toThrow(/x-request-count is owned by HTTPDataSource/);
    });
  }

  test('untouched, the default stands', async () => {
    const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);
    const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });

    await dataSource.read({ paths: ['tickets'] });

    expect(attempts[0].headers['x-request-count']).toBe('false');
  });

  test('a Headers instance is accepted', async () => {
    const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      headers: new Headers({ 'x-tenant': 'acme' }),
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(attempts[0].headers['x-tenant']).toBe('acme');
  });
});

describe('request() answers raw, with auth and retry intact', () => {
  test('a non-JSON response comes back whole', async () => {
    globalThis.fetch = (async () => {
      return new Response('col-a,col-b\n1,2', {
        status: 200,
        headers: {
          'content-type': 'text/csv',
          'content-disposition': 'attachment; filename="export.csv"',
        },
      });
    }) as never;

    const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });
    const response = await dataSource.request({ paths: ['reports', 'export'] });

    expect(response.headers.get('content-disposition')).toContain('export.csv');
    const result = await response.text();
    expect(result).toContain('col-a');
  });

  test('it carries the token, and retries once on 401', async () => {
    const attempts = stubFetch([{ status: 401 }, { status: 200 }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      authToken: { value: 'export-token' },
      onUnauthorized: () => {
        return true;
      },
    });

    await dataSource.request({ paths: ['reports', 'export'] });

    expect(attempts).toHaveLength(2);
    expect(attempts[1].headers.authorization).toBe('Bearer export-token');
  });

  test('it does not throw on a non-2xx', async () => {
    stubFetch([{ status: 404 }]);
    const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });

    const result = await dataSource.request({ paths: ['nope'] });
    expect(result.status).toBe(404);
  });
});

describe('resolvers.headers runs on every send', () => {
  test('a header the app changed between two requests is the one sent', async () => {
    const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);
    let locale = 'en';

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        headers: () => {
          return { 'x-locale': locale };
        },
      },
    });

    await dataSource.read({ paths: ['tickets'] });
    locale = 'vi';
    await dataSource.read({ paths: ['tickets'] });

    expect(
      attempts.map((attempt) => {
        return attempt.headers['x-locale'];
      }),
    ).toEqual(['en', 'vi']);
  });

  test('the 401 retry re-runs it after the refresh', async () => {
    const attempts = stubFetch([{ status: 401 }, { status: 200, contentRange: 'items 0-0/1' }]);
    let merchant = 'before';

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        headers: () => {
          return { 'x-merchant-id': merchant };
        },
      },
      onUnauthorized: () => {
        merchant = 'after';

        return true;
      },
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(
      attempts.map((attempt) => {
        return attempt.headers['x-merchant-id'];
      }),
    ).toEqual(['before', 'after']);
  });

  test("it wins over settings.headers, a call's own headers win over it, the connector wins over all", async () => {
    const attempts = stubFetch([{ status: 200 }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      authToken: { value: 'owned' },
      headers: { 'x-a': 'configured', 'x-b': 'configured', 'x-c': 'configured' },
      resolvers: {
        headers: () => {
          return { 'X-B': 'resolved', 'x-c': 'resolved', authorization: 'resolved' };
        },
      },
    });

    await dataSource.request({ paths: ['tickets'], headers: { 'x-c': 'call' } });

    expect(attempts[0].headers['x-a']).toBe('configured');
    expect(attempts[0].headers['x-b']).toBe('resolved');
    expect(attempts[0].headers['x-c']).toBe('call');
    expect(attempts[0].headers.authorization).toBe('Bearer owned');
  });

  test('undefined adds nothing', async () => {
    const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      headers: { 'x-tenant': 'acme' },
      resolvers: {
        headers: () => {
          return undefined;
        },
      },
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(attempts[0].headers['x-tenant']).toBe('acme');
  });

  test('x-request-count from it is refused, and nothing is sent', async () => {
    const attempts = stubFetch([{ status: 200 }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        headers: () => {
          return { 'X-Request-Count': 'true' };
        },
      },
    });

    await Rejection.expect({
      task: dataSource.request({ paths: ['tickets'] }),
      message: /x-request-count is owned by HTTPDataSource/,
    });
    expect(attempts).toHaveLength(0);
  });
});

describe('the hooks are told which request they serve', () => {
  test('all three get the paths, the method and the final URL', async () => {
    stubFetch([{ status: 401 }, { status: 200 }]);
    const seen: Array<{ hook: string; context: IHTTPRequestContext }> = [];

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        headers: (context) => {
          seen.push({ hook: 'headers', context });

          return undefined;
        },
        authToken: (context) => {
          seen.push({ hook: 'token', context });

          return undefined;
        },
      },
      onUnauthorized: (context) => {
        seen.push({ hook: 'unauthorized', context });

        return false;
      },
    });

    await dataSource.request({ paths: ['auth', 'sign-in'], method: 'POST', query: { a: 1 } });

    const expected = {
      paths: ['auth', 'sign-in'],
      method: 'POST',
      url: 'https://api.example.com/auth/sign-in?a=1',
    };
    expect(
      seen.map((entry) => {
        return entry.hook;
      }),
    ).toEqual(['token', 'headers', 'unauthorized']);

    for (const entry of seen) {
      expect(entry.context).toMatchObject(expected);
    }

    // The context carries no attempt: the refresh hook is told it in a second argument.
    for (const entry of seen) {
      expect(Reflect.has(entry.context, 'attempt')).toBe(false);
    }
  });

  test('one call: the SAME context object reaches the token resolver, the headers resolver and the refresh hook, on every send', async () => {
    stubFetch([{ status: 401 }, { status: 401 }]);
    const seen: Array<{ hook: string; context: IHTTPRequestContext }> = [];
    const attempts: number[] = [];

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        headers: (context) => {
          seen.push({ hook: 'headers', context });

          return undefined;
        },
        authToken: (context) => {
          seen.push({ hook: 'token', context });

          return undefined;
        },
      },
      onUnauthorized: (context, { attempt }) => {
        seen.push({ hook: 'unauthorized', context });
        attempts.push(attempt);

        return true;
      },
    });

    await dataSource.request({ paths: ['tickets'] });

    // Two sends: token, headers, refresh each time.
    expect(
      seen.map((entry) => {
        return entry.hook;
      }),
    ).toEqual(['token', 'headers', 'unauthorized', 'token', 'headers', 'unauthorized']);
    expect(attempts).toEqual([1, 2]);
    expect(
      new Set(
        seen.map((entry) => {
          return entry.context;
        }),
      ).size,
    ).toBe(1);
  });

  test('a different call gets a different context object', async () => {
    stubFetch([{ status: 200 }, { status: 200 }]);
    const contexts: IHTTPRequestContext[] = [];

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        authToken: (context) => {
          contexts.push(context);

          return undefined;
        },
      },
    });

    await dataSource.request({ paths: ['tickets'] });
    await dataSource.request({ paths: ['tickets'] });

    expect(contexts).toHaveLength(2);
    expect(contexts[0]).not.toBe(contexts[1]);
  });

  test('a public route gets no token, and declines the refresh', async () => {
    const attempts = stubFetch([{ status: 401 }, { status: 200 }]);

    const isPublic = (context: IHTTPRequestContext) => {
      return context.paths[0] === 'auth';
    };

    let refreshes = 0;

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        authToken: (context) => {
          return isPublic(context) ? undefined : { value: 'session' };
        },
      },
      onUnauthorized: (context) => {
        if (isPublic(context)) {
          return false;
        }

        refreshes += 1;

        return true;
      },
    });

    const response = await dataSource.request({ paths: ['auth', 'sign-in'], method: 'POST' });

    expect(response.status).toBe(401);
    expect(attempts).toHaveLength(1);
    expect(attempts[0].headers.authorization).toBeUndefined();
    expect(refreshes).toBe(0);
  });

  test('a private route still gets the token', async () => {
    const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);

    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      resolvers: {
        authToken: (context) => {
          return context.paths[0] === 'auth' ? undefined : { value: 'session' };
        },
      },
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(attempts[0].headers.authorization).toBe('Bearer session');
  });
});

describe('a removed hook setting is refused when the datasource is built', () => {
  const removedSettings = [
    { name: 'headersResolver', replacement: 'resolvers.headers' },
    { name: 'authTokenResolver', replacement: 'resolvers.authToken' },
    { name: 'baseUrl', replacement: 'baseURL' },
  ];

  for (const { name, replacement } of removedSettings) {
    test(`${name}, spread into the settings`, () => {
      const settings = {
        baseURL: 'https://api.example.com',
        [name]: () => {
          return undefined;
        },
      };

      expect(() => {
        return new HTTPDataSource({ ...settings });
      }).toThrow(`The ${name} setting was removed | Pass it as ${replacement}`);
    });
  }
});

describe('a baseUrl left from an older version', () => {
  test('is refused by name, with the datasource name, when it is the only base', () => {
    const settings = { baseUrl: 'https://api.example.com' };

    expect(() => {
      // @ts-expect-error the old key alone, with no baseURL, is the case being refused
      return new HTTPDataSource({ ...settings });
    }).toThrow('[http] The baseUrl setting was removed | Pass it as baseURL');
  });
});

describe('a throwing hook fails the request with its own error', () => {
  const fail = (): never => {
    throw new Error('session headers unavailable');
  };

  const throwingResolvers = [
    { hook: 'headers', resolvers: { headers: fail } },
    { hook: 'authToken', resolvers: { authToken: fail } },
  ];

  for (const { hook, resolvers } of throwingResolvers) {
    test(`${hook}: the error reaches the caller and nothing is sent`, async () => {
      const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);

      const dataSource = new HTTPDataSource({
        baseURL: 'https://api.example.com',
        resolvers,
      });

      await Rejection.expect({
        task: dataSource.read({ paths: ['tickets'] }),
        message: 'session headers unavailable',
      });
      expect(attempts).toHaveLength(0);
    });
  }
});

describe('Content-Range is read in every shape a server sends', () => {
  const cases: Array<{
    header: string;
    expected: { hasRange: boolean; skip?: number; total?: number };
  }> = [
    { header: 'records 0-24/137', expected: { hasRange: true, skip: 0, total: 137 } },
    { header: 'items 10-11/137', expected: { hasRange: true, skip: 10, total: 137 } },
    { header: 'bytes 0-99/1000', expected: { hasRange: true, skip: 0, total: 1000 } },
    { header: 'records 0 - 24 / 137', expected: { hasRange: true, skip: 0, total: 137 } },
    { header: 'records */0', expected: { hasRange: true, skip: undefined, total: 0 } },
    { header: 'records */137', expected: { hasRange: true, skip: undefined, total: 137 } },
    { header: 'records * / 5', expected: { hasRange: true, skip: undefined, total: 5 } },
    { header: 'records 0-24/*', expected: { hasRange: false } },
    { header: 'records */abc', expected: { hasRange: false } },
    { header: 'records', expected: { hasRange: false } },
    { header: 'garbage', expected: { hasRange: false } },
  ];

  for (const { header, expected } of cases) {
    test(`"${header}"`, async () => {
      stubFetch([{ status: 200, contentRange: header }]);
      const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });

      const rs = await dataSource.read({ paths: ['tickets'] });

      expect({ hasRange: rs.hasRange, skip: rs.skip, total: rs.total }).toEqual({
        hasRange: expected.hasRange,
        skip: expected.skip,
        total: expected.total,
      });
    });
  }
});

describe('a failed read names the path, never the host or the query', () => {
  test('431 says the URL is too long, and the message stays short', async () => {
    stubFetch([{ status: 431 }]);
    const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });
    const ids = Array.from({ length: 500 }, (_, index) => {
      return `00000000-0000-0000-0000-${String(index).padStart(12, '0')}`;
    });

    const task = dataSource.read({
      paths: ['tickets'],
      query: { filter: { where: { id: { inq: ids } } } },
    });

    await Rejection.expect({
      task,
      message: /431 \| \/tickets \(\d+ chars\) \| The URL is too long for a GET/,
    });
    let error: unknown;

    try {
      await task;
    } catch (rejected) {
      error = rejected;
    }

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message.length).toBeLessThan(500);
  });

  test('any other failure names the path alone - a relaying server would leak the rest', async () => {
    stubFetch([{ status: 500 }]);
    const dataSource = new HTTPDataSource({ baseURL: 'https://internal.example.com/v1' });

    await Rejection.expect({
      task: dataSource.read({
        paths: ['tickets'],
        query: { filter: { where: { email: 'a@b.c' } } },
      }),
      message: /^\[http\]\[read\] 500 \| \/v1\/tickets$/,
    });
  });
});

// Two spellings of one name inside the CALLER's own headers: `new Headers(input)` appends them into
// a value neither spelling wrote. Reported by a frontend consumer, measured against the published build.
describe('a caller that names one header twice gets the last value, not a joined one', () => {
  const twice: Array<[string, THTTPHeaders]> = [
    [
      'an array of pairs',
      [
        ['X-Tenant', 'north'],
        ['x-tenant', 'south'],
      ],
    ],
    ['a record with two spellings', { 'X-Tenant': 'north', 'x-tenant': 'south' }],
  ];

  for (const [label, headers] of twice) {
    test(`${label} sends the last one`, async () => {
      const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);
      const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com', headers });

      await dataSource.read({ paths: ['tickets'] });

      expect(attempts[0].headers['x-tenant']).toBe('south');
    });
  }

  // A `Headers` instance joined them before this package saw it - there is nothing left to undo.
  test('a Headers instance arrives already joined, and is passed through', async () => {
    const attempts = stubFetch([{ status: 200, contentRange: 'items 0-0/1' }]);
    const dataSource = new HTTPDataSource({
      baseURL: 'https://api.example.com',
      headers: new Headers([
        ['X-Tenant', 'north'],
        ['x-tenant', 'south'],
      ]),
    });

    await dataSource.read({ paths: ['tickets'] });

    expect(attempts[0].headers['x-tenant']).toBe('north, south');
  });
});

describe('a relative baseURL resolves against the page or worker that runs it', () => {
  // Bun has no `location`; the stub stands in for a page, and the descriptor goes back after each test.
  const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');

  const stubLocation = (opts: { href: string }) => {
    Object.defineProperty(globalThis, 'location', {
      value: { href: opts.href, origin: new URL(opts.href).origin },
      configurable: true,
      writable: true,
    });
  };

  afterEach(() => {
    if (originalLocation) {
      Object.defineProperty(globalThis, 'location', originalLocation);

      return;
    }

    Reflect.deleteProperty(globalThis, 'location');
  });

  test('an absolute baseURL is unchanged, with or without a location', () => {
    const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com/v1' });
    expect(dataSource.buildURL({ paths: ['products'], query: { limit: 5 } })).toBe(
      'https://api.example.com/v1/products?limit=5',
    );

    stubLocation({ href: 'http://localhost:5173/app/' });
    expect(dataSource.buildURL({ paths: ['products'] })).toBe(
      'https://api.example.com/v1/products',
    );
  });

  test('telling absolute from relative needs no URL.canParse, which Safari before 17 lacks', () => {
    const canParse = Object.getOwnPropertyDescriptor(URL, 'canParse');
    Reflect.deleteProperty(URL, 'canParse');

    try {
      expect('canParse' in URL).toBe(false);

      const absolute = new HTTPDataSource({ baseURL: 'https://api.example.com/v1' });
      expect(absolute.buildURL({ paths: ['products'] })).toBe(
        'https://api.example.com/v1/products',
      );

      stubLocation({ href: 'http://localhost:5173/app/' });
      const relative = new HTTPDataSource({ baseURL: '/api' });
      expect(relative.buildURL({ paths: ['products'] })).toBe('http://localhost:5173/api/products');
    } finally {
      if (canParse) {
        Object.defineProperty(URL, 'canParse', canParse);
      }
    }
  });

  test("a scheme-less '//host' baseURL takes the page's scheme", () => {
    stubLocation({ href: 'https://shop.example.com/app/' });
    const dataSource = new HTTPDataSource({ baseURL: '//api.example.com/v1' });

    expect(dataSource.buildURL({ paths: ['products'] })).toBe(
      'https://api.example.com/v1/products',
    );
  });

  test('a path-relative baseURL is refused: on a page it would follow the current route', () => {
    for (const baseURL of ['api', './api', 'localhost:3000']) {
      expect(() => {
        return new HTTPDataSource({ baseURL });
      }).toThrow(/neither absolute nor a path from the origin/);
    }
  });

  test("'/api' resolves against the page's origin", () => {
    stubLocation({ href: 'http://localhost:5173/app/notes?tab=1' });
    const dataSource = new HTTPDataSource({ baseURL: '/api' });

    expect(dataSource.buildURL({ paths: ['products'], query: { limit: 5 } })).toBe(
      'http://localhost:5173/api/products?limit=5',
    );
  });

  test('with no location (a server), a relative baseURL fails naming the baseURL and the fix', () => {
    // A server has no location; remove any the runtime defines so the case does not depend on it.
    Reflect.deleteProperty(globalThis, 'location');
    const dataSource = new HTTPDataSource({ baseURL: '/api' });

    expect(() => {
      return dataSource.buildURL({ paths: ['products'] });
    }).toThrow(
      "[http] Relative baseURL '/api' needs a page or worker location to resolve against, and there is none here | Pass an absolute baseURL such as 'https://api.example.com'",
    );
  });
});
