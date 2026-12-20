/** The virtual column cases on a real Postgres engine (PGlite). */

import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { customType, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { defineIncludeVirtualCases } from './include-virtual-cases.ts';
import { PGliteDefaultRepository } from './pglite-repositories.ts';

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
