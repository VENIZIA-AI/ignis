import type { TRelationConfig } from '#src/relational/core/models/common/index';
import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import { createClient } from '@libsql/client';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { datasource, model, ReadPermissionRegistry, RelationTypes } from '@venizia/ignis-kernel';
import type { IReadPermissionChecker } from '@venizia/ignis-kernel';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { rm } from 'node:fs/promises';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';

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

const receipt = sqliteTable('rp_receipt', {
  id: integer('id').primaryKey(),
  orderId: integer('order_id'),
});

const category = sqliteTable('rp_category', {
  id: integer('id').primaryKey(),
  parentId: integer('parent_id'),
});

const receiptRelations: TRelationConfig[] = [
  {
    name: 'order',
    type: RelationTypes.ONE,
    schema: order,
    metadata: { fields: [receipt.orderId], references: [order.id] },
  },
];

const categoryRelations: TRelationConfig[] = [
  {
    name: 'parent',
    type: RelationTypes.ONE,
    schema: category,
    metadata: { fields: [category.parentId], references: [category.id] },
  },
];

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
  static override relations = () => {
    return orderRelations;
  };
}

model({
  name: 'rp_order',
  type: 'entity',
  settings: { authorize: { principal: 'order' } },
})(Order);

class Invoice extends BaseSqliteEntity<typeof invoice> {
  static override schema = invoice;
  static override relations = () => {
    return invoiceRelations;
  };
}

model({
  name: 'rp_invoice',
  type: 'entity',
  settings: { authorize: { principal: 'invoice' } },
})(Invoice);

class Payment extends BaseSqliteEntity<typeof payment> {
  static override schema = payment;
  static override relations = () => {
    return paymentRelations;
  };
}

model({
  name: 'rp_payment',
  type: 'entity',
  settings: { authorize: { principal: 'payment' } },
})(Payment);

/** Declares no principal: nothing says who may read it, so it is not checked. */
class Note extends BaseSqliteEntity<typeof note> {
  static override schema = note;
  static override relations = () => {
    return noteRelations;
  };
}

model({ name: 'rp_note', type: 'entity' })(Note);

/** Reads its order by default: the include comes from the model, not from the caller. */
class Receipt extends BaseSqliteEntity<typeof receipt> {
  static override schema = receipt;
  static override relations = () => {
    return receiptRelations;
  };
}

model({
  name: 'rp_receipt',
  type: 'entity',
  settings: {
    query: { filter: { include: [{ relation: 'order' }] } },
  },
})(Receipt);

class Category extends BaseSqliteEntity<typeof category> {
  static override schema = category;
  static override relations = () => {
    return categoryRelations;
  };
}

model({ name: 'rp_category', type: 'entity', settings: { authorize: { principal: 'category' } } })(
  Category,
);

const schema = {
  ['rp_receipt']: receipt,
  ['rp_category']: category,
  receiptRelations: RelationsFactory.create({ source: receipt, relations: receiptRelations })
    .relations,
  categoryRelations: RelationsFactory.create({ source: category, relations: categoryRelations })
    .relations,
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
  'create table rp_receipt (id integer primary key, order_id integer)',
  'create table rp_category (id integer primary key, parent_id integer)',
  'insert into rp_receipt values (1, 1)',
  'insert into rp_category values (1, null), (2, 1)',
  "insert into rp_order values (1, 'o1')",
  'insert into rp_invoice values (10, 1, 500)',
  'insert into rp_payment values (100, 10)',
  'insert into rp_note values (1000, 1)',
];

/** The rows an include adds are not part of the row type the repository declares. */
const related = (row: object, name: string) => {
  return Reflect.get(row, name);
};

const denyOf = (opts: { denied: ReadonlySet<string> }): IReadPermissionChecker => {
  return {
    assertRead: async ({ subjects }) => {
      const refused = subjects.filter((subject) => {
        return opts.denied.has(subject);
      });

      if (refused.length > 0) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_4.Forbidden,
          message: `Authorization denied | action: read | resource: ${refused.join(', ')}`,
        });
      }
    },
  };
};

describe('an include asks the read permission of every related model', () => {
  let client: ReturnType<typeof createClient>;
  let path: string;
  let orders: DefaultSqliteRepository<typeof order>;
  let receipts: DefaultSqliteRepository<typeof receipt>;
  let categories: DefaultSqliteRepository<typeof category>;
  const asked: Array<ReadonlyArray<string>> = [];

  beforeEach(async () => {
    asked.length = 0;
    path = `${process.env.TMPDIR}/rp-${crypto.randomUUID()}.db`;
    client = createClient({ url: `file:${path}` });

    await client.batch(setup, 'write');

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
    datasource({ driver: LibSQLDriver })(Source);
    const source = new Source();
    orders = new DefaultSqliteRepository(source, { entityClass: Order });
    receipts = new DefaultSqliteRepository(source, { entityClass: Receipt });
    categories = new DefaultSqliteRepository(source, { entityClass: Category });
  });

  afterEach(async () => {
    ReadPermissionRegistry.clear();
    client.close();
    await Promise.all(
      ['', '-wal', '-shm', '-journal'].map((suffix) => {
        return rm(`${path}${suffix}`, { force: true });
      }),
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

  const include = (relation: string) => {
    return { filter: { where: { id: 1 }, include: [{ relation }] } };
  };

  test('sales may read orders but not invoices: 403 naming the subject, and no statement runs', async () => {
    install(['invoice']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() => {
      return orders.find(include('invoices'));
    });

    expect(error).toMatchObject({ statusCode: 403 });
    expect(String(Reflect.get(Object(error), 'message'))).toContain('resource: invoice');
    expect(String(Reflect.get(Object(error), 'message'))).not.toContain('500');
    expect(execute).not.toHaveBeenCalled();
  });

  test('with the right granted the same request reads the invoices', async () => {
    install([]);
    const execute = spyOn(client, 'execute');

    const rows = await orders.find(include('invoices'));

    expect(
      related(rows[0], 'invoices').map((row: { id: number }) => {
        return row.id;
      }),
    ).toEqual([10]);
    expect(execute).toHaveBeenCalled();
    expect(asked).toEqual([['invoice']]);
  });

  test('a ranged read that includes a refused model runs no statement, the count included', async () => {
    install(['invoice']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() => {
      return orders.find({ ...include('invoices'), options: { shouldQueryRange: true } });
    });

    expect(error).toMatchObject({ statusCode: 403 });
    expect(execute).not.toHaveBeenCalled();
  });

  test('findOne takes the same path', async () => {
    install(['invoice']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() => {
      return orders.findOne(include('invoices'));
    });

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

    const error = await captureRejection(() => {
      return orders.find({
        filter: {
          where: { id: 1 },
          include: [{ relation: 'invoices', scope: { include: [{ relation: 'payments' }] } }],
        },
      });
    });

    expect(error).toMatchObject({ statusCode: 403 });
    expect(String(Reflect.get(Object(error), 'message'))).toContain('resource: payment');
    expect(execute).not.toHaveBeenCalled();
  });

  test('the same model at three levels (orders, invoices, order, invoices) is asked once', async () => {
    install([]);

    await orders.find({
      filter: {
        where: { id: 1 },
        include: [
          {
            relation: 'invoices',
            scope: {
              include: [{ relation: 'order', scope: { include: [{ relation: 'invoices' }] } }],
            },
          },
        ],
      },
    });

    expect(asked).toEqual([['invoice', 'order']]);
  });

  test('a model without a principal between two that have one is walked through', async () => {
    install([]);

    await orders.find({
      filter: {
        where: { id: 1 },
        include: [{ relation: 'notes', scope: { include: [{ relation: 'order' }] } }],
      },
    });

    expect(asked).toEqual([['order']]);
  });

  test('an include that comes from the default filter of the model is asked too', async () => {
    install(['order']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() => {
      return receipts.find({ filter: {} });
    });

    expect(error).toMatchObject({ statusCode: 403 });
    expect(asked).toEqual([['order']]);
    expect(execute).not.toHaveBeenCalled();
  });

  test('a self-relation is asked once, by its own subject', async () => {
    install(['category']);
    const execute = spyOn(client, 'execute');

    const error = await captureRejection(() => {
      return categories.find({ filter: { where: { id: 2 }, include: [{ relation: 'parent' }] } });
    });

    expect(error).toMatchObject({ statusCode: 403 });
    expect(asked).toEqual([['category']]);
    expect(execute).not.toHaveBeenCalled();
  });

  test('a model with no principal is not asked about', async () => {
    install(['note']);

    const rows = await orders.find(include('notes'));

    expect(related(rows[0], 'notes')).toHaveLength(1);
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
    const execute = spyOn(client, 'execute');

    try {
      const error = await captureRejection(() => {
        return orders.find({ ...include('invoices'), options: { transaction } });
      });

      expect(error).toMatchObject({ statusCode: 403 });
      expect(execute).not.toHaveBeenCalled();
    } finally {
      await transaction.rollback();
    }
  });

  /** What a statement does while it runs: the order in which two reads start and end shows whether they overlap. */
  const timeline = () => {
    const events: string[] = [];
    const original = client.execute.bind(client);
    spyOn(client, 'execute').mockImplementation(async (...args: Parameters<typeof original>) => {
      events.push('start');
      await Bun.sleep(20);
      const result = await original(...args);
      events.push('end');

      return result;
    });

    return events;
  };

  test('without a checker a ranged read with an include still runs its data and count together', async () => {
    const events = timeline();

    await orders.find({ ...include('invoices'), options: { shouldQueryRange: true } });

    expect(events.slice(0, 2)).toEqual(['start', 'start']);
  });

  test('with a checker a ranged read with an include runs its data before its count', async () => {
    install([]);
    const events = timeline();

    await orders.find({ ...include('invoices'), options: { shouldQueryRange: true } });

    expect(events.slice(0, 2)).toEqual(['start', 'end']);
  });

  test('with a checker a ranged read without an include still runs its data and count together', async () => {
    install([]);
    const events = timeline();

    await orders.find({ filter: { where: { id: 1 } }, options: { shouldQueryRange: true } });

    expect(events.slice(0, 2)).toEqual(['start', 'start']);
  });

  test('with no checker installed nothing changes', async () => {
    const rows = await orders.find(include('invoices'));

    expect(related(rows[0], 'invoices')).toHaveLength(1);
    expect(asked).toEqual([]);
  });
});
