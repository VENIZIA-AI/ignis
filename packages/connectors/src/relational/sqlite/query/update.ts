import { TableColumnCache } from '#src/relational/core/models/column-cache';
import type { TTableSchemaWithId } from '#src/relational/core/models/common/index';
import type { ITransformedUpdateData } from '#src/relational/core/query/common/index';
import { RelationalUpdateBuilder } from '#src/relational/core/query/update';
import type { SQL } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { SqliteJSONPath } from './json-path.ts';

/**
 * Composes nested JSON path updates as chained `json_set` calls - SQLite's `jsonb_set`. The neutral
 * base owns the split and the path validation.
 */
export class SqliteUpdateBuilder extends RelationalUpdateBuilder {
  constructor() {
    super({ scope: SqliteUpdateBuilder.name });
  }

  override transform<Schema extends TTableSchemaWithId>(opts: {
    tableName: string;
    schema: Schema;
    data: Record<string, unknown>;
  }): ITransformedUpdateData {
    const { tableName, schema } = opts;

    const transformed = super.transform(opts);

    // Checked on the way out: the base keys `jsonExpressions` by
    // schema property, which is what resolves back to a column.
    const columns = TableColumnCache.get(schema);

    for (const columnName in transformed.jsonExpressions) {
      SqliteJSONPath.assertNotBlob({
        column: columns[columnName],
        tableName,
        scope: `[${SqliteUpdateBuilder.name}][transform]`,
      });
    }

    return transformed;
  }

  /**
   * Path and value are BOUND, never interpolated: unlike the extraction side, nothing here has to
   * survive `sql.raw`. `json(...)` is what keeps an object, an array or `true` from being stored as
   * a JSON string.
   */
  protected override composeJSONSet(opts: { target: SQL; path: string[]; value: unknown }): SQL {
    const { target, path, value } = opts;

    const serialized = JSON.stringify(value);

    // Chained rather than merged: an all-digit component yields both
    // readings, and only the one matching the stored shape applies.
    return SqliteJSONPath.toPaths({ path }).reduce((composed, literal) => {
      return sql`json_set(${composed}, ${literal}, json(${serialized}))`;
    }, target);
  }
}
