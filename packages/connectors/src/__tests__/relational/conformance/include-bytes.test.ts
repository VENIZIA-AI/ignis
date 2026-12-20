/** Bytes of an included row decode where there is no global `Buffer`, as a browser build has none. */

import { IncludeStatement } from '#src/relational/core/query/include-statement';
import { expect, test } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import { customType, integer, pgTable } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => {
    return 'bytea';
  },
});

const parent = pgTable('bytes_parent', { id: integer('id').primaryKey() });

const child = pgTable('bytes_child', {
  id: integer('id').primaryKey(),
  up: integer('up'),
  data: bytea('data'),
});

const schema = {
  parent,
  child,
  parentRelations: drizzle.relations(parent, ({ many }) => {
    return { children: many(child) };
  }),
  childRelations: drizzle.relations(child, ({ one }) => {
    return {
      parent: one(parent, { fields: [child.up], references: [parent.id] }),
    };
  }),
};

test('an included bytea value is a Uint8Array without a global Buffer, as a plain read gives it', async () => {
  const client = EmptyPGlite.create();
  const connector = drizzlePglite({ client, schema });
  const config = { columns: {}, with: { children: { columns: { data: true } } } };
  const built = IncludeStatement.build({
    engine: 'postgres',
    connector,
    tableKey: 'parent',
    config,
  });
  const [children] = built.fields;
  const saved = globalThis.Buffer;
  let rows: unknown;

  try {
    Reflect.set(globalThis, 'Buffer', undefined);
    rows = children.decoder.mapFromDriverValue('[["00ff"]]');
  } finally {
    Reflect.set(globalThis, 'Buffer', saved);
  }

  expect(rows).toEqual([{ data: new Uint8Array([0, 255]) }]);
  expect(Reflect.get(Object(Reflect.get(Object(rows), 0)), 'data').constructor).toBe(Uint8Array);
  await client.close();
});
