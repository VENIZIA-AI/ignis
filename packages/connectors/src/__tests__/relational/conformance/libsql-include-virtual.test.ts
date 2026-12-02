/** The virtual column cases on libsql. */
import { createClient } from '@libsql/client';
import { rm } from 'node:fs/promises';
import { customType, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { BaseSqliteDataSource } from '@/relational/sqlite/datasources';
import { LibSqlDriver } from '@/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '@/relational/sqlite/models';
import { DefaultSqliteRepository } from '@/relational/sqlite/repositories';
import { defineIncludeVirtualCases } from './include-virtual-cases';

defineIncludeVirtualCases({
  context: {
    engine: 'sqlite',
    tableOf: sqliteTable,
    integer,
    text,
    custom: ({ name, fromDriver }) =>
      customType<{ data: unknown; driverData: unknown }>({ dataType: () => 'text', fromDriver })(
        name,
      ),
    Entity: BaseSqliteEntity,
    DataSource: BaseSqliteDataSource,
    driver: LibSqlDriver,
    Repository: DefaultSqliteRepository,
    open: async ({ setup, encoding }) => {
      // A file database, so that a transaction sees the same data.
      const path = `${process.env.TMPDIR}/wire-${crypto.randomUUID()}.db`;
      const client = createClient({ url: `file:${path}` });

      if (encoding) {
        await client.execute(`pragma encoding = '${encoding}'`);
      }

      for (const statement of setup) {
        await client.execute(statement);
      }

      return {
        client,
        close: async () => {
          client.close();

          // Only the files this database made.
          await Promise.all(
            ['', '-wal', '-shm', '-journal'].map((suffix) =>
              rm(`${path}${suffix}`, { force: true }),
            ),
          );
        },
      };
    },
  },
});
