import { ArtifactTypes, MetadataRegistry } from '#src/helpers/inversion/index';
import type { IDataSourceMetadata } from '#src/helpers/inversion/index';
import { DurationMultipliers } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { DataSourceOpenModes } from '../../datasources/index.ts';
import { injectable, InjectableConfig } from '../injectable.ts';

/**
 * Registers a datasource with driver and auto-discovery settings.
 *
 * @example
 * ```typescript
 * import { datasource } from '@venizia/ignis';
 * import { BasePostgresDataSource } from '@venizia/ignis-connectors/postgres';
 * import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
 * import { Pool } from 'pg';
 *
 * export @datasource({ driver: NodePostgresDriver })
 * class AppDataSource extends BasePostgresDataSource<{ connectionString: string }> {
 *   constructor() { super({ name: AppDataSource.name, config: { connectionString: 'postgres://localhost/app' } }); }
 *   override configure(): void { this.client = new Pool(this.settings); }
 *   override getConnectionString(): string { return this.settings.connectionString; }
 * }
 * ```
 */
export const datasource = (metadata?: IDataSourceMetadata): ClassDecorator => {
  return (target) => {
    const openTimeout = metadata?.open?.timeout;

    // A `value` of 0 waits for ever; anything the helper refuses (negative, not a number, an unknown unit) throws here, where `@datasource` is written.
    if (openTimeout !== undefined) {
      DurationMultipliers.requireMilliseconds({
        duration: openTimeout,
        name: `${target.name} @datasource open.timeout`,
      });
    }

    const openMode = metadata?.open?.on;

    // Untyped JS callers: a misspelt mode would silently mean "start", so it is refused where it is written.
    if (openMode !== undefined && !DataSourceOpenModes.isValid(openMode)) {
      throw getError({
        message: `[datasource][@datasource][${target.name}] Invalid metadata | Unknown 'open.on': ${String(openMode)} | Expected one of: ${DataSourceOpenModes.values().join(', ')}`,
      });
    }

    injectable({
      type: ArtifactTypes.DATASOURCE,
      ...InjectableConfig.pickRegistrationOptions({ metadata: metadata ?? {} }),
    })(target);
    MetadataRegistry.getInstance().datasources.setMetadata({ target, metadata });
  };
};
