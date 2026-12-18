import type { AbstractDataSource, IDataSource, TAnyDataSourceSchema } from '#src/datasources/index';
import type { AbstractEntity } from '#src/models/index';
import type { IRepository } from '#src/repositories/index';

/** Structurally a datasource, so a typed `IArtifactIndex` accepts it without a cast; never configured. */
export class ProbeDataSource implements IDataSource {
  name = ProbeDataSource.name;
  settings = {};
  schema: TAnyDataSourceSchema = {};

  getSettings(): object {
    return this.settings;
  }

  getSchema(): TAnyDataSourceSchema {
    return this.schema;
  }

  configure(): Promise<void> {
    return Promise.resolve();
  }
}

/** Structurally a repository; the two members are declared, never assigned - registration reads the class, not an instance. */
export class ProbeRepository implements IRepository {
  dataSource!: AbstractDataSource;
  entity!: AbstractEntity;

  getEntity(): AbstractEntity {
    return this.entity;
  }
}
