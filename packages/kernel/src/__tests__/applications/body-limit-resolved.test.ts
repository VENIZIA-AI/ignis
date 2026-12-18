import { BodyLimits } from '#src/applications/body-limit';
import { RESTApplication } from '#src/applications/rest';
import type { IApplicationInfo } from '#src/applications/common/index';
import { type TValueOrPromise, SizeUnits } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

class ResolvedLimitApplication extends RESTApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'resolved-limit-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
}

const BODY_TOO_LARGE_CODE = 'core.request.body_too_large';

/** The default stack, then one route whose limit is read from the request. */
const buildServer = async (opts: { calls: { count: number } }) => {
  const application = new ResolvedLimitApplication({
    scope: ResolvedLimitApplication.name,
    config: { path: { base: '/', isStrict: true } },
  });

  await application['registerDefaultMiddlewares']();

  const server = application.getServer();
  server.post(
    '/tenant',
    BodyLimits.route({
      maxSize: async (context) => {
        opts.calls.count += 1;

        return context.req.header('x-plan') === 'pro'
          ? { value: 8, unit: SizeUnits.MEGABYTE }
          : { value: 10, unit: SizeUnits.BYTE };
      },
    }),
    async (context) => {
      const text = await context.req.text();

      return context.json({ length: text.length });
    },
  );

  return server;
};

const post = (opts: {
  server: Awaited<ReturnType<typeof buildServer>>;
  plan: string;
  length: number;
}) => {
  const body = 'x'.repeat(opts.length);

  return opts.server.request('/tenant', {
    method: 'POST',
    headers: {
      'content-type': 'text/plain',
      'content-length': String(body.length),
      'x-plan': opts.plan,
    },
    body,
  });
};

describe('BodyLimits.route with a resolver - the limit follows the request', () => {
  test('a body within the limit of its own request passes, one over it is the 413', async () => {
    const calls = { count: 0 };
    const server = await buildServer({ calls });

    const result = await post({ server, plan: 'free', length: 10 });
    expect(result.status).toBe(200);

    const refused = await post({ server, plan: 'free', length: 11 });

    expect(refused.status).toBe(413);
    const result2 = await refused.json();
    expect(JSON.stringify(result2)).toContain(BODY_TOO_LARGE_CODE);
  });

  test('the default 5 MiB steps aside: a request whose limit is larger passes', async () => {
    const calls = { count: 0 };
    const server = await buildServer({ calls });

    const result3 = await post({ server, plan: 'pro', length: 6 * 1024 * 1024 });
    expect(result3.status).toBe(200);
  });

  test('the limit is read once per request', async () => {
    const calls = { count: 0 };
    const server = await buildServer({ calls });

    await post({ server, plan: 'free', length: 1 });
    await post({ server, plan: 'pro', length: 1 });

    expect(calls.count).toBe(2);
  });

  test('a resolver that throws reaches the client as its own error, before the body is read', async () => {
    const application = new ResolvedLimitApplication({
      scope: ResolvedLimitApplication.name,
      config: { path: { base: '/', isStrict: true } },
    });

    await application['registerDefaultMiddlewares']();

    const server = application.getServer();
    let read = false;
    server.post(
      '/tenant',
      BodyLimits.route({
        maxSize: () => {
          throw new Error('tenant lookup failed');
        },
      }),
      async (context) => {
        read = true;

        const result4 = await context.req.text();

        return context.json({ text: result4 });
      },
    );

    const response = await server.request('/tenant', { method: 'POST', body: 'abc' });

    expect(response.status).toBe(500);
    expect(read).toBe(false);
  });

  test("a resolver that answers a size that is not one is the server's 500, not a 400 for the caller", async () => {
    const application = new ResolvedLimitApplication({
      scope: ResolvedLimitApplication.name,
      config: { path: { base: '/', isStrict: true } },
    });

    await application['registerDefaultMiddlewares']();

    const server = application.getServer();
    server.post(
      '/tenant',
      BodyLimits.route({
        maxSize: () => {
          return JSON.parse('{"unit":"parsec","value":1}');
        },
      }),
      (context) => {
        return context.text('reached');
      },
    );

    const response = await server.request('/tenant', { method: 'POST', body: 'abc' });

    expect(response.status).toBe(500);
  });
});
