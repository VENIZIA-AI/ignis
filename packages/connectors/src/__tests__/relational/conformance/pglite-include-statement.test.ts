/** The include statement cases on a real Postgres engine (PGlite). */
import { drizzle } from 'drizzle-orm/pglite';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { defineIncludeStatementCases } from './include-statement-cases.ts';

// The `json` and `jsonb` type ids.
const JSON_TYPES = [114, 3802];

defineIncludeStatementCases({
  target: 'pglite',
  open: async ({ schema, setup, parseJSON, casing }) => {
    const client = EmptyPGlite.create({
      parsers: parseJSON
        ? Object.fromEntries(
            JSON_TYPES.map((id) => {
              return [id, parseJSON];
            }),
          )
        : undefined,
    });
    await client.exec(setup);

    return {
      db: drizzle({ client, schema, casing }),
      close: () => {
        return client.close();
      },
    };
  },
});
