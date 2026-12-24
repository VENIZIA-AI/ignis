import 'reflect-metadata';
import type { IAuthRouteConfig } from '#src/controllers/common/types/index';
import { RouteConfigResolver } from '#src/controllers/factory/definition';
import { BaseRESTController } from '#src/controllers/rest/base';
import { z } from '@hono/zod-openapi';
import { describe, expect, test } from 'bun:test';

class ProbeController extends BaseRESTController {
  override binding() {}
}

const probe = new ProbeController({ scope: 'ProbeController', path: '/probe' });

/** `authorize` comes in as JSON: the types refuse most of these values, plain JavaScript sends them. */
const handWritten = (authorize: string): IAuthRouteConfig => {
  const route = {
    method: 'get',
    path: '/',
    responses: { 200: { description: 'ok' } },
  } satisfies IAuthRouteConfig;
  Reflect.set(route, 'authorize', JSON.parse(authorize));

  return route;
};

const REFUSED = ['[]', '[null]', '[{}]', '{ "skip": false }', '{ "action": "read" }'];

describe('a route whose authorize names no spec', () => {
  test.each(REFUSED)('hand-written, %s is refused at boot', (authorize) => {
    expect(() => {
      return probe.buildRouteMiddlewares({ configs: handWritten(authorize) });
    }).toThrow('[ProbeController] Route "GET /": authorize names no spec');
  });

  test('generated CRUD route, [] is refused at boot', () => {
    const select = z.object({ id: z.string() });
    const routes = RouteConfigResolver.defineControllerRouteConfigs({
      isStrict: true,
      idType: 'string',
      routes: { find: { authorize: [] } },
      authorize: { action: 'read', resource: 'order' },
      schema: { select, create: select, update: select },
    });
    const { FIND } = routes;

    expect(() => {
      return FIND && probe.buildRouteMiddlewares({ configs: FIND });
    }).toThrow('authorize names no spec');
  });
});
