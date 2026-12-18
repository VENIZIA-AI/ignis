import type { TWhere } from '@venizia/ignis-kernel';
import { datasource, model } from '@venizia/ignis-kernel';
import type { TTableInsert, TTableObject } from '#src/relational/core/models/index';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { DefaultCRUDRepository } from '#src/relational/postgres/repositories/index';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import { PostgresFilterBuilder } from '#src/relational/postgres/query/filter';
import type { PGlite } from '@electric-sql/pglite';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { integer, PgDialect, pgTable, serial, text } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

/**
 * `inSql`/`ninSql` restrict a column by a caller-built subquery, in every repository read and inside
 * nested groups. Only a Drizzle SQL object is accepted: a string - all a request body can carry -
 * is refused with a 400.
 */
const ORDER_TABLE = 'where_sql_order';

const TAG_TABLE = 'where_sql_tag';

const orderTable = pgTable(ORDER_TABLE, {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
});

const tagTable = pgTable(TAG_TABLE, {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').notNull(),
  label: text('label').notNull(),
});

@model({ type: 'entity' })
class WhereSQLOrder extends BasePostgresEntity<typeof orderTable> {
  static override schema = orderTable;
}

@datasource({ driver: PGliteDriver })
class WhereSQLDataSource extends BasePostgresDataSource<{}, {}, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: WhereSQLDataSource.name,
      config: {},
      schema: { WhereSQLOrder: orderTable, WhereSQLTag: tagTable },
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

type TOrderRepository = DefaultCRUDRepository<
  typeof orderTable,
  TTableObject<typeof orderTable>,
  TTableInsert<typeof orderTable>,
  IDatabaseExtraOptions,
  WhereSQLDataSource
>;

let client: PGlite;

let dataSource: WhereSQLDataSource;

let orderRepository: TOrderRepository;

const taggedWith = (label: string) => {
  return sql`SELECT ${tagTable.orderId} FROM ${tagTable} WHERE ${tagTable.label} = ${label}`;
};

const ids = (rows: Array<{ id: number }>) => {
  return rows
    .map((row) => {
      return row.id;
    })
    .sort((a, b) => {
      return a - b;
    });
};

beforeAll(async () => {
  client = EmptyPGlite.create();
  await client.waitReady;
  await client.exec(`
    CREATE TABLE ${ORDER_TABLE} (id serial primary key, name text not null);
    CREATE TABLE ${TAG_TABLE} (id serial primary key, order_id integer not null, label text not null);
    INSERT INTO ${ORDER_TABLE} (name) VALUES ('o1'), ('o2'), ('o3'), ('o4');
    INSERT INTO ${TAG_TABLE} (order_id, label) VALUES (1, 'red'), (2, 'red'), (3, 'blue');
  `);

  dataSource = new WhereSQLDataSource({ client });
  orderRepository = new DefaultCRUDRepository<
    typeof orderTable,
    TTableObject<typeof orderTable>,
    TTableInsert<typeof orderTable>,
    IDatabaseExtraOptions,
    WhereSQLDataSource
  >(dataSource, { entityClass: WhereSQLOrder });
});

afterAll(async () => {
  await dataSource.endDriver();
});

describe('Postgres - inSql and ninSql', () => {
  test('find: inSql keeps the rows the subquery returns', async () => {
    const rows = await orderRepository.find({
      filter: { where: { id: { inSql: taggedWith('red') } } },
    });
    expect(ids(rows)).toEqual([1, 2]);
  });

  test('find: ninSql drops them', async () => {
    const rows = await orderRepository.find({
      filter: { where: { id: { ninSql: taggedWith('red') } } },
    });
    expect(ids(rows)).toEqual([3, 4]);
  });

  test('findOne and count agree with find', async () => {
    const where: TWhere = { id: { inSql: taggedWith('blue') } };
    const one = await orderRepository.findOne({ filter: { where } });
    const { count } = await orderRepository.count({ where });
    expect(one?.id).toBe(3);
    expect(count).toBe(1);
  });

  test('an empty subquery matches nothing, and its ninSql matches everything', async () => {
    const inNone = await orderRepository.find({
      filter: { where: { id: { inSql: taggedWith('green') } } },
    });
    const ninNone = await orderRepository.find({
      filter: { where: { id: { ninSql: taggedWith('green') } } },
    });
    expect(inNone).toEqual([]);
    expect(ids(ninNone)).toEqual([1, 2, 3, 4]);
  });

  test('inside or and and groups, beside other keys', async () => {
    const rows = await orderRepository.find({
      filter: {
        where: {
          or: [
            { id: { inSql: taggedWith('blue') } },
            { and: [{ id: { inSql: taggedWith('red') } }, { name: 'o2' }] },
          ],
        },
      },
    });
    expect(ids(rows)).toEqual([2, 3]);
  });

  test('the subquery binds its values as parameters', () => {
    const builder = new PostgresFilterBuilder();
    const where = builder.toWhere({
      tableName: 'WhereSQLOrder',
      schema: orderTable,
      where: { id: { inSql: taggedWith("x' OR '1'='1") } },
    });
    const query = new PgDialect().sqlToQuery(where!);
    expect(query.sql).toContain(`"${ORDER_TABLE}"."id" in (SELECT`);
    expect(query.params).toContain("x' OR '1'='1");
  });

  test('a string is refused with a 400, not run as SQL', () => {
    const builder = new PostgresFilterBuilder();
    const where: TWhere = { id: { inSql: 'SELECT 1' } };
    expect(() => {
      return builder.toWhere({ tableName: 'WhereSQLOrder', schema: orderTable, where });
    }).toThrow(/inSql/);

    try {
      builder.toWhere({ tableName: 'WhereSQLOrder', schema: orderTable, where });
    } catch (error) {
      expect(error).toMatchObject({ statusCode: 400 });
    }
  });
});
