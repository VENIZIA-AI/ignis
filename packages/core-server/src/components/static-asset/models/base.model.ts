import { model } from '#src/metadata/index';
import {
  BaseRelationalEntity,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TTableObject,
  type TTableSchemaWithId,
} from '@venizia/ignis-connectors/postgres';
import { boolean, index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';

/** One row per (object, owner) pairing, NOT per object: one product image attached to the product and to each variant is the common case, so `(bucketName, objectName)` is indexed and deliberately NOT unique. */
@model({ migration: { use: false } })
export class BaseMetaLinkModel extends BaseRelationalEntity<typeof BaseMetaLinkModel.schema> {
  static override schema = pgTable(
    'MetaLink',
    {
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

      /** An opaque label the caller chooses - a size, a role, a rendition name. The component stores and returns it and reads no meaning into it. */
      variant: text(),

      /** Display order within ONE principal. Defaults to 0 so legacy rows tie and `ORDER BY sequence, createdAt` reproduces the order they already had. */
      sequence: integer().notNull().default(0),

      /** A polymorphic owner: the type names the table, the id the row. Both nullable - an object may belong to nothing yet, which is how `recreate-metalink` writes one. */
      principalType: text('principal_type'),
      principalId: text('principal_id'),
    },
    (def) => {
      return [
        index(`IDX_MetaLink_bucketName`).on(def.bucketName),
        index(`IDX_MetaLink_objectName`).on(def.objectName),
        index(`IDX_MetaLink_storageType`).on(def.storageType),
        index(`IDX_MetaLink_isSynced`).on(def.isSynced),
        // Ordering runs inside a principal filter, so filter columns lead and the sort column trails.
        index(`IDX_MetaLink_principal_sequence`).on(
          def.principalType,
          def.principalId,
          def.sequence,
        ),
      ];
    },
  );

  static override relations = () => {
    return [];
  };
}

/** The table schema of `BaseMetaLinkModel`. */
export type TMetaLinkSchema = typeof BaseMetaLinkModel.schema;

/** A MetaLink row as selected from the table. */
export type TMetaLink = TTableObject<TMetaLinkSchema>;

/** Any table whose row carries the MetaLink fields. The component reads and writes the ROW, so the table is free to carry another name or to live in another Postgres schema. */
export type TMetaLinkCompatibleSchema = TTableSchemaWithId & { $inferSelect: TMetaLink };
