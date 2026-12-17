import { EchoUtility } from '@/common/internal';
import type { TTableSchemaWithId, TTableColumns } from '@/relational/core/models/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';
import type { SQL } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { ITransformedUpdateData } from './common/update';
import { TableColumnCache } from '@/relational/core/models/column-cache';
import { JsonPathUtility } from './json-path';

/**
 * Splits `data` into plain columns and JSON-path writes, validating every JSON key before any of it
 * becomes SQL. That validation is why this is a base and not a copied skeleton: an engine composing
 * through `sql.raw` is injectable the moment it forgets `JsonPathUtility.validateJsonPathComponents`.
 *
 * Subclasses supply only the JSON composition: `jsonb_set` on Postgres, `json_set` on SQLite.
 */
export abstract class RelationalUpdateBuilder extends BaseHelper {
  /**
   * Wraps `target` so the value lands at `path`. Called once per path, each call receiving the
   * expression built so far, so two paths on one column nest instead of discarding each other.
   */
  protected abstract composeJsonSet(opts: { target: SQL; path: string[]; value: unknown }): SQL;

  /** Separates regular fields from JSON path updates and builds the SQL expressions. */
  transform<Schema extends TTableSchemaWithId>(opts: {
    tableName: string;
    schema: Schema;
    data: Record<string, unknown>;
  }): ITransformedUpdateData {
    const { tableName, schema, data } = opts;
    const columns = TableColumnCache.get(schema);

    if (!columns || Object.keys(columns).length === 0) {
      throw getError({
        message: `[${this.scope}][transform] Table: ${tableName} | Failed to get table columns`,
      });
    }

    const regularFields: Record<string, unknown> = {};
    const jsonExpressions: Record<string, SQL> = {};

    // Own entries only: `for...in` would also walk keys inherited through a replaced prototype.
    const entries = Object.entries(data);

    for (const [key, value] of entries) {
      if (value === undefined) {
        continue;
      }

      if (!JsonPathUtility.isJsonPath({ key })) {
        if (!Object.hasOwn(columns, key)) {
          throw getError({
            message: `[${this.scope}][transform] Table: ${tableName} | Column NOT FOUND | key: '${EchoUtility.toSafeEcho({ value: key })}'`,
          });
        }

        regularFields[key] = value;
        continue;
      }

      const { columnName, path } = this.resolveJsonTarget({ key, columns, tableName });

      // Each path WRAPS the expression built so far. Restarting from the bare
      // column would make the second path on one column discard the first.
      jsonExpressions[columnName] = this.composeJsonSet({
        target: jsonExpressions[columnName] ?? sql.identifier(columns[columnName].name),
        path,
        value,
      });
    }

    // The expression of a path replaces the value of the same column, so one of the two writes would be lost.
    const written = Object.keys(jsonExpressions).find((name) => {
      return Object.hasOwn(regularFields, name);
    });

    if (written !== undefined) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: `[${this.scope}][transform] Table: ${tableName} | Column '${written}' is written whole and by a JSON path in one update | Give one of them`,
      });
    }

    return { regularFields, jsonExpressions };
  }

  /** Combines regular fields and JSON expressions into the final payload for Drizzle's `.set()`. */
  toUpdateData(opts: { transformed: ITransformedUpdateData }): Record<string, unknown> {
    const { regularFields, jsonExpressions } = opts.transformed;

    return { ...regularFields, ...jsonExpressions };
  }

  /**
   * Resolves a JSON-path key to its schema PROPERTY name plus the validated path. The property
   * is what `jsonExpressions` is keyed by, while the emitted SQL quotes the DB column.
   */
  private resolveJsonTarget(opts: { key: string; columns: TTableColumns; tableName: string }): {
    columnName: string;
    path: string[];
  } {
    const { key, columns, tableName } = opts;

    const parsed = JsonPathUtility.parseJsonPath({ key });
    const column = Object.hasOwn(columns, parsed.columnName)
      ? columns[parsed.columnName]
      : undefined;

    if (!column) {
      throw getError({
        message: `[${this.scope}][transform] Table: ${tableName} | Column NOT FOUND | key: '${EchoUtility.toSafeEcho({ value: parsed.columnName })}'`,
      });
    }

    // `scope` is the concrete subclass name, so both message
    // forms keep naming the builder that actually ran.
    JsonPathUtility.validateJsonColumnType({
      column,
      columnName: parsed.columnName,
      tableName,
      methodName: `${this.scope}.transform`,
    });

    JsonPathUtility.validateJsonPathComponents({
      path: parsed.path,
      tableName,
      methodName: `${this.scope}.transform`,
    });

    if (parsed.path.length === 0) {
      throw getError({
        message: `[${this.scope}][transform] Table: ${tableName} | Empty JSON path for column '${parsed.columnName}'`,
      });
    }

    return parsed;
  }
}
