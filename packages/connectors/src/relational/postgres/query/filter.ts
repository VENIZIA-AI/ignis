import type { TTableColumns } from '#src/relational/core/models/common/index';
import { FilterBuilder } from '#src/relational/core/query/filter';
import type { IOrderRecord } from '#src/relational/core/query/order-records';
import type { TConstValue } from '@venizia/ignis-helpers/common';
import type { TQueryOperatorHandlers } from '@venizia/ignis-kernel';
import { Sorts } from '@venizia/ignis-kernel';
import type { SQL } from 'drizzle-orm';
import { sql, StringChunk } from 'drizzle-orm';
import { PostgresJSONPath } from './json-path.ts';
import { PostgresQueryOperators } from './operators.ts';

const SORT_KEYWORDS: Record<TConstValue<typeof Sorts>, string> = {
  [Sorts.ASC]: 'ASC',
  [Sorts.DESC]: 'DESC',
};

const CAST_OPEN = new StringChunk('CASE WHEN (');

const CAST_GUARD = new StringChunk(") ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (");

const CAST_CLOSE = new StringChunk(')::numeric ELSE NULL END');

/** Adds the Postgres operator table and `#>>`/`#>` JSON-path syntax to the neutral translation. */
export class PostgresFilterBuilder extends FilterBuilder {
  protected override get operators(): TQueryOperatorHandlers {
    return PostgresQueryOperators.FNS;
  }

  protected override buildJSONWhereCondition(opts: {
    key: string;
    value: unknown;
    columns: TTableColumns;
    tableName: string;
  }): SQL[] {
    const { key, value, columns, tableName } = opts;

    const { column, path } = this.validateJSONColumn({
      key,
      columns,
      tableName,
      methodName: 'buildJSONWhereCondition',
    });

    // The Drizzle column chunk is qualified or aliased like a plain key. `#>>` yields text, so a
    // numeric operand needs the regex-guarded cast (a non-numeric value stays NULL).
    const pathSuffix = new StringChunk(` #>> '{${PostgresJSONPath.toElements({ path })}}'`);

    const operators = this.toOperatorObject({ value });

    if (!operators) {
      const jsonExtraction = this.jsonNeedsNumericCast({
        operators: this.toBareJSONOperators({ value }),
      })
        ? this.toSafeNumericCast({ column, pathSuffix })
        : sql.join([column, pathSuffix]);

      return [this.buildValueCondition({ column: jsonExtraction, value })];
    }

    return this.buildJSONOperatorConditions({
      jsonPath: sql.join([column, pathSuffix]),
      safeNumericCast: this.toSafeNumericCast({ column, pathSuffix }),
      operators,
    });
  }

  /** One flat fragment: every nested `SQL` level costs a render pass. */
  private toSafeNumericCast(opts: { column: TTableColumns[string]; pathSuffix: StringChunk }): SQL {
    const { column, pathSuffix } = opts;

    return sql.join([CAST_OPEN, column, pathSuffix, CAST_GUARD, column, pathSuffix, CAST_CLOSE]);
  }

  protected override buildJSONOrderBy(opts: {
    key: string;
    direction: TConstValue<typeof Sorts>;
    columns: TTableColumns;
    tableName: string;
  }): SQL {
    const { key, direction, columns, tableName } = opts;

    const { column, path } = this.validateJSONColumn({
      key,
      columns,
      tableName,
      methodName: 'buildJSONOrderBy',
    });

    return sql.join([
      column,
      new StringChunk(
        ` #> '{${PostgresJSONPath.toElements({ path })}}' ${SORT_KEYWORDS[direction]}`,
      ),
    ]);
  }

  protected override buildJSONOrderValue(opts: {
    key: string;
    columns: TTableColumns;
    tableName: string;
  }): Pick<IOrderRecord, 'column' | 'expression'> {
    const { column, path } = this.validateJSONColumn({ ...opts, methodName: 'buildJSONOrderBy' });

    return {
      column,
      expression: sql.join([
        column,
        new StringChunk(` #> '{${PostgresJSONPath.toElements({ path })}}'`),
      ]),
    };
  }
}

// No `as FilterBuilder` alias here: that name belongs to the neutral tier, and re-exporting this
// subclass under it publishes two different classes under one name across sibling sub-paths.
