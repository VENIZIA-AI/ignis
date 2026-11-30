import type { SQL } from 'drizzle-orm';

/** Update data split into plain column values and JSON-path updates that need SQL expressions. */
export interface ITransformedUpdateData {
  /** Regular field updates (non-JSON-path keys) */
  regularFields: Record<string, unknown>;

  /** SQL expressions for JSON path updates, keyed by the schema PROPERTY name - not the column name, which is what the emitted SQL quotes. The two diverge whenever a column is declared as `jsonb('meta_data')` under a property called `metadata`. */
  jsonExpressions: Record<string, SQL>;
}
