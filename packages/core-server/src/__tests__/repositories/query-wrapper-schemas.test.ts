import { describe, expect, test } from 'bun:test';
import { z } from '@hono/zod-openapi';

import {
  RouteConfigResolver,
  type TCrudRoutes,
  FilterQuerySchema,
  FilterSchema,
  WhereQuerySchema,
  WhereSchema,
} from '@venizia/ignis-kernel';

const SelectSchema = z.object({ id: z.string() });

/** All these assertions need off a route's query schema. The concrete zod type differs per route - `where` is optional on some and required on others - and naming it buys the test nothing. */
type TQueryParser = { safeParse: (input: unknown) => { success: boolean } };

const queryOf = (request: unknown): TQueryParser => {
  return (request as { query: TQueryParser }).query;
};

/** Every CRUD route listed: a route the resolver is not given has no definition. */
const ALL_ROUTES = {
  count: true,
  find: true,
  findById: true,
  findOne: true,
  create: true,
  updateById: true,
  updateBy: true,
  deleteById: true,
  deleteBy: true,
} satisfies TCrudRoutes;

/** The public entry point, so these assertions cover the wiring an application actually reaches. */
const buildRoutes = (opts: { isStrict: boolean }) => {
  return RouteConfigResolver.defineControllerRouteConfigs({
    isStrict: opts.isStrict,
    idType: 'string',
    routes: ALL_ROUTES,
    schema: { select: SelectSchema, create: SelectSchema, update: SelectSchema },
  });
};

describe('FilterQuerySchema', () => {
  test('an absent filter is valid - a bare list call needs no query string', () => {
    expect(FilterQuerySchema.safeParse({}).success).toBe(true);
  });

  test('a filter object is valid', () => {
    expect(FilterQuerySchema.safeParse({ filter: { limit: 5 } }).success).toBe(true);
  });

  // The reason the wrapper exists. Applications were writing
  // `z.object({ filter: FilterSchema.optional() }).partial()`, which is the same schema written
  // longer: `FilterSchema` already carries `.optional()`, so the second one and the `.partial()`
  // are both no-ops. Pinned so nobody re-introduces the longer form believing it does something.
  test('it accepts exactly what the hand-written .optional().partial() form accepted', () => {
    const handWritten = z.object({ filter: FilterSchema.optional() }).partial();

    const inputs = [{}, { filter: {} }, { filter: { limit: 5 } }, { filter: '{"limit":5}' }];

    for (const input of inputs) {
      expect(FilterQuerySchema.safeParse(input).success).toBe(handWritten.safeParse(input).success);
    }
  });

  test('extend composes without rebuilding the shape', () => {
    const composed = FilterQuerySchema.extend({ q: z.string().max(255).optional() });

    expect(composed.safeParse({}).success).toBe(true);
    expect(composed.safeParse({ q: 'abc' }).success).toBe(true);
    expect(composed.safeParse({ filter: { limit: 5 }, q: 'abc' }).success).toBe(true);
  });
});

describe('WhereQuerySchema', () => {
  test('an absent where is valid', () => {
    expect(WhereQuerySchema.safeParse({}).success).toBe(true);
  });

  test('a where object is valid', () => {
    expect(WhereQuerySchema.safeParse({ where: { status: 'active' } }).success).toBe(true);
  });

  test('it accepts exactly what the hand-written .optional().partial() form accepted', () => {
    const handWritten = z.object({ where: WhereSchema.optional() }).partial();

    const inputs = [{}, { where: {} }, { where: { status: 'active' } }];

    for (const input of inputs) {
      expect(WhereQuerySchema.safeParse(input).success).toBe(handWritten.safeParse(input).success);
    }
  });

  test('extend composes without rebuilding the shape', () => {
    const composed = WhereQuerySchema.extend({ q: z.string().max(255).optional() });

    expect(composed.safeParse({ q: 'abc' }).success).toBe(true);
    expect(composed.safeParse({ where: { status: 'active' }, q: 'abc' }).success).toBe(true);
  });
});

describe('the CRUD factory routes keep the contract they had', () => {
  const routes = buildRoutes({ isStrict: true });

  test.each(['FIND', 'FIND_BY_ID', 'FIND_ONE'] as const)(
    '%s takes no query string, and accepts a filter',
    (routeName) => {
      const query = queryOf(routes[routeName]?.request);

      expect(query.safeParse({}).success).toBe(true);
      expect(query.safeParse({ filter: { limit: 5 } }).success).toBe(true);
    },
  );

  // `where` may ride in the query or the JSON body (long id lists outgrow a URL), so neither query
  // schema requires it; the handler refuses neither-or-both with a 400 - pinned in crud-factory.test.ts.
  test.each(['UPDATE_BY', 'DELETE_BY'] as const)('%s takes where from the query', (routeName) => {
    const query = queryOf(routes[routeName]?.request);

    expect(query.safeParse({}).success).toBe(true);
    expect(query.safeParse({ where: { id: '1' } }).success).toBe(true);
  });

  test('PATCH / reserves where in its body, beside the data', () => {
    const body = routes.UPDATE_BY?.request.body?.content['application/json'].schema;

    expect(body?.safeParse({ id: '1', where: { id: '1' } }).data?.where).toEqual({ id: '1' });
  });

  // DELETE / declares NO body: declaring one makes `@hono/zod-openapi` gate the media type, and a
  // client sending `content-type: application/json` with no body then gets 400 instead of 200. The
  // handler reads the body itself; an application that wants the Swagger editor names its own schema.
  test('DELETE / declares no request body by default', () => {
    expect(routes.DELETE_BY?.request.body).toBeUndefined();
  });

  // Unchanged on purpose. Under the default `isStrict.requestSchema`, `GET /x/count` with no query
  // string is refused and the caller must send `?where={}`. Reviewed and left as it is; this test
  // exists so that a change to it is a decision rather than an accident.
  test('count still requires where under isStrict, and not without it', () => {
    const strict = queryOf(routes.COUNT?.request);
    const loose = queryOf(buildRoutes({ isStrict: false }).COUNT?.request);

    expect(strict.safeParse({}).success).toBe(false);
    expect(strict.safeParse({ where: {} }).success).toBe(true);
    expect(loose.safeParse({}).success).toBe(true);
  });
});
