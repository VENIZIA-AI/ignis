// Must precede the controllers import below: avoids a circular-import TDZ error (BaseRESTController not yet defined when health-check's controller extends it).
import '#src/applications/index';

import { describe, expect, test } from 'bun:test';
import { pgTable, serial, varchar } from 'drizzle-orm/pg-core';

import type { TRouteContext } from '#src/controllers/index';
import { BaseRESTController } from '#src/controllers/index';
import { CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis-kernel';
import {
  api,
  controller,
  del,
  get,
  model,
  patch,
  post,
  put,
  repository,
} from '#src/metadata/index';
import { OpenAPIResponse } from '@venizia/ignis-kernel';
import {
  BasePostgresDataSource,
  BasePostgresEntity,
  DefaultCRUDRepository,
} from '@venizia/ignis-connectors/postgres';
import { z } from '@hono/zod-openapi';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getDroppedRouteDecorators } from '@venizia/ignis-kernel';
import { applyMethodDecorator, fakeCRUDRepository } from './fixtures.ts';

const okResponse = OpenAPIResponse.json({
  schema: z.object({ hit: z.string() }),
  description: 'ok',
});

// --- 1. The three route APIs -----------------------------------------------------------------

@controller({ path: '/decorated' })
class DecoratedRoutesController extends BaseRESTController {
  constructor() {
    super({ scope: DecoratedRoutesController.name });
  }

  override binding(): TValueOrPromise<void> {
    // Routes come exclusively from the decorators applied below.
  }

  getRoute(context: TRouteContext) {
    return context.json({ hit: 'get' }, HTTP.ResultCodes.RS_2.Ok);
  }

  postRoute(context: TRouteContext) {
    return context.json({ hit: 'post' }, HTTP.ResultCodes.RS_2.Ok);
  }

  putRoute(context: TRouteContext) {
    return context.json({ hit: 'put' }, HTTP.ResultCodes.RS_2.Ok);
  }

  patchRoute(context: TRouteContext) {
    return context.json({ hit: 'patch' }, HTTP.ResultCodes.RS_2.Ok);
  }

  deleteRoute(context: TRouteContext) {
    return context.json({ hit: 'delete' }, HTTP.ResultCodes.RS_2.Ok);
  }

  apiRoute(context: TRouteContext) {
    return context.json({ hit: 'api' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

applyMethodDecorator({
  decorator: get({ configs: { path: '/get-route', responses: okResponse } }),
  target: DecoratedRoutesController.prototype,
  methodName: 'getRoute',
});

applyMethodDecorator({
  decorator: post({ configs: { path: '/post-route', responses: okResponse } }),
  target: DecoratedRoutesController.prototype,
  methodName: 'postRoute',
});

applyMethodDecorator({
  decorator: put({ configs: { path: '/put-route', responses: okResponse } }),
  target: DecoratedRoutesController.prototype,
  methodName: 'putRoute',
});

applyMethodDecorator({
  decorator: patch({ configs: { path: '/patch-route', responses: okResponse } }),
  target: DecoratedRoutesController.prototype,
  methodName: 'patchRoute',
});

applyMethodDecorator({
  decorator: del({ configs: { path: '/delete-route', responses: okResponse } }),
  target: DecoratedRoutesController.prototype,
  methodName: 'deleteRoute',
});

applyMethodDecorator({
  decorator: api({
    configs: { method: HTTP.Methods.GET, path: '/api-route', responses: okResponse },
  }),
  target: DecoratedRoutesController.prototype,
  methodName: 'apiRoute',
});

@controller({ path: '/mixed' })
class MixedRoutesController extends BaseRESTController {
  override binding(): TValueOrPromise<void> {
    this.defineRoute({
      configs: {
        method: HTTP.Methods.GET,
        path: '/imperative',
        responses: okResponse,
      },
      handler: (context: TRouteContext) => {
        return context.json({ hit: 'imperative' }, HTTP.ResultCodes.RS_2.Ok);
      },
    });

    this.bindRoute({
      configs: {
        method: HTTP.Methods.POST,
        path: '/fluent',
        request: {
          body: OpenAPIResponse.jsonContent({
            description: 'body',
            schema: z.object({ id: z.string() }),
          }),
        },
        responses: okResponse,
      },
    }).to({
      handler: (context: TRouteContext) => {
        const body = context.req.valid<{ id: string }>('json');

        return context.json({ hit: `fluent:${body.id}` }, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }

  decoratedRoute(context: TRouteContext) {
    return context.json({ hit: 'decorated' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

applyMethodDecorator({
  decorator: get({ configs: { path: '/decorated', responses: okResponse } }),
  target: MixedRoutesController.prototype,
  methodName: 'decoratedRoute',
});

@controller({ path: '/duplicated' })
class DuplicateRouteController extends BaseRESTController {
  override binding(): TValueOrPromise<void> {
    this.defineRoute({
      configs: { method: HTTP.Methods.GET, path: '/dup', responses: okResponse },
      handler: (context: TRouteContext) => {
        return context.json({ hit: 'first' }, HTTP.ResultCodes.RS_2.Ok);
      },
    });

    this.defineRoute({
      configs: { method: HTTP.Methods.GET, path: '/dup', responses: okResponse },
      handler: (context: TRouteContext) => {
        return context.json({ hit: 'second' }, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}

// --- 2. A decorator route on a subclass of a generated CRUD controller -----------------------

class RouteOrderDataSource extends BasePostgresDataSource<{}> {
  configure(): void {
    // no-op: this fixture never opens a real connection.
  }

  getConnectionString(): string {
    return '';
  }
}

@model({ type: 'entity' })
class RouteOrderSubscriber extends BasePostgresEntity<typeof RouteOrderSubscriber.schema> {
  static override schema = pgTable('route_order_subscriber', {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 255 }),
  });
}

// Registered purely for the @repository decorator's side effect (binding registration).
@repository({ model: RouteOrderSubscriber, dataSource: RouteOrderDataSource })
class RouteOrderSubscriberRepository extends DefaultCRUDRepository<
  typeof RouteOrderSubscriber.schema
> {}

const SubscriberCRUDController = CRUDControllerFactory.build({
  repository: RouteOrderSubscriberRepository,
  routes: { ...CRUDRoutes.READ, create: true, updateById: true, deleteById: true },
});

@controller({ path: '/subscribers' })
class RouteOrderSubscriberController extends SubscriberCRUDController {
  unsubscribe(context: TRouteContext) {
    return context.json({ hit: 'unsubscribe' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

applyMethodDecorator({
  decorator: get({ configs: { path: '/unsubscribe', responses: okResponse } }),
  target: RouteOrderSubscriberController.prototype,
  methodName: 'unsubscribe',
});

// The shape consumer apps use to hand-write an id endpoint: the generated findById is disabled and a decorator route takes its place, while the generated static routes (/count) stay enabled.
const CountOnlyCRUDController = CRUDControllerFactory.build({
  repository: RouteOrderSubscriberRepository,
  routes: { count: true },
});

@controller({ path: '/subscribers' })
class RouteOrderCountOnlyController extends CountOnlyCRUDController {
  customFindById(context: TRouteContext) {
    return context.json({ hit: 'customFindById' }, HTTP.ResultCodes.RS_2.Ok);
  }
}

applyMethodDecorator({
  decorator: get({ configs: { path: '/{id}', responses: okResponse } }),
  target: RouteOrderCountOnlyController.prototype,
  methodName: 'customFindById',
});

// ---------------------------------------------------------------------------------------------

describe('Route registration - decorator, imperative, fluent', () => {
  test('every route decorator (@get/@post/@put/@patch/@del/@api) mounts its route on the router', async () => {
    const restController = new DecoratedRoutesController();
    await restController.configure();

    const mounted = new Set(
      restController.getRouter().routes.map((route) => {
        return `${route.method} ${route.path}`;
      }),
    );

    expect(mounted).toContain('GET /get-route');
    expect(mounted).toContain('POST /post-route');
    expect(mounted).toContain('PUT /put-route');
    expect(mounted).toContain('PATCH /patch-route');
    expect(mounted).toContain('DELETE /delete-route');
    expect(mounted).toContain('GET /api-route');

    const response = await restController.getRouter().request('/get-route');
    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    const result = await response.json();
    expect(result).toEqual({ hit: 'get' });
  });

  test('a TC39-shaped decorator call registers nothing on the method and is recorded, not swallowed', () => {
    const decorate = api({
      configs: { method: HTTP.Methods.GET, path: '/tc39', responses: okResponse },
    });

    const handler = function tc39Handler() {};

    Reflect.apply(decorate, undefined, [handler, { kind: 'method', name: 'tc39Handler' }]);

    // The config must never be attached to the method function: nothing reads metadata from there.
    expect(Reflect.getMetadataKeys(handler)).toEqual([]);
    expect(getDroppedRouteDecorators()).toContain('@api tc39Handler');
  });

  test('decorator, defineRoute and bindRoute routes coexist in one controller and all dispatch', async () => {
    const restController = new MixedRoutesController({ scope: 'MixedRoutesController' });
    await restController.configure();

    const mounted = new Set(
      restController.getRouter().routes.map((route) => {
        return `${route.method} ${route.path}`;
      }),
    );
    expect(mounted).toContain('GET /imperative');
    expect(mounted).toContain('POST /fluent');
    expect(mounted).toContain('GET /decorated');

    const imperative = await restController.getRouter().request('/imperative');
    const result = await imperative.json();
    expect(result).toEqual({ hit: 'imperative' });

    const fluent = await restController.getRouter().request('/fluent', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'abc' }),
    });
    const result2 = await fluent.json();
    expect(result2).toEqual({ hit: 'fluent:abc' });

    const decorated = await restController.getRouter().request('/decorated');
    const result3 = await decorated.json();
    expect(result3).toEqual({ hit: 'decorated' });
  });

  test('configure() is idempotent - a second call does not re-register routes', async () => {
    const restController = new DecoratedRoutesController();
    await restController.configure();
    const afterFirst = restController.getRouter().routes.length;

    await restController.configure();
    expect(restController.getRouter().routes.length).toBe(afterFirst);
  });

  test('a duplicate path+method is NOT rejected - both mount, the first registered wins', async () => {
    const restController = new DuplicateRouteController({ scope: 'DuplicateRouteController' });
    await restController.configure();

    const duplicates = restController.getRouter().routes.filter((route) => {
      return route.method === 'GET' && route.path === '/dup';
    });
    expect(duplicates.length).toBeGreaterThan(1);

    const response = await restController.getRouter().request('/dup');
    const result = await response.json();
    expect(result).toEqual({ hit: 'first' });
  });

  test('a static decorator route wins over an inherited CRUD param route on the same path segment', async () => {
    const restController = new RouteOrderSubscriberController(
      fakeCRUDRepository({
        repository: RouteOrderSubscriberRepository,
        records: [{ id: 1, email: 'a@b.c' }],
      }),
    );
    await restController.configure();

    const response = await restController.getRouter().request('/unsubscribe');

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    const result = await response.json();
    expect(result).toEqual({ hit: 'unsubscribe' });
  });

  test('a decorator PARAM route does NOT swallow the generated static routes of its CRUD base', async () => {
    const restController = new RouteOrderCountOnlyController(
      fakeCRUDRepository({
        repository: RouteOrderSubscriberRepository,
        records: [{ id: 1, email: 'a@b.c' }],
      }),
    );
    await restController.configure();

    const count = await restController.getRouter().request('/count?where=%7B%7D');
    expect(count.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    const result = await count.json();
    expect(result).toEqual({ count: 1 });

    const byId = await restController.getRouter().request('/9');
    expect(byId.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    const result2 = await byId.json();
    expect(result2).toEqual({ hit: 'customFindById' });
  });
});
