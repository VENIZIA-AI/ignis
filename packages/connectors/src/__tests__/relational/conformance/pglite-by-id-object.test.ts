import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { ModelFactory } from '#src/relational/postgres/models/index';
import type { PGlite } from '@electric-sql/pglite';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { PGliteDefaultRepository, PGliteSoftDeletableRepository } from './pglite-repositories.ts';

/** A by-id method takes one id. An object or an array would be read as a `where` operator and match other rows. */
const TABLE = 'by_id_object_item';

const items = pgTable(TABLE, {
  id: text('id').primaryKey(),
  version: integer('version'),
  deletedAt: timestamp('deleted_at'),
});

@model({ type: 'entity' })
class ByIdObjectItem extends ModelFactory.defineEntity({ table: items }) {}

@datasource({ driver: PGliteDriver })
class Source extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({ name: Source.name, config: {}, schema: { [TABLE]: items } });
    this.client = opts.client;
  }

  override configure(): void {}

  override getConnectionString(): string {
    return 'pglite://memory';
  }
}

const pg = EmptyPGlite.create();

beforeAll(async () => {
  await pg.waitReady;
  await pg.exec(
    `CREATE TABLE ${TABLE} (id text primary key, version integer, deleted_at timestamp)`,
  );
});

beforeEach(async () => {
  await pg.exec(
    `DELETE FROM ${TABLE}; INSERT INTO ${TABLE} VALUES ('mine', 1, NULL), ('victim', 1, NULL), ('gone', 1, now());`,
  );
});

afterAll(async () => {
  await pg.close();
});

const snapshot = async () => {
  const { rows } = await pg.query(
    `SELECT id, version, deleted_at IS NULL AS live FROM ${TABLE} ORDER BY id`,
  );

  return rows;
};

/** What a request body can carry in place of an id; the declared type does not allow it, the runtime does. */
const forged: string[] = [
  JSON.parse('{"inq":["mine","victim","gone"]}'),
  JSON.parse('{"neq":"nobody"}'),
  JSON.parse('["mine","victim"]'),
  JSON.parse('{}'),
  JSON.parse('[]'),
  JSON.parse('true'),
  JSON.parse('false'),
];

const refused = {
  statusCode: 400,
  normalized: expect.objectContaining({ code: 'core.repository.id.validate.not_scalar' }),
  message: expect.stringContaining('id must be'),
};

const build = () => {
  const source = new Source({ client: pg });

  return {
    plain: new PGliteDefaultRepository<typeof items>(source, { entityClass: ByIdObjectItem }),
    soft: new PGliteSoftDeletableRepository<typeof items>(source, { entityClass: ByIdObjectItem }),
  };
};

describe('by-id methods refuse an object or an array as the id', () => {
  test('find, update and delete leave every row as it was', async () => {
    const { plain, soft } = build();
    const before = await snapshot();

    for (const id of forged) {
      const operations = [
        () => {
          return plain.findById({ id });
        },
        () => {
          return plain.updateById({ id, data: { version: 2 } });
        },
        () => {
          return plain.deleteById({ id });
        },
        () => {
          return soft.findById({ id });
        },
        () => {
          return soft.updateById({ id, data: { version: 2 } });
        },
        () => {
          return soft.deleteById({ id });
        },
        () => {
          return soft.deleteById({ id, options: { shouldHardDelete: true } });
        },
        () => {
          return soft.restoreById({ id });
        },
      ];

      for (const operation of operations) {
        const error = await captureRejection(operation);
        expect(error).toMatchObject(refused);
      }
    }

    const after = await snapshot();
    expect(after).toEqual(before);
  });

  test('updateEach refuses the batch before it writes any row', async () => {
    const { plain } = build();
    const before = await snapshot();
    const transaction = spyOn(Source.prototype, 'beginTransaction');

    const error = await captureRejection(() => {
      return plain.updateEach({
        rows: [
          { id: 'mine', data: { version: 2 } },
          { id: forged[0], data: { version: 2 } },
        ],
      });
    });

    expect(error).toMatchObject(refused);
    expect(transaction).not.toHaveBeenCalled();
    const after = await snapshot();
    expect(after).toEqual(before);

    // The spy sees a batch that does run: the zero above is not a blind spy.
    await plain.updateEach({ rows: [{ id: 'mine', data: { version: 3 } }] });
    expect(transaction).toHaveBeenCalledTimes(1);
    transaction.mockRestore();
  });

  test('an undefined id finds nothing and runs no query', async () => {
    const { plain, soft } = build();
    const findOne = spyOn(plain, 'findOne');
    const softFindOne = spyOn(soft, 'findOne');
    const missing: string = [][0]!;

    const found = await plain.findById({ id: missing });
    const softFound = await soft.findById({ id: missing });
    const strictError = await captureRejection(() => {
      return soft.findById({ id: missing, options: { isStrict: true } });
    });

    expect(found).toBeNull();
    expect(softFound).toBeNull();
    expect(strictError).toMatchObject({ statusCode: 404 });
    expect(findOne).not.toHaveBeenCalled();
    expect(softFindOne).not.toHaveBeenCalled();
  });

  test('a string id works as before, and a null id still finds nothing', async () => {
    const { plain } = build();

    const updated = await plain.updateById({ id: 'mine', data: { version: 2 } });
    expect(updated).toMatchObject({ count: 1 });
    const found = await plain.findById({ id: 'mine' });
    expect(found).toMatchObject({ version: 2 });
    const none = await plain.findById({ id: JSON.parse('null') });
    expect(none).toBeNull();
  });
});
