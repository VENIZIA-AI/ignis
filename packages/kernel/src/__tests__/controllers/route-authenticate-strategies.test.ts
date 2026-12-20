import 'reflect-metadata';
import type { IAuthenticationStrategy } from '#src/auth/authenticate/common/types/index';
import { AuthenticationStrategyRegistry } from '#src/auth/authenticate/strategies/strategy-registry';
import type { IAuthRouteConfig } from '#src/controllers/common/types/index';
import { RouteConfigResolver } from '#src/controllers/factory/definition';
import { BaseRESTController } from '#src/controllers/rest/base';
import { Container } from '#src/helpers/inversion/container';
import { BaseAppErrorMiddleware } from '#src/middlewares/index';
import { OpenAPIHono, z } from '@hono/zod-openapi';
import { describe, expect, spyOn, test } from 'bun:test';

class ProbeController extends BaseRESTController {
  override binding() {}
}

const probe = new ProbeController({ scope: 'ProbeController', path: '/probe' });

const config = (authenticate?: unknown) => {
  const route = {
    method: 'get',
    path: '/',
    responses: { 200: { description: 'ok' } },
  } satisfies IAuthRouteConfig;

  if (authenticate !== undefined) {
    Reflect.set(route, 'authenticate', authenticate);
  }

  return route;
};

const middlewaresOf = (route: IAuthRouteConfig) => {
  return probe.buildRouteMiddlewares({ configs: route }).mws;
};

describe('a REST route whose authenticate names no strategy', () => {
  const refused = [
    { strategies: [] },
    {},
    { mode: 'all' },
    { strategies: undefined },
    { strategies: null },
    { strategies: 'jwt' },
    { strategies: { 0: 'jwt', length: 1 } },
    { skip: true },
    true,
  ];

  test.each(
    refused.map((authenticate) => {
      return { authenticate };
    }),
  )('$authenticate is refused at boot', ({ authenticate }) => {
    expect(() => {
      return middlewaresOf(config(authenticate));
    }).toThrow('[ProbeController] Route "GET /": authenticate names no strategy');
  });

  test.each(
    [undefined, null, false].map((authenticate) => {
      return { authenticate };
    }),
  )('$authenticate leaves the route public', ({ authenticate }) => {
    const route = config();
    Reflect.set(route, 'authenticate', authenticate);

    expect(middlewaresOf(route)).toEqual([]);
  });
});

describe('a public route of a generated controller has no authenticate', () => {
  test('nothing configured anywhere', () => {
    expect(RouteConfigResolver.resolveAuthenticate({})).toBeUndefined();
  });

  test('{ skip: true } over a controller with strategies', () => {
    expect(
      RouteConfigResolver.resolveAuthenticate({
        controller: { strategies: ['jwt'] },
        endpoint: { skip: true },
      }),
    ).toBeUndefined();
  });

  test('an authenticate that names nothing is kept, so that boot refuses it', () => {
    expect(RouteConfigResolver.resolveAuthenticate({ controller: { strategies: [] } })).toEqual({
      strategies: [],
      mode: undefined,
    });
    expect(RouteConfigResolver.resolveAuthenticate({ endpoint: {} })).toEqual({
      strategies: undefined,
      mode: undefined,
    });
  });
});

describe('mode all with a strategy that is not registered', () => {
  class KnownStrategy implements IAuthenticationStrategy {
    name = 'known';

    async authenticate() {
      return { userId: 'u1' };
    }
  }

  test('answers a generic 500 with no registry text', async () => {
    AuthenticationStrategyRegistry.getInstance().register({
      container: new Container({ scope: 'route-authenticate-strategies' }),
      strategies: [{ name: 'known', strategy: KnownStrategy }],
    });
    const app = new OpenAPIHono();
    app.onError(new BaseAppErrorMiddleware().value());
    const route = probe.getRouteConfigs({
      configs: {
        method: 'get',
        path: '/',
        responses: {
          200: { description: 'ok', content: { 'text/plain': { schema: z.string() } } },
        },
        authenticate: { strategies: ['known', 'missing'], mode: 'all' },
      },
    });
    app.openapi(route, (context) => {
      return context.text('ran', 200);
    });

    const errors = spyOn(console, 'error');
    const response = await app.request('/', {}, { NODE_ENV: 'development' });
    const lines = errors.mock.calls.map((call) => {
      return call.map(String).join(' ');
    });
    errors.mockRestore();
    const body: unknown = await response.json();
    const message: unknown = Reflect.get(Object(body), 'message');

    expect(response.status).toBe(500);
    expect(body).toHaveProperty('message', 'Authentication is not available');
    expect(String(message)).not.toMatch(/Registry|missing/);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('missing');
  });
});
