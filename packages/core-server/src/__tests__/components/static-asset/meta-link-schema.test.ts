import 'reflect-metadata';

import { model } from '#src/metadata/index';
import type { BaseApplication } from '#src/applications/index';
import { StaticAssetComponent } from '#src/components/static-asset/index';
import type { DiskHelper } from '@venizia/ignis-helpers';
import type {
  TMetaLinkConfig,
  TStaticAssetComponentOptions,
} from '#src/components/static-asset/common/index';
import { BaseMetaLinkModel } from '#src/components/static-asset/models/index';
import {
  BaseRelationalEntity,
  type DefaultCRUDRepository,
  PostgresIdEnricher,
  PostgresTzEnricher,
} from '@venizia/ignis-connectors/postgres';
import { boolean, index, integer, jsonb, pgSchema, pgTable, text } from 'drizzle-orm/pg-core';
import { expect, test } from 'bun:test';

/**
 * The MetaLink table belongs to the application, not to IGNIS. An application is free to put it in
 * a Postgres schema of its own, and the option types have to accept that - the constraint is the
 * ROW the component reads and writes, never the table it happens to live in.
 */
const applicationSchema = pgSchema('commerce');

/** Every column `BaseMetaLinkModel.schema` declares, so only the Postgres schema differs. */
const metaLinkColumns = () => {
  return {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresTzEnricher.generateColumnDefs(),
    bucketName: text('bucket_name').notNull(),
    objectName: text('object_name').notNull(),
    link: text().notNull(),
    mimetype: text().notNull(),
    size: integer().notNull(),
    etag: text(),
    metadata: jsonb().$type<Record<string, unknown>>(),
    storageType: text('storage_type').notNull(),
    isSynced: boolean('is_synced').notNull().default(false),
    variant: text(),
    sequence: integer().notNull().default(0),
    principalType: text('principal_type'),
    principalId: text('principal_id'),
  };
};

@model({ migration: { use: false } })
class NamespacedMetaLinkModel extends BaseRelationalEntity<typeof NamespacedMetaLinkModel.schema> {
  static override schema = applicationSchema.table('MetaLink', metaLinkColumns(), (def) => {
    return [index('IDX_Namespaced_MetaLink_bucketName').on(def.bucketName)];
  });
}

/** `objectName` is missing. The component reads that field, so this table has to stay refused. */
@model({ migration: { use: false } })
class IncompleteMetaLinkModel extends BaseRelationalEntity<typeof IncompleteMetaLinkModel.schema> {
  static override schema = pgTable('IncompleteMetaLink', {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresTzEnricher.generateColumnDefs(),
    bucketName: text('bucket_name').notNull(),
    link: text().notNull(),
    mimetype: text().notNull(),
    size: integer().notNull(),
    storageType: text('storage_type').notNull(),
    isSynced: boolean('is_synced').notNull().default(false),
  });
}

declare const defaultRepository: DefaultCRUDRepository<typeof BaseMetaLinkModel.schema>;

declare const namespacedRepository: DefaultCRUDRepository<typeof NamespacedMetaLinkModel.schema>;

declare const incompleteRepository: DefaultCRUDRepository<typeof IncompleteMetaLinkModel.schema>;

declare const diskHelper: DiskHelper;

declare const application: BaseApplication;

/**
 * Never called. `tsc` checks the body during the build, which is where these assertions run - the
 * repositories above are `declare`d, so evaluating this at module load would find nothing.
 */
export const metaLinkTypeAssertions = (): Record<string, unknown> => {
  /** The framework's own table keeps working with no type argument at all. */
  const defaultTable: TMetaLinkConfig = {
    repository: defaultRepository,
  };

  /** The same columns under `commerce` are accepted. */
  const namespacedTable: TMetaLinkConfig<typeof NamespacedMetaLinkModel.schema> = {
    repository: namespacedRepository,
  };

  /** And the component options carry that table through, which is the shape an application binds. */
  const namespacedOptions: TStaticAssetComponentOptions<typeof NamespacedMetaLinkModel.schema> = {
    asset: {
      basePath: '/assets',
      helper: diskHelper,
      bucket: 'assets',
      serverUpload: { use: true },
      directUpload: { use: false },
      metaLink: { use: true, ...namespacedTable },
    },
  };

  /**
   * The shape a consumer reaches for after `component(Ctor, { options })` landed: options carrying
   * a namespaced table, handed straight to the component. The class has to be generic for this -
   * a bare `BaseComponent<TStaticAssetComponentOptions>` pins the options to the shipped table.
   */
  const componentRegistration = () => {
    return application.component(StaticAssetComponent, { options: namespacedOptions });
  };

  const incompleteTable = {
    repository: incompleteRepository,
    // @ts-expect-error a table missing a MetaLink column stays refused, whatever its Postgres schema
  } satisfies TMetaLinkConfig<typeof IncompleteMetaLinkModel.schema>;

  return {
    defaultTable,
    namespacedTable,
    namespacedOptions,
    incompleteTable,
    componentRegistration,
  };
};

test('the MetaLink option types accept an application table in its own Postgres schema', () => {
  // The assertions above are checked by `tsc` during the build; this keeps the file in the suite.
  expect(NamespacedMetaLinkModel.schema).toBeDefined();
  expect(BaseMetaLinkModel.schema).toBeDefined();
});
