import { createClient } from '@libsql/client';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { RelationTypes, ReadPermissionRegistry, datasource, model } from '@venizia/ignis-kernel';
import type { IReadPermissionChecker } from '@venizia/ignis-kernel';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { rm } from 'node:fs/promises';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { TRelationConfig } from '@/relational/core/models/common';
import { RelationsFactory } from '@/relational/core/models/relation-factory';
import { BaseSqliteDataSource } from '@/relational/sqlite/datasources';
import { LibSqlDriver } from '@/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '@/relational/sqlite/models';
import { DefaultSqliteRepository } from '@/relational/sqlite/repositories';
import { captureRejection } from '../meilisearch/connector/test-helpers';

/**
 * An include reads related models, so the caller needs the right to read them too. The data layer asks the installed
 * ReadPermissionRegistry checker, once per read, before any statement runs. Order and Invoice stand for the case
 * "sales may read orders but not invoices".
 */
const ORDER_TABLE = 'rp_order';
const INVOICE_TABLE = 'rp_invoice';
const PAYMENT_TABLE = 'rp_payment';
const NOTE_TABLE = 'rp_note';
const order = sqliteTable(ORDER_TABLE, { id: integer('id').primaryKey(), name: text('name') });
const invoice = sqliteTable('rp_invoice', {
  id: integer('id').primaryKey(),
  orderId: integer('order_id'),
  amount: integer('amount'),
});
const payment = sqliteTable('rp_payment', {
  id: integer('id').primaryKey(),
  invoiceId: integer('invoice_id'),
});
const note = sqliteTable('rp_note', {
  id: integer('id').primaryKey(),
  orderId: integer('order_id'),
});

const orderRelations: TRelationConfig[] = [
  {
    name: 'invoices',
    type: RelationTypes.MANY,
    schema: invoice,
    metadata: { relationName: 'order' },
  },
  { name: 'notes', type: RelationTypes.MANY, schema: note, metadata: { relationName: 'order' } },
];
const invoiceRelations: TRelationConfig[] = [
  {
    name: 'order',
    type: RelationTypes.ONE,
    schema: order,
    metadata: { fields: [invoice.orderId], references: [order.id] },
  },
  {
    name: 'payments',
    type: RelationTypes.MANY,
    schema: payment,
    metadata: { relationName: 'invoice' },
  },
];
const paymentRelations: TRelationConfig[] = [
  {
    name: 'invoice',
    type: RelationTypes.ONE,
    schema: invoice,
    metadata: { fields: [payment.invoiceId], references: [invoice.id] },
  },
];
const noteRelations: TRelationConfig[] = [
  {
    name: 'order',
    type: RelationTypes.ONE,
    schema: order,
    metadata: { fields: [note.orderId], references: [order.id] },
  },
];

class Order extends BaseSqliteEntity<typeof order> {
  static override schema = order;
  static override relations = () => orderRelations;
}
model({
  name: 'rp_order',
  type: 'entity',
  settings: { authorize: { principal: 'order' } },
})(Order);

class Invoice extends BaseSqliteEntity<typeof invoice> {
  static override schema = invoice;
  static override relations = () => invoiceRelations;
}
model({
  name: 'rp_invoice',
  type: 'entity',
  settings: { authorize: { principal: 'invoice' } },
})(Invoice);

class Payment extends BaseSqliteEntity<typeof payment> {
  static override schema = payment;
  static override relations = () => paymentRelations;
}
model({
  name: 'rp_payment',
  type: 'entity',
  settings: { authorize: { principal: 'payment' } },
})(Payment);

/** Declares no principal: nothing says who may read it, so it is not checked. */
class Note extends BaseSqliteEntity<typeof note> {
  static override schema = note;
  static override relations = () => noteRelations;
}
model({ name: 'rp_note', type: 'entity' })(Note);

const schema = {
  [ORDER_TABLE]: order,
  [INVOICE_TABLE]: invoice,
  [PAYMENT_TABLE]: payment,
  [NOTE_TABLE]: note,
  orderRelations: RelationsFactory.create({ source: order, relations: orderRelations }).relations,
  invoiceRelations: RelationsFactory.create({ source: invoice, relations: invoiceRelations })
    .relations,
  paymentRelations: RelationsFactory.create({ source: payment, relations: paymentRelations })
    .relations,
  noteRelations: RelationsFactory.create({ source: note, relations: noteRelations }).relations,
};

const setup = [
  'create table rp_order (id integer primary key, name text)',
  'create table rp_invoice (id integer primary key, order_id integer, amount integer)',
  'create table rp_payment (id integer primary key, invoice_id integer)',
  'create table rp_note (id integer primary key, order_id integer)',
  "insert into rp_order values (1, 'o1')",
  'insert into rp_invoice values (10, 1, 500)',
  'insert into rp_payment values (100, 10)',
  'insert into rp_note values (1000, 1)',
];

const denyOf = (opts: { denied: ReadonlySet<string> }): IReadPermissionChecker => ({
  assertRead: async ({ subjects }) => {
    const refused = subjects.filter((subject) => opts.denied.has(subject));

    if (refused.length > 0) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Forbidden,
        message: `Authorization denied | action: read | resource: ${refused.join(', ')}`,
      });
    }
  },
});

describe('an include asks the read permission of every related model', () => {
  let client: ReturnType<typeof createClient>;
  let path: string;
  let orders: DefaultSqliteRepository<any>;
  const asked: Array<ReadonlyArray<string>> = [];

  beforeEach(async () => {
    asked.length = 0;
    path = `${process.env.TMPDIR}/rp-${crypto.randomUUID()}.db`;
    client = createClient({ url: `file:${path}` });

    for (const statement of setup) {
      await client.execute(statement);
    }

    class Source extends BaseSqliteDataSource {
      constructor() {
        super({ name: 'ReadPermissionSource', config: { url: `file:${path}` }, schema });
        Reflect.set(this, 'client', client);
      }

      override configure() {}

      override getConnectionString() {
        return 'rp://memory';
      }
    }
    datasource({ driver: LibSqlDriver })(Source);
    orders = new DefaultSqliteRepository(new Source(), { entityClass: Order });
  });

  afterEach(async () => {
    ReadPermissionRegistry.clear();
    client.close();
    await Promise.all(
      ['', '-wal', '-shm', '-journal'].map((suffix) => rm(`${path}${suffix}`, { force: true })),
    );
  });

  const install = (denied: string[] = []) => {
    const checker = denyOf({ denied: new Set(denied) });
    ReadPermissionRegistry.set({
      checker: {
        assertRead: async (opts) => {
          asked.push([...opts.subjects]);

          return checker.assertRead(opts);
        },
      },
    });
  };

  const include = (relation: string) => ({ filter: { where: { id: 1 }, include: [{ relation }] } });

  test('sales may read orders but not invoices: 403 naming the subject, and no statement runs', async () => {
    install(['invoice']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() => orders.find(include('invoices')));

    expect(error).toMatchObject({ statusCode: 403 });
    expect(String(Reflect.get(Object(error), 'message'))).toContain('resource: invoice');
    expect(String(Reflect.get(Object(error), 'message'))).not.toContain('500');
    expect(execute).not.toHaveBeenCalled();
  });

  test('with the right granted the same request reads the invoices', async () => {
    install([]);
    const execute = spyOn(client, 'execute');

    const rows = await orders.find(include('invoices'));

    expect(rows[0].invoices.map((row: { id: number }) => row.id)).toEqual([10]);
    expect(execute).toHaveBeenCalled();
    expect(asked).toEqual([['invoice']]);
  });

  test('a ranged read that includes a refused model runs no statement, the count included', async () => {
    install(['invoice']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() =>
      orders.find({ ...include('invoices'), options: { shouldQueryRange: true } }),
    );

    expect(error).toMatchObject({ statusCode: 403 });
    expect(execute).not.toHaveBeenCalled();
  });

  test('findOne takes the same path', async () => {
    install(['invoice']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() => orders.findOne(include('invoices')));

    expect(error).toMatchObject({ statusCode: 403 });
    expect(execute).not.toHaveBeenCalled();
  });

  test('every level of a nested include is asked, in one call', async () => {
    install([]);

    await orders.find({
      filter: {
        where: { id: 1 },
        include: [{ relation: 'invoices', scope: { include: [{ relation: 'payments' }] } }],
      },
    });

    expect(asked).toEqual([['invoice', 'payment']]);
  });

  test('a refusal at a deep level stops the read before any statement', async () => {
    install(['payment']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() =>
      orders.find({
        filter: {
          where: { id: 1 },
          include: [{ relation: 'invoices', scope: { include: [{ relation: 'payments' }] } }],
        },
      }),
    );

    expect(error).toMatchObject({ statusCode: 403 });
    expect(String(Reflect.get(Object(error), 'message'))).toContain('resource: payment');
    expect(execute).not.toHaveBeenCalled();
  });

  test('the same model at two levels is asked once', async () => {
    install([]);

    await orders.find({
      filter: {
        where: { id: 1 },
        include: [{ relation: 'invoices', scope: { include: [{ relation: 'order' }] } }],
      },
    });

    expect(asked).toEqual([['invoice', 'order']]);
  });

  test('a model with no principal is not asked about', async () => {
    install(['note']);

    const rows = await orders.find(include('notes'));

    expect(rows[0].notes).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  test('a read without an include asks nothing', async () => {
    install(['invoice', 'order']);

    const rows = await orders.find({ filter: { where: { id: 1 } } });

    expect(rows).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  test('inside a transaction the include is checked the same way', async () => {
    install(['invoice']);
    const transaction = await orders.beginTransaction();

    try {
      const error = await captureRejection(() =>
        orders.find({ ...include('invoices'), options: { transaction } }),
      );

      expect(error).toMatchObject({ statusCode: 403 });
    } finally {
      await transaction.rollback();
    }
  });

  test('with no checker installed nothing changes', async () => {
    const rows = await orders.find(include('invoices'));

    expect(rows[0].invoices).toHaveLength(1);
    expect(asked).toEqual([]);
  });
});
