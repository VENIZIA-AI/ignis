import type { IModelTable } from '@venizia/ignis-kernel';
import { getTableName, is } from 'drizzle-orm';
import { getTableConfig as getPgTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';

export type TPgTableConfig = ReturnType<typeof getPgTableConfig>;

export type TSqliteTableConfig = ReturnType<typeof getSqliteTableConfig>;

/** The config Drizzle gives for a table of an engine: the entity's own table decides which one. */
export type TTableConfigOf<Schema> = Schema extends PgTable
  ? TPgTableConfig
  : Schema extends SQLiteTable
    ? TSqliteTableConfig
    : never;

/** Drizzle keeps a table's schema under this registered symbol; its typings do not expose it. */
const DRIZZLE_SCHEMA = Symbol.for('drizzle:Schema');

const pgConfigs = new WeakMap<PgTable, TPgTableConfig>();

const sqliteConfigs = new WeakMap<SQLiteTable, TSqliteTableConfig>();

/** Drizzle's own table config of an entity's table, read once for each table, and the table a model registers from it. */
export class TableConfig {
  static of(opts: { schema: PgTable }): TPgTableConfig;
  static of(opts: { schema: SQLiteTable }): TSqliteTableConfig;
  static of(opts: { schema: unknown }): TPgTableConfig | TSqliteTableConfig | undefined;
  static of(opts: { schema: unknown }): TPgTableConfig | TSqliteTableConfig | undefined {
    const { schema } = opts;

    if (is(schema, PgTable)) {
      const known = pgConfigs.get(schema) ?? getPgTableConfig(schema);
      pgConfigs.set(schema, known);

      return known;
    }

    if (is(schema, SQLiteTable)) {
      const known = sqliteConfigs.get(schema) ?? getSqliteTableConfig(schema);
      sqliteConfigs.set(schema, known);

      return known;
    }

    return undefined;
  }

  /** The name and schema of the table, the neutral shape the model registry holds; undefined when the entity has no Drizzle table. It does not read `of`: Drizzle's config runs the table's extra-config callback, which must wait until a caller asks for it. */
  static tableOf(opts: { schema: unknown }): IModelTable | undefined {
    const { schema } = opts;

    if (!is(schema, PgTable) && !is(schema, SQLiteTable)) {
      return undefined;
    }

    return { name: getTableName(schema), schema: Reflect.get(schema, DRIZZLE_SCHEMA) };
  }
}
