// Import order guard: see controllers/route-registration.test.ts.
import '#src/applications/index';

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import { Hono } from 'hono';
import { pgTable, serial, text } from 'drizzle-orm/pg-core';
import {
  controller,
  CRUDControllerFactory,
  CRUDRoutes,
  datasource,
  model,
} from '@venizia/ignis-kernel';
import { BasePostgresDataSource, BasePostgresEntity } from '@venizia/ignis-connectors/postgres';
import { PGliteDriver } from '@venizia/ignis-connectors/postgres/pglite';
import { DefaultRelationalRepository } from '@venizia/ignis-connectors/relational';
import { HTTPDataSource, HTTPRepository } from '@venizia/ignis-connectors/http';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { Logger } from '@venizia/ignis-helpers/winston';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { repository } from '#src/metadata/index';
import { AppErrorMiddleware } from '#src/middlewares/index';

/**
 * The http connector against a real IGNIS server: a generated CRUD controller over PGlite, served on
 * a real port, read and written through `HTTPRepository`. Every write lands in the database the
 * server owns, and a server error comes back as the server's own status and message.
 */

const TABLE_NAME = 'http_round_trip_note';

const table = pgTable(TABLE_NAME, {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  status: text('status').notNull().default('open'),
});

type TNote = { id: number; title: string; status: string };

@model({ name: TABLE_NAME, type: 'entity' })
class HTTPRoundTripNote extends BasePostgresEntity<typeof table> {
  static override schema = table;
}

@datasource({ driver: PGliteDriver, autoDiscovery: false })
class HTTPRoundTripDataSource extends BasePostgresDataSource<{}, {}, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({ name: HTTPRoundTripDataSource.name, config: {}, schema: { [TABLE_NAME]: table } });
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

@repository({ model: HTTPRoundTripNote, dataSource: HTTPRoundTripDataSource })
class HTTPRoundTripNoteRepository extends DefaultRelationalRepository<typeof table> {}

const logger = Logger.get('http-round-trip-test');

logger.error = () => {
  return undefined;
};

logger.log = () => {
  return undefined;
};

let dataSource: HTTPRoundTripDataSource;

let server: Bun.Server<undefined>;

let wrappedServer: Bun.Server<undefined>;

let notes: HTTPRepository<TNote>;

let wrappedNotes: HTTPRepository<TNote>;

beforeAll(async () => {
  const client = new PGlite();
  await client.waitReady;
  await client.exec(
    `CREATE TABLE ${TABLE_NAME} (id serial primary key, title text not null, status text not null default 'open');`,
  );

  dataSource = new HTTPRoundTripDataSource({ client });
  const noteRepository = new HTTPRoundTripNoteRepository(dataSource, {
    entityClass: HTTPRoundTripNote,
  });

  const NoteCRUDController = CRUDControllerFactory.build({
    repository: HTTPRoundTripNoteRepository,
    routes: {
      ...CRUDRoutes.READ,
      create: true,
      updateById: true,
      updateBy: true,
      deleteById: true,
      deleteBy: true,
    },
  });

  @controller({ path: '/notes' })
  class NoteController extends NoteCRUDController {}

  const noteController = new NoteController(noteRepository);
  await noteController.configure();

  const app = new Hono();
  app.route('/notes', noteController.getRouter());
  app.onError(new AppErrorMiddleware({ logger }).value());

  server = Bun.serve({ port: 0, fetch: app.fetch });

  // The same routes behind a server that wraps its error envelope under `error.rootKey`.
  const wrappedApp = new Hono();
  wrappedApp.route('/notes', noteController.getRouter());
  wrappedApp.onError(new AppErrorMiddleware({ logger, rootKey: 'error' }).value());
  wrappedServer = Bun.serve({ port: 0, fetch: wrappedApp.fetch });

  notes = new HTTPRepository<TNote>({
    dataSource: new HTTPDataSource({ baseURL: `http://127.0.0.1:${server.port}` }),
    resource: 'notes',
  });

  wrappedNotes = new HTTPRepository<TNote>({
    dataSource: new HTTPDataSource({
      baseURL: `http://127.0.0.1:${wrappedServer.port}`,
      errorRootKey: 'error',
    }),
    resource: 'notes',
  });
});

afterAll(async () => {
  await server.stop(true);
  await wrappedServer.stop(true);
  await dataSource.endDriver();
});

describe('HTTPRepository writes through a real IGNIS CRUD controller', () => {
  test('create, update, bulk update, delete and bulk delete all land on the server', async () => {
    const first = await notes.create({ data: { title: 'first' } });
    const second = await notes.create({ data: { title: 'second' } });
    const third = await notes.create({ data: { title: 'third' } });

    expect(first).toMatchObject({ count: 1, data: { title: 'first', status: 'open' } });
    const ids = [first.data.id, second.data.id, third.data.id];

    const updated = await notes.updateById({ id: first.data.id, data: { title: 'first, edited' } });
    expect(updated).toMatchObject({
      count: 1,
      data: { id: first.data.id, title: 'first, edited' },
    });
    const result = await notes.findById({ id: first.data.id });
    expect(result).toMatchObject({ title: 'first, edited' });

    const closed = await notes.updateBy({
      where: { id: { inq: [second.data.id, third.data.id] } },
      data: { status: 'closed' },
    });
    expect(closed.count).toBe(2);
    const result2 = await notes.count({ where: { status: 'closed' } });
    expect(result2).toEqual({ count: 2 });

    const removed = await notes.deleteById({ id: first.data.id });
    expect(removed).toMatchObject({ count: 1, data: { id: first.data.id } });

    const purged = await notes.deleteBy({ where: { id: { inq: ids } } });
    expect(purged.count).toBe(2);
    const result3 = await notes.count({ where: {} });
    expect(result3).toEqual({ count: 0 });
  });

  test('a server validation error comes back with the server status and message', async () => {
    let caught: unknown;

    try {
      // `title` is required by the generated create schema, so the server refuses the body.
      await notes.create({ data: {} });
    } catch (error) {
      caught = error;
    }

    if (!ApplicationError.isApplicationError(caught)) {
      throw new Error(`expected an ApplicationError, got: ${String(caught)}`);
    }

    expect(caught.statusCode).toBe(422);
    expect(caught.message).toContain('[http][write] 422');
    expect(caught.message).toContain('/notes');
    expect(caught.message).toContain('Invalid input');
    const result = await notes.count({ where: {} });
    expect(result).toEqual({ count: 0 });
  });

  test("a 422's per-field issues are the error's cause, naming the field", async () => {
    let caught: unknown;

    try {
      await notes.create({ data: {} });
    } catch (error) {
      caught = error;
    }

    if (!ApplicationError.isApplicationError(caught)) {
      throw new Error(`expected an ApplicationError, got: ${String(caught)}`);
    }

    const issues = caught.cause as Array<{ path: string }> | undefined;
    expect(
      issues?.map((entry) => {
        return entry.path;
      }),
    ).toContain('title');
  });

  test("an envelope under the server's rootKey keeps the server's code and text", async () => {
    let caught: unknown;

    try {
      await wrappedNotes.create({ data: {} });
    } catch (error) {
      caught = error;
    }

    if (!ApplicationError.isApplicationError(caught)) {
      throw new Error(`expected an ApplicationError, got: ${String(caught)}`);
    }

    expect(caught.statusCode).toBe(422);
    expect(caught.normalized.code).not.toBe('core.system_error');
    expect(caught.normalized.text).toStartWith('Invalid input');
  });
});

describe('HTTPRepository reads through a real IGNIS CRUD controller', () => {
  test('a ranged find, findOne and existsWith read what the server holds', async () => {
    const created = await Promise.all(
      ['r1', 'r2', 'r3'].map((title) => {
        return notes.create({ data: { title } });
      }),
    );
    const ids = created.map((entry) => {
      return entry.data.id;
    });

    const page = await notes.find({
      filter: { where: { id: { inq: ids } }, order: ['id ASC'], limit: 2, skip: 1 },
      options: { shouldQueryRange: true },
    });
    expect(
      page.data.map((row) => {
        return row.title;
      }),
    ).toEqual(['r2', 'r3']);
    expect(page.range).toMatchObject({ start: 1, end: 2, total: 3 });

    const result = await notes.findOne({ filter: { where: { title: 'r2' } } });
    expect(result).toMatchObject({
      title: 'r2',
    });
    const result2 = await notes.existsWith({ where: { title: 'r3' } });
    expect(result2).toBe(true);
    const result3 = await notes.existsWith({ where: { title: 'nope' } });
    expect(result3).toBe(false);

    await notes.deleteBy({ where: { id: { inq: ids } } });
  });
});
