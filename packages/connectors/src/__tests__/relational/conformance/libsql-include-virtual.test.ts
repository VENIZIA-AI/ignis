/** The virtual column cases on libsql. */

import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import { createClient } from '@libsql/client';
import { customType, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { rm } from 'node:fs/promises';
import { defineIncludeVirtualCases } from './include-virtual-cases.ts';

defineIncludeVirtualCases({
  context: {
    engine: 'sqlite',
    tableOf: sqliteTable,
    integer,
    text,
    custom: ({ name, fromDriver }) => {
      return customType<{ data: unknown; driverData: unknown }>({
        dataType: () => {
          return 'text';
        },
        fromDriver,
      })(name);
    },
    Entity: BaseSqliteEntity,
    DataSource: BaseSqliteDataSource,
    driver: LibSQLDriver,
    Repository: DefaultSqliteRepository,
    open: async ({ setup, encoding }) => {
      // A file database, so that a transaction sees the same data.
      const path = `${process.env.TMPDIR}/wire-${crypto.randomUUID()}.db`;
      const client = createClient({ url: `file:${path}` });

      if (encoding) {
        await client.execute(`pragma encoding = '${encoding}'`);
      }

      await client.batch(setup, 'write');

      return {
        client,
        close: async () => {
          client.close();

          // Only the files this database made.
          await Promise.all(
            ['', '-wal', '-shm', '-journal'].map((suffix) => {
              return rm(`${path}${suffix}`, { force: true });
            }),
          );
        },
      };
    },
  },
});
