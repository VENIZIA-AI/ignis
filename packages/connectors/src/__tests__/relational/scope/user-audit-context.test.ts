import { AuditUserResolver } from '#src/relational/core/models/enrichers/index';
import type { TTableInsert, TTableObject } from '#src/relational/core/models/index';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import {
  BasePostgresEntity,
  PostgresTzEnricher,
  PostgresUserAuditEnricher,
} from '#src/relational/postgres/models/index';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import { DefaultCRUDRepository } from '#src/relational/postgres/repositories/index';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import {
  BaseSqliteEntity,
  SqliteTzEnricher,
  SqliteUserAuditEnricher,
} from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import type { PGlite } from '@electric-sql/pglite';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  Authentication,
  BaseAppErrorMiddleware,
  controller,
  CRUDControllerFactory,
  CRUDRoutes,
  datasource,
  model,
  repository as repositoryDecorator,
  RequestContextRegistry,
  type TAnyDataSourceSchema,
  type TCRUDRepositoryClass,
} from '@venizia/ignis-kernel';
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { pgTable, text as pgText } from 'drizzle-orm/pg-core';
import { sqliteTable, text as sqliteText } from 'drizzle-orm/sqlite-core';
import { Context } from 'hono';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

/**
 * A `Context` stand-in with only what the enricher touches. `userId: undefined` is the SECOND state -
 * a live request whose context carries no authenticated user - and it must stay distinguishable from
 * having no context at all.
 */
const buildContext = (opts: { userId?: number }): Context => {
  const context = new Context(new Request('http://localhost/'));

  if (opts.userId !== undefined) {
    context.set(Authentication.AUDIT_USER_ID, opts.userId);
  }

  return context;
};

const NO_CONTEXT_MESSAGE = /Invalid request context to identify user/;

const NO_USER_MESSAGE = /No AUDIT_USER_ID found in request context/;

const buildColumnOpts = (opts: { allowAnonymous: boolean }) => {
  return {
    created: {
      dataType: 'number' as const,
      columnName: 'created_by',
      allowAnonymous: opts.allowAnonymous,
    },
    modified: {
      dataType: 'number' as const,
      columnName: 'modified_by',
      allowAnonymous: opts.allowAnonymous,
    },
  };
};

const postgresAnonymousTable = pgTable('pg_user_audit_anonymous', {
  ...PostgresUserAuditEnricher.generateColumnDefs(buildColumnOpts({ allowAnonymous: true })),
});

const postgresStrictTable = pgTable('pg_user_audit_strict', {
  ...PostgresUserAuditEnricher.generateColumnDefs(buildColumnOpts({ allowAnonymous: false })),
});

const sqliteAnonymousTable = sqliteTable('sqlite_user_audit_anonymous', {
  ...SqliteUserAuditEnricher.generateColumnDefs(buildColumnOpts({ allowAnonymous: true })),
});

const sqliteStrictTable = sqliteTable('sqlite_user_audit_strict', {
  ...SqliteUserAuditEnricher.generateColumnDefs(buildColumnOpts({ allowAnonymous: false })),
});

/** `$default` and `$onUpdate` are what drizzle calls per row; reading them back is the only way to exercise the enricher without a live engine. */
interface IAuditedTable {
  createdBy: { defaultFn?: () => unknown };
  modifiedBy: { onUpdateFn?: () => unknown };
}

const stampCreatedBy = (opts: { table: IAuditedTable }): unknown => {
  return opts.table.createdBy.defaultFn?.();
};

const stampModifiedBy = (opts: { table: IAuditedTable }): unknown => {
  return opts.table.modifiedBy.onUpdateFn?.();
};

const TIERS: Array<{ name: string; anonymous: IAuditedTable; strict: IAuditedTable }> = [
  { name: 'postgres', anonymous: postgresAnonymousTable, strict: postgresStrictTable },
  { name: 'sqlite', anonymous: sqliteAnonymousTable, strict: sqliteStrictTable },
];

/**
 * The enricher reads the request context through `RequestContextRegistry` rather than
 * `hono/context-storage`, and the seam has to keep THREE states apart - each carries its own error
 * and its own `allowAnonymous` behaviour, and this is what decides the `createdBy`/`modifiedBy` a row
 * is stamped with:
 *
 * 1. no request context at all - a browser Worker, a migration script, a background job;
 * 2. a request context that carries no authenticated user;
 * 3. a request context that carries one.
 *
 * A resolver that could not tell (1) from (2) would collapse two different errors into one.
 */
describe.each(TIERS)('the $name user-audit enricher - request context states', (tier) => {
  afterEach(() => {
    RequestContextRegistry.clearResolver();
  });

  test('state 1 - no resolver installed reads as "no request context"', () => {
    RequestContextRegistry.clearResolver();

    expect(stampCreatedBy({ table: tier.anonymous })).toBeNull();
    expect(stampModifiedBy({ table: tier.anonymous })).toBeNull();

    expect(() => {
      return stampCreatedBy({ table: tier.strict });
    }).toThrow(NO_CONTEXT_MESSAGE);
    expect(() => {
      return stampModifiedBy({ table: tier.strict });
    }).toThrow(NO_CONTEXT_MESSAGE);
  });

  test('state 1 - a resolver that finds no context reads the same way', () => {
    RequestContextRegistry.setResolver({
      resolver: () => {
        return undefined;
      },
    });

    expect(stampCreatedBy({ table: tier.anonymous })).toBeNull();
    expect(() => {
      return stampCreatedBy({ table: tier.strict });
    }).toThrow(NO_CONTEXT_MESSAGE);
  });

  test('state 2 - a context with no user is its own state, with its own error', () => {
    RequestContextRegistry.setResolver({
      resolver: () => {
        return buildContext({});
      },
    });

    expect(stampCreatedBy({ table: tier.anonymous })).toBeNull();
    expect(stampModifiedBy({ table: tier.anonymous })).toBeNull();

    expect(() => {
      return stampCreatedBy({ table: tier.strict });
    }).toThrow(NO_USER_MESSAGE);
    expect(() => {
      return stampCreatedBy({ table: tier.strict });
    }).not.toThrow(NO_CONTEXT_MESSAGE);
  });

  test('state 3 - a context with a user stamps that user, whatever allowAnonymous says', () => {
    RequestContextRegistry.setResolver({
      resolver: () => {
        return buildContext({ userId: 42 });
      },
    });

    expect(stampCreatedBy({ table: tier.anonymous })).toBe(42);
    expect(stampModifiedBy({ table: tier.anonymous })).toBe(42);
    expect(stampCreatedBy({ table: tier.strict })).toBe(42);
    expect(stampModifiedBy({ table: tier.strict })).toBe(42);
  });
});

/**
 * The same stamps, through a generated CRUD route on a real database. A client body can no longer
 * name the audit user or time: the factory's default create and update bodies drop those keys, zod
 * strips them from the request, and the enricher stamps the signed-in user instead.
 */
const POSTGRES_ROUTE_TABLE = 'pg_user_audit_route';

const SQLITE_ROUTE_TABLE = 'libsql_user_audit_route';

const postgresRouteTable = pgTable(POSTGRES_ROUTE_TABLE, {
  id: pgText('id').primaryKey(),
  code: pgText('code').notNull(),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...PostgresUserAuditEnricher.generateColumnDefs(buildColumnOpts({ allowAnonymous: true })),
});

const sqliteRouteTable = sqliteTable(SQLITE_ROUTE_TABLE, {
  id: sqliteText('id').primaryKey(),
  code: sqliteText('code').notNull(),
  ...SqliteTzEnricher.generateColumnDefs(),
  ...SqliteUserAuditEnricher.generateColumnDefs(buildColumnOpts({ allowAnonymous: true })),
});

@model({ name: POSTGRES_ROUTE_TABLE, type: 'entity' })
class PostgresRouteRow extends BasePostgresEntity<typeof postgresRouteTable> {
  static override schema = postgresRouteTable;
}

@model({ name: SQLITE_ROUTE_TABLE, type: 'entity' })
class SqliteRouteRow extends BaseSqliteEntity<typeof sqliteRouteTable> {
  static override schema = sqliteRouteTable;
}

@datasource({ driver: PGliteDriver })
class PostgresRouteDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: PostgresRouteDataSource.name,
      config: {},
      schema: { [POSTGRES_ROUTE_TABLE]: postgresRouteTable },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}

  override getConnectionString(): TValueOrPromise<string> {
    return 'pglite://memory';
  }

  endDriver(): Promise<void> {
    return this.resolveDriver().end();
  }
}

@datasource({ driver: LibSQLDriver })
class SqliteRouteDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: SqliteRouteDataSource.name,
      config: { url: ':memory:' },
      schema: { [SQLITE_ROUTE_TABLE]: sqliteRouteTable },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}
}

@repositoryDecorator({ model: PostgresRouteRow, dataSource: 'PostgresRouteDataSource' })
class PostgresRouteRepository extends DefaultCRUDRepository<
  typeof postgresRouteTable,
  TTableObject<typeof postgresRouteTable>,
  TTableInsert<typeof postgresRouteTable>,
  IDatabaseExtraOptions,
  PostgresRouteDataSource
> {}

@repositoryDecorator({ model: SqliteRouteRow, dataSource: 'SqliteRouteDataSource' })
class SqliteRouteRepository extends DefaultSqliteRepository<typeof sqliteRouteTable> {}

/** What the route tests read and spy on, whichever engine backs the repository. */
type TRouteRepository = PostgresRouteRepository | SqliteRouteRepository;

/** Builds the generated CRUD controller over a repository class and returns its router. */
const buildRouter = async <Repository extends TCRUDRepositoryClass>(opts: {
  repositoryClass: Repository;
  repository: InstanceType<Repository>;
}): Promise<OpenAPIHono> => {
  const RouteController = CRUDControllerFactory.build({
    repository: opts.repositoryClass,
    routes: {
      ...CRUDRoutes.READ,
      create: true,
      updateById: true,
      updateBy: true,
      deleteById: true,
      deleteBy: true,
    },
  });

  @controller({ path: '/rows' })
  class RowsController extends RouteController {}

  const rowsController = new RowsController(opts.repository);
  await rowsController.configure();
  const router = rowsController.getRouter();
  // The handler an application installs on its server: without it a thrown `getError` is a bare 500.
  router.onError(new BaseAppErrorMiddleware().value());

  return router;
};

interface IRouteTier {
  name: string;
  open: () => Promise<{
    repository: TRouteRepository;
    router: OpenAPIHono;
    close: () => Promise<void>;
  }>;
}

const ROUTE_TIERS: IRouteTier[] = [
  {
    name: 'postgres (PGlite)',
    open: async () => {
      const client = EmptyPGlite.create();
      await client.waitReady;
      await client.exec(`
        CREATE TABLE ${POSTGRES_ROUTE_TABLE} (
          id text primary key,
          code text not null,
          created_at timestamptz not null default now(),
          modified_at timestamptz not null default now(),
          created_by integer,
          modified_by integer
        );
      `);

      const dataSource = new PostgresRouteDataSource({ client });

      const repository = new PostgresRouteRepository(dataSource, { entityClass: PostgresRouteRow });

      const router = await buildRouter({ repositoryClass: PostgresRouteRepository, repository });

      return {
        repository,
        router,
        close: () => {
          return dataSource.endDriver();
        },
      };
    },
  },
  {
    name: 'sqlite (libsql :memory:)',
    open: async () => {
      const client = createClient({ url: ':memory:' });
      await client.execute(`
        CREATE TABLE ${SQLITE_ROUTE_TABLE} (
          id text primary key,
          code text not null,
          created_at text not null,
          modified_at text not null,
          created_by integer,
          modified_by integer
        )
      `);

      const dataSource = new SqliteRouteDataSource({ client });

      const repository = new SqliteRouteRepository(dataSource, { entityClass: SqliteRouteRow });

      const router = await buildRouter({ repositoryClass: SqliteRouteRepository, repository });

      return {
        repository,
        router,
        close: async () => {
          return client.close();
        },
      };
    },
  },
];

const FORGED_TIME = '2000-01-01T00:00:00.000Z';

describe.each(ROUTE_TIERS)('a generated CRUD route on $name stamps the signed-in user', (tier) => {
  let repository: TRouteRepository;
  let close: () => Promise<void>;
  let router: OpenAPIHono;

  beforeAll(async () => {
    const opened = await tier.open();
    repository = opened.repository;
    close = opened.close;

    router = opened.router;
  });

  afterAll(async () => {
    RequestContextRegistry.clearResolver();
    await close();
  });

  const signIn = (opts: { userId: number }) => {
    RequestContextRegistry.setResolver({
      resolver: () => {
        return buildContext({ userId: opts.userId });
      },
    });
  };

  const request = (opts: { method: string; path: string; body: object }): Promise<Response> => {
    return Promise.resolve(
      router.request(opts.path, {
        method: opts.method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(opts.body),
      }),
    );
  };

  const send = async (opts: { method: string; path: string; body: object }) => {
    const response = await request(opts);

    return response.status;
  };

  const readRow = async (opts: { id: string }) => {
    const row = await repository.findById({ id: opts.id });

    return row
      ? {
          id: row.id,
          code: row.code,
          createdBy: row.createdBy,
          modifiedBy: row.modifiedBy,
          createdAt: new Date(row.createdAt).toISOString(),
          modifiedAt: new Date(row.modifiedAt).toISOString(),
        }
      : null;
  };

  test('POST ignores a forged createdBy, modifiedBy and createdAt', async () => {
    signIn({ userId: 42 });

    const status = await send({
      method: 'POST',
      path: '/',
      body: {
        id: 'forged-post',
        code: 'THEME',
        createdBy: 999,
        modifiedBy: 998,
        createdAt: FORGED_TIME,
      },
    });

    expect(status).toBe(201);
    const row = await readRow({ id: 'forged-post' });
    expect(row).toMatchObject({ code: 'THEME', createdBy: 42, modifiedBy: 42 });
    expect(row?.createdAt).not.toBe(FORGED_TIME);
  });

  test('PATCH /:id ignores a forged createdBy and modifiedBy, and keeps the creator', async () => {
    signIn({ userId: 42 });
    await send({ method: 'POST', path: '/', body: { id: 'forged-patch', code: 'BEFORE' } });

    signIn({ userId: 43 });
    const status = await send({
      method: 'PATCH',
      path: '/forged-patch',
      body: { code: 'AFTER', createdBy: 999, modifiedBy: 998 },
    });

    expect(status).toBe(200);
    const result = await readRow({ id: 'forged-patch' });
    expect(result).toMatchObject({
      code: 'AFTER',
      createdBy: 42,
      modifiedBy: 43,
    });
  });

  test('PATCH / with a where ignores a forged createdBy and modifiedBy', async () => {
    signIn({ userId: 42 });
    await send({ method: 'POST', path: '/', body: { id: 'forged-bulk', code: 'BULK' } });

    signIn({ userId: 44 });
    const status = await send({
      method: 'PATCH',
      path: '/',
      body: { where: { id: 'forged-bulk' }, code: 'BULK-AFTER', createdBy: 999, modifiedBy: 998 },
    });

    expect(status).toBe(200);
    const result = await readRow({ id: 'forged-bulk' });
    expect(result).toMatchObject({
      code: 'BULK-AFTER',
      createdBy: 42,
      modifiedBy: 44,
    });
  });

  test('a body without the audit keys still creates and updates', async () => {
    signIn({ userId: 45 });

    const result = await send({ method: 'POST', path: '/', body: { id: 'plain', code: 'PLAIN' } });
    expect(result).toBe(201);
    const result2 = await send({ method: 'PATCH', path: '/plain', body: { code: 'PLAIN-AFTER' } });
    expect(result2).toBe(200);
    const result3 = await readRow({ id: 'plain' });
    expect(result3).toMatchObject({
      code: 'PLAIN-AFTER',
      createdBy: 45,
      modifiedBy: 45,
    });
  });

  test('echoing the stored record back cannot pin modifiedAt or rename the row', async () => {
    signIn({ userId: 42 });
    await send({ method: 'POST', path: '/', body: { id: 'echoed', code: 'ECHO' } });
    const stored = await readRow({ id: 'echoed' });
    await Bun.sleep(5);

    signIn({ userId: 46 });
    const status = await send({
      method: 'PATCH',
      path: '/echoed',
      body: { ...stored, id: 'renamed', code: 'ECHO-AFTER' },
    });

    expect(status).toBe(200);
    const result = await readRow({ id: 'renamed' });
    expect(result).toBeNull();
    const row = await readRow({ id: 'echoed' });
    expect(row).toMatchObject({ code: 'ECHO-AFTER', createdBy: 42, modifiedBy: 46 });
    expect(row?.modifiedAt).not.toBe(stored?.modifiedAt);
  });

  /** Keys the default update body drops, so a body holding only these reaches the handler empty. */
  const DROPPED_ONLY = {
    id: 'renamed',
    createdBy: 999,
    modifiedBy: 998,
    createdAt: FORGED_TIME,
    modifiedAt: FORGED_TIME,
  };

  test.each([
    ['a literal {}', 'empty-by-id-literal', {}],
    ['only keys the default body drops', 'empty-by-id-dropped', DROPPED_ONLY],
  ])(
    'PATCH /:id with %s answers 400 and never reaches the repository',
    async (_label, id, body) => {
      signIn({ userId: 42 });
      await send({ method: 'POST', path: '/', body: { id, code: 'KEEP' } });
      const updateById = spyOn(repository, 'updateById');

      try {
        const response = await request({ method: 'PATCH', path: `/${id}`, body });

        expect(response.status).toBe(400);
        const result = await response.json();
        expect(result).toMatchObject({
          normalized: { code: 'core.request.nothing_to_update' },
        });
        expect(updateById).not.toHaveBeenCalled();
      } finally {
        updateById.mockRestore();
      }

      const result2 = await readRow({ id });
      expect(result2).toMatchObject({ code: 'KEEP', createdBy: 42, modifiedBy: 42 });
    },
  );

  test.each([
    ['a where alone', 'empty-by-where-literal', {}],
    ['a where and only keys the default body drops', 'empty-by-where-dropped', DROPPED_ONLY],
  ])('PATCH / with %s answers 400 and never reaches the repository', async (_label, id, extra) => {
    signIn({ userId: 42 });
    await send({ method: 'POST', path: '/', body: { id, code: 'KEEP' } });
    const updateBy = spyOn(repository, 'updateBy');

    try {
      const response = await request({
        method: 'PATCH',
        path: '/',
        body: { where: { id }, ...extra },
      });

      expect(response.status).toBe(400);
      const result = await response.json();
      expect(result).toMatchObject({
        normalized: { code: 'core.request.nothing_to_update' },
      });
      expect(updateBy).not.toHaveBeenCalled();
    } finally {
      updateBy.mockRestore();
    }

    const result2 = await readRow({ id });
    expect(result2).toMatchObject({ code: 'KEEP', createdBy: 42, modifiedBy: 42 });
  });
});

describe('the user an audit column can hold', () => {
  afterEach(() => {
    RequestContextRegistry.clearResolver();
  });

  /** A request whose authentication set `user`, whatever it is. */
  const requestOf = (user: unknown) => {
    const context = new Context(new Request('http://localhost/'));
    // A request carries whatever its authentication put there, typed or not.
    Reflect.apply(context.set, context, [Authentication.AUDIT_USER_ID, user]);
    RequestContextRegistry.setResolver({
      resolver: () => {
        return context;
      },
    });
  };

  for (const tier of TIERS) {
    test(`${tier.name}: a number column reads a number written as text, and refuses other text`, () => {
      requestOf('42');
      expect(stampCreatedBy({ table: tier.anonymous })).toBe(42);

      requestOf('-7');
      expect(stampCreatedBy({ table: tier.anonymous })).toBe(-7);

      for (const user of [1.5, Number.NaN, Infinity]) {
        requestOf(user);
        expect(() => {
          return AuditUserResolver.resolveAuditUserText({
            columnField: 'createdBy',
            allowAnonymous: true,
          });
        }).toThrow(/audit user/);
      }

      const refused = [
        'abc',
        '4.5',
        ' ',
        ' 42 ',
        '0x1A',
        '1e3',
        1.5,
        Number.NaN,
        Infinity,
        { id: 1 },
        true,
      ];

      for (const user of refused) {
        requestOf(user);
        expect(() => {
          return stampCreatedBy({ table: tier.anonymous });
        }).toThrow(/audit user/);
      }
    });
  }
});
