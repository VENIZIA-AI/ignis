// Import order guard: see route-registration.test.ts.
import '#src/applications/index';

import { controller, model, repository } from '#src/metadata/index';
import { z } from '@hono/zod-openapi';
import {
  BasePostgresDataSource,
  BasePostgresEntity,
  DefaultCRUDRepository,
} from '@venizia/ignis-connectors/postgres';
import { HTTP } from '@venizia/ignis-helpers/common';
import { CRUDControllerFactory, CRUDRoutes, SchemaTypes } from '@venizia/ignis-kernel';
import type { TAnyObjectSchema, TCRUDRoutes } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { pgTable, serial, text, varchar } from 'drizzle-orm/pg-core';
import { fakeCRUDRepository } from './fixtures.ts';

class CRUDFactoryDataSource extends BasePostgresDataSource<{}> {
  configure(): void {
    // no-op: this fixture never opens a real connection.
  }

  getConnectionString(): string {
    return '';
  }
}

/** Numeric primary key - `getIdType()` resolves to 'number', the path-param branch under test. */
@model({ type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class CRUDFactoryAccount extends BasePostgresEntity<typeof CRUDFactoryAccount.schema> {
  static override schema = pgTable('crud_factory_account', {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 255 }),
    secret: varchar('secret', { length: 255 }),
  });
}

/** Text primary key - `getIdType()` resolves to 'string'. */
@model({ type: 'entity' })
class CRUDFactoryDocument extends BasePostgresEntity<typeof CRUDFactoryDocument.schema> {
  static override schema = pgTable('crud_factory_document', {
    id: text('id').primaryKey(),
    title: varchar('title', { length: 255 }),
  });
}

@repository({ model: CRUDFactoryAccount, dataSource: CRUDFactoryDataSource })
class CRUDFactoryAccountRepository extends DefaultCRUDRepository<
  typeof CRUDFactoryAccount.schema
> {}

@repository({ model: CRUDFactoryDocument, dataSource: CRUDFactoryDataSource })
class CRUDFactoryDocumentRepository extends DefaultCRUDRepository<
  typeof CRUDFactoryDocument.schema
> {}

const mountedRoutes = (opts: { router: { routes: Array<{ method: string; path: string }> } }) => {
  return new Set(
    opts.router.routes.map((route) => {
      return `${route.method} ${route.path}`;
    }),
  );
};

describe('CRUDControllerFactory.build - generated routes', () => {
  test('mounts the nine CRUD routes, with /count and /find-one ahead of the /:id param route', async () => {
    const AccountCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes: {
        ...CRUDRoutes.READ,
        create: true,
        updateById: true,
        updateBy: true,
        deleteById: true,
        deleteBy: true,
      },
    });

    @controller({ path: '/accounts' })
    class AccountController extends AccountCRUDController {}

    const restController = new AccountController(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
    );
    await restController.configure();

    expect(mountedRoutes({ router: restController.getRouter() })).toEqual(
      new Set([
        'GET /count',
        'GET /',
        'GET /find-one',
        'GET /:id',
        'POST /',
        'PATCH /:id',
        'PATCH /',
        'DELETE /:id',
        'DELETE /',
      ]),
    );

    const paths = restController.getRouter().routes.map((route) => {
      return route.path;
    });
    expect(paths.indexOf('/count')).toBeLessThan(paths.indexOf('/:id'));
    expect(paths.indexOf('/find-one')).toBeLessThan(paths.indexOf('/:id'));
  });

  test('CRUDRoutes.READ registers only the four read routes', async () => {
    const ReadCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes: CRUDRoutes.READ,
    });

    @controller({ path: '/accounts' })
    class ReadController extends ReadCRUDController {}

    const restController = new ReadController(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
    );
    await restController.configure();

    expect(mountedRoutes({ router: restController.getRouter() })).toEqual(
      new Set(['GET /count', 'GET /', 'GET /find-one', 'GET /:id']),
    );
  });

  test('a listed route exists and an unlisted one does not', async () => {
    const ListedCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes: { count: true, create: true },
    });

    @controller({ path: '/accounts' })
    class ListedController extends ListedCRUDController {}

    const restController = new ListedController(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
    );
    await restController.configure();

    expect(mountedRoutes({ router: restController.getRouter() })).toEqual(
      new Set(['GET /count', 'POST /']),
    );
  });

  test('no routes map mounts no route', async () => {
    const BareCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
    });

    @controller({ path: '/accounts' })
    class BareController extends BareCRUDController {}

    const restController = new BareController(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
    );
    await restController.configure();

    expect(mountedRoutes({ router: restController.getRouter() }).size).toBe(0);
  });

  test('defining the controller twice for one repository yields independent classes and routers', async () => {
    const routes = { count: true, create: true } satisfies TCRUDRoutes;

    const FirstCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes,
    });
    const SecondCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes,
    });

    expect(FirstCRUDController).not.toBe(SecondCRUDController);

    @controller({ path: '/accounts' })
    class FirstController extends FirstCRUDController {}

    @controller({ path: '/accounts' })
    class SecondController extends SecondCRUDController {}

    const first = new FirstController(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
    );
    const second = new SecondController(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
    );
    await first.configure();
    await second.configure();

    // The second definition must not re-mount its routes onto the first controller's router.
    expect(first.getRouter().routes.length).toBe(second.getRouter().routes.length);
    expect(mountedRoutes({ router: first.getRouter() })).toEqual(
      mountedRoutes({ router: second.getRouter() }),
    );
  });
});

describe('CRUDControllerFactory.build - request schemas', () => {
  test('GET /:id accepts a numeric id from the path (params arrive as strings)', async () => {
    const AccountCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes: { findById: true },
    });

    @controller({ path: '/accounts' })
    class AccountController extends AccountCRUDController {}

    const restController = new AccountController(
      fakeCRUDRepository({
        repository: CRUDFactoryAccountRepository,
        records: [{ id: 7, email: 'a@b.c' }],
      }),
    );
    await restController.configure();

    const response = await restController.getRouter().request('/7');
    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);

    const result = await response.json();
    const body = result as { data: { resolvedId: number } };
    expect(body.data.resolvedId).toBe(7);
  });

  test('GET /:id accepts a string id when the entity id is text', async () => {
    const DocumentCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryDocumentRepository,
      routes: { findById: true },
    });

    @controller({ path: '/documents' })
    class DocumentController extends DocumentCRUDController {}

    const restController = new DocumentController(
      fakeCRUDRepository({
        repository: CRUDFactoryDocumentRepository,
        records: [{ id: 'doc-1', title: 'x' }],
      }),
    );
    await restController.configure();

    const response = await restController.getRouter().request('/doc-1');
    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);

    const result = await response.json();
    const body = result as { data: { resolvedId: string } };
    expect(body.data.resolvedId).toBe('doc-1');
  });

  test('a per-route request.params override is honored on the id routes', async () => {
    const paramsSchema = z.object({
      id: z.string().openapi({ param: { name: 'id', in: 'path' } }),
    });

    const OverriddenCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes: { findById: { request: { params: paramsSchema } } },
    });

    @controller({ path: '/accounts' })
    class OverriddenController extends OverriddenCRUDController {}

    const restController = new OverriddenController(
      fakeCRUDRepository({
        repository: CRUDFactoryAccountRepository,
        records: [{ id: 'ext-1', email: 'a@b.c' }],
      }),
    );
    await restController.configure();

    const response = await restController.getRouter().request('/ext-1');
    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);

    const result = await response.json();
    const body = result as { data: { resolvedId: string } };
    expect(body.data.resolvedId).toBe('ext-1');
  });

  test('the count route honors isStrict.requestSchema for its where param', async () => {
    const StrictCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      isStrict: { path: true, requestSchema: true },
      routes: { count: true },
    });
    const LooseCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      isStrict: { path: true, requestSchema: false },
      routes: { count: true },
    });

    @controller({ path: '/accounts' })
    class StrictController extends StrictCRUDController {}

    @controller({ path: '/accounts' })
    class LooseController extends LooseCRUDController {}

    const strict = new StrictController(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
    );
    const loose = new LooseController(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
    );
    await strict.configure();
    await loose.configure();

    // `where` is mandatory under the strict schema...
    const strictResponse = await strict.getRouter().request('/count');
    expect(strictResponse.status).not.toBe(HTTP.ResultCodes.RS_2.Ok);

    // ...and optional under the loose one.
    const looseResponse = await loose.getRouter().request('/count');
    expect(looseResponse.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    const result = await looseResponse.json();
    expect(result).toEqual({ count: 0 });
  });

  test('the generated select schema still declares @model hidden properties - they are stripped at SQL level, not by the schema', () => {
    const entity = new CRUDFactoryAccount();
    const selectSchema = entity.getSchema<TAnyObjectSchema>({ type: SchemaTypes.SELECT });

    // The response contract advertises `secret`; the repository is what never selects it. Pinned because the OpenAPI document, not the payload, is where the divergence shows up.
    expect(Object.keys(selectSchema.shape)).toContain('secret');
  });
});

describe('CRUDControllerFactory.build - bulk where in the query or the body', () => {
  const buildBulkController = async () => {
    const calls: Array<{ verb: string; where: unknown; data?: unknown }> = [];
    const recordingRepository = Object.assign(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
      {
        updateBy: async (updateOpts: { where: unknown; data: unknown }) => {
          calls.push({ verb: 'updateBy', where: updateOpts.where, data: updateOpts.data });

          return { count: 1, data: [] };
        },
        deleteBy: async (deleteOpts: { where: unknown }) => {
          calls.push({ verb: 'deleteBy', where: deleteOpts.where });

          return { count: 1, data: [] };
        },
      },
    );

    const BulkCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes: { updateBy: true, deleteBy: true },
    });

    @controller({ path: '/accounts' })
    class BulkController extends BulkCRUDController {}

    const restController = new BulkController(recordingRepository);
    await restController.configure();

    return { router: restController.getRouter(), calls };
  };

  const ids = Array.from({ length: 2000 }, (_, index) => {
    return index + 1;
  });
  const where = { id: { inq: ids } };
  const json = { 'content-type': 'application/json' };
  const whereQuery = `?where=${encodeURIComponent(JSON.stringify({ id: 1 }))}`;

  test('PATCH / takes where from the body, and it never reaches the data', async () => {
    const { router, calls } = await buildBulkController();

    const response = await router.request('/', {
      method: 'PATCH',
      headers: json,
      body: JSON.stringify({ where, email: 'x@y.z' }),
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    expect(calls).toEqual([{ verb: 'updateBy', where, data: { email: 'x@y.z' } }]);
  });

  test('PATCH / still takes where from the query', async () => {
    const { router, calls } = await buildBulkController();

    const response = await router.request(`/${whereQuery}`, {
      method: 'PATCH',
      headers: json,
      body: JSON.stringify({ email: 'x@y.z' }),
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    expect(calls).toEqual([{ verb: 'updateBy', where: { id: 1 }, data: { email: 'x@y.z' } }]);
  });

  test('DELETE / takes where from the body', async () => {
    const { router, calls } = await buildBulkController();

    const response = await router.request('/', {
      method: 'DELETE',
      headers: json,
      body: JSON.stringify({ where }),
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    expect(calls).toEqual([{ verb: 'deleteBy', where }]);
  });

  test('DELETE / still takes where from the query, with no body', async () => {
    const { router, calls } = await buildBulkController();

    const response = await router.request(`/${whereQuery}`, { method: 'DELETE' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    expect(calls).toEqual([{ verb: 'deleteBy', where: { id: 1 } }]);
  });

  // A declared body schema gates the media type: a client that sends a content-type and no body then
  // gets 400 where it used to get 200. Measured before the fix: 400 for json, 415 for text/plain.
  test.each([
    [{}, 'no headers'],
    [{ 'content-type': 'application/json' }, 'a json content-type and no body'],
    [{ 'content-type': 'text/plain' }, 'a text content-type and no body'],
  ])('DELETE / with a query where works with %#: %s', async (headers) => {
    const { router, calls } = await buildBulkController();

    const response = await router.request(`/${whereQuery}`, {
      method: 'DELETE',
      headers: headers as Record<string, string>,
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    expect(calls).toEqual([{ verb: 'deleteBy', where: { id: 1 } }]);
  });

  test('where in both places is refused, and nothing is written', async () => {
    const { router, calls } = await buildBulkController();

    const patched = await router.request(`/${whereQuery}`, {
      method: 'PATCH',
      headers: json,
      body: JSON.stringify({ where, email: 'x@y.z' }),
    });
    const deleted = await router.request(`/${whereQuery}`, {
      method: 'DELETE',
      headers: json,
      body: JSON.stringify({ where }),
    });

    expect(patched.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    expect(deleted.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    const result = await deleted.json();
    expect(result).toMatchObject({ message: expect.stringMatching(/both/) });
    expect(calls).toEqual([]);
  });

  test('where in neither place is refused, and nothing is written', async () => {
    const { router, calls } = await buildBulkController();

    const patched = await router.request('/', {
      method: 'PATCH',
      headers: json,
      body: JSON.stringify({ email: 'x@y.z' }),
    });
    const deleted = await router.request('/', { method: 'DELETE' });

    expect(patched.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    expect(deleted.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    expect(calls).toEqual([]);
  });
});

describe('CRUDControllerFactory.build - an id a custom schema turns into an object', () => {
  test('the scoped read refuses it with a 400 and reads nothing', async () => {
    const reads: unknown[] = [];
    const reading = Object.assign(
      fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
      {
        findOne: async (opts: unknown) => {
          reads.push(opts);

          return null;
        },
      },
    );

    const ScopedCRUDController = CRUDControllerFactory.build({
      repository: CRUDFactoryAccountRepository,
      routes: {
        findById: {
          request: {
            params: z.object({
              id: z.string().transform((value) => {
                return JSON.parse(value);
              }),
            }),
          },
        },
      },
    });

    @controller({ path: '/accounts' })
    class ScopedController extends ScopedCRUDController {
      override async getBaseWhere() {
        return { email: 'x@y.z' };
      }
    }

    const restController = new ScopedController(reading);
    await restController.configure();

    const id = encodeURIComponent(JSON.stringify({ inq: [1, 2] }));
    // The bare router has no application error handler, so the status is read off the thrown error.
    const errors: Error[] = [];
    const router = restController.getRouter();
    router.onError((error, context) => {
      errors.push(error);

      return context.body(null, HTTP.ResultCodes.RS_5.InternalServerError);
    });
    await router.request(`/${id}`);

    expect(errors).toEqual([
      expect.objectContaining({
        statusCode: 400,
        normalized: expect.objectContaining({ code: 'core.repository.id.validate.not_scalar' }),
      }),
    ]);
    expect(reads).toEqual([]);
  });
});

describe('CRUDControllerFactory.build - an id a custom schema turns into undefined', () => {
  for (const baseWhere of [undefined, { email: 'x@y.z' }]) {
    test(`answers no record and reads nothing ${baseWhere ? 'with' : 'without'} a base where`, async () => {
      const reads: unknown[] = [];

      const read = async (opts: unknown) => {
        reads.push(opts);

        return { id: 1, email: 'x@y.z' };
      };

      const reading = Object.assign(
        fakeCRUDRepository({ repository: CRUDFactoryAccountRepository, records: [] }),
        { findOne: read, findById: read },
      );

      const Controller = CRUDControllerFactory.build({
        repository: CRUDFactoryAccountRepository,
        routes: {
          findById: {
            request: {
              params: z.object({
                id: z.string().transform((): number | undefined => {
                  return undefined;
                }),
              }),
            },
          },
        },
      });

      @controller({ path: '/accounts' })
      class UndefinedIdController extends Controller {
        override async getBaseWhere() {
          return baseWhere;
        }
      }

      const restController = new UndefinedIdController(reading);
      await restController.configure();

      const response = await restController.getRouter().request('/anything');
      const body = await response.text();

      expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
      expect(body).not.toContain('x@y.z');
      expect(reads).toEqual([]);
    });
  }
});
