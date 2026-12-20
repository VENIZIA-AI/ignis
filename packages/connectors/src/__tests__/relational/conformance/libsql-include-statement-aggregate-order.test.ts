/** The include statement cases on libsql, with each level's order kept inside the aggregate. */
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { defineIncludeStatementCases } from './include-statement-cases.ts';

defineIncludeStatementCases({
  target: 'libsql',
  isOrderInAggregate: true,
  open: async ({ schema, setup, casing }) => {
    const client = createClient({ url: ':memory:' });
    await client.executeMultiple(setup);

    return {
      db: drizzle({ client, schema, casing }),
      close: async () => {
        return client.close();
      },
    };
  },
});
