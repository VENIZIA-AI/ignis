import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import type { IRelationalConnection, IRelationalDriver } from '#src/relational/core/drivers/index';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

export type { IStatementResult } from '#src/relational/core/drivers/index';

/**
 * Drizzle connector for any Postgres driver: `NodePgDatabase` and `PostgresJsDatabase` both extend
 * `PgDatabase`, differing only in the query-result HKT.
 */
export type TRelationalConnector<
  DataSourceSchema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
> = PgDatabase<PgQueryResultHKT, DataSourceSchema>;

/** Alias of {@link TRelationalConnector}: a Drizzle connector for any Postgres driver. */
export type TAnyConnector<DataSourceSchema extends TAnyDataSourceSchema = TAnyDataSourceSchema> =
  TRelationalConnector<DataSourceSchema>;

/**
 * Postgres narrowing: the neutral `IRelationalConnection<TConnector>` is parameterized by the
 * connector type, not by `Schema`. Aliased rather than re-exported so callers keep writing
 * `TRelationalConnection<Schema>` and getting `connector: TRelationalConnector<Schema>`.
 */
export type TRelationalConnection<Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema> =
  IRelationalConnection<TRelationalConnector<Schema>>;

/** Postgres narrowing: the connector is always a `PgDatabase`. */
export type TRelationalDriver<
  Schema extends TAnyDataSourceSchema = TAnyDataSourceSchema,
  Client = unknown,
> = IRelationalDriver<TRelationalConnector<Schema>, Client>;
