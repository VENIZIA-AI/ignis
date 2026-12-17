/** The virtual column cases on a real Postgres engine (PGlite). */
import { customType, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { BasePostgresDataSource } from '@/relational/postgres/datasources';
import { PGliteDriver } from '@/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '@/relational/postgres/models';
import { PGliteDefaultRepository } from './pglite-repositories';
import { defineIncludeVirtualCases } from './include-virtual-cases';
import { EmptyPGlite } from '../fixtures/empty-pglite';

defineIncludeVirtualCases({
  context: {
    engine: 'postgres',
    tableOf: pgTable,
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
    Entity: BasePostgresEntity,
    DataSource: BasePostgresDataSource,
    driver: PGliteDriver,
    Repository: PGliteDefaultRepository,
    open: async ({ setup }) => {
      const client = EmptyPGlite.create();

      for (const statement of setup) {
        await client.exec(statement);
      }

      return {
        client,
        close: () => {
          return client.close();
        },
      };
    },
  },
});
