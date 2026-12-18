import { EnvironmentKeys } from '#src/common/environments';
import { datasource, type TAnyDataSourceSchema, type TValueOrPromise } from '@venizia/ignis';
import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
import { PostgresJsDriver } from '@venizia/ignis-connectors/postgres/postgres-js';
import {
  SupabasePooler,
  PoolerModes,
  type TPoolerMode,
} from '@venizia/ignis-connectors/postgres/supabase';
import { AppEnvs, getError, Parser } from '@venizia/ignis-helpers';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import type { Sql } from 'postgres';

interface IDataSourceConfigs {
  url: string;
  mode: TPoolerMode;
  max?: number;
}

/**
 * The one datasource in this example. Supabase is unmodified PostgreSQL, so it is not a separate
 * connector - it varies the DRIVER, not the SQL dialect. Everything Supabase-specific lives here:
 * postgres-js instead of pg, and the pooler-mode preset that decides `prepare`.
 */
@datasource({ driver: PostgresJsDriver })
export class SupabaseDataSource extends BasePostgresDataSource<
  IDataSourceConfigs,
  TAnyDataSourceSchema,
  {},
  Sql // getClient() is honestly typed as postgres-js's Sql, not pg.Pool
> {
  constructor() {
    super({
      name: SupabaseDataSource.name,
      config: {
        url: AppEnvs.getRequired(EnvironmentKeys.APP_ENV_SUPABASE_DATABASE_URL),
        mode: AppEnvs.get<TPoolerMode>(EnvironmentKeys.APP_ENV_SUPABASE_POOLER_MODE, {
          transform: (raw) => {
            return raw !== undefined && PoolerModes.isValid(raw) ? raw : PoolerModes.DIRECT;
          },
        }),
        max: AppEnvs.get(EnvironmentKeys.APP_ENV_SUPABASE_POOL_MAX, {
          transform: (raw) => {
            const size = Parser.toNumber({
              input: raw,
              orElse: ({ result }) => {
                if (result.isMissing) {
                  return undefined;
                }

                throw result.error;
              },
            });

            if (size !== undefined && !Number.isInteger(size)) {
              throw getError({
                message: `[${SupabaseDataSource.name}] ${EnvironmentKeys.APP_ENV_SUPABASE_POOL_MAX} must be a whole number`,
              });
            }

            return size;
          },
        }),
      },
      // NO schema property - auto-discovered from @repository bindings.
    });
  }

  override async configure(): Promise<void> {
    const { url, mode, max } = this.settings;

    this.client = postgres(url, SupabasePooler.buildPostgresJsOptions({ mode, max }));

    // Plain Postgres persists between runs, unlike PGlite - but drizzle tracks applied migrations in
    // its own table, so running this against a database that already has them is a no-op. Mirrors the
    // other quickstarts: the app applies its own schema at boot, one command to run it.
    await migrate(drizzle({ client: this.client }), { migrationsFolder: './migration' });
  }

  override getConnectionString(): TValueOrPromise<string> {
    return this.settings.url;
  }
}
