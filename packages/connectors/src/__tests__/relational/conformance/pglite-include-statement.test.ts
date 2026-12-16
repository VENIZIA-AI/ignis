/** The include statement cases on a real Postgres engine (PGlite). */
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { defineIncludeStatementCases } from './include-statement-cases';

// The `json` and `jsonb` type ids.
const JSON_TYPES = [114, 3802];

defineIncludeStatementCases({
  target: 'pglite',
  open: async ({ schema, setup, parseJson, casing }) => {
    const client = new PGlite(
      parseJson
        ? {
            parsers: Object.fromEntries(
              JSON_TYPES.map((id) => {
                return [id, parseJson];
              }),
            ),
          }
        : {},
    );
    await client.exec(setup);

    return {
      db: drizzle({ client, schema, casing }),
      close: () => {
        return client.close();
      },
    };
  },
});
