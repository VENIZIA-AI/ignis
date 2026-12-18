export * from './columns.ts';
export * from './common/index.ts';
export * from './enrichers/index.ts';

// Compatibility aliases - same class, historical public names kept for existing apps.
export {
  BaseRelationalEntity as BaseEntity,
  BaseRelationalEntity as BasePostgresEntity,
} from '#src/relational/core/models/base';

export { BaseRelationalEntity } from '#src/relational/core/models/base';
/** The column cache is engine-neutral; re-exported so the postgres import path keeps resolving. */
export { TableColumnCache } from '#src/relational/core/models/column-cache';
// Deep re-export, never the neutral `core/models` barrel: `RelationsFactory` is reached from the
// inversion mixins, and pulling the barrel in reintroduces the init cycle documented at the source.
export { RelationsFactory } from '#src/relational/core/models/relation-factory';

// The neutral constraint is `Table`-branded, so it is wider than the `PgTable`-branded one here
// and every postgres caller still satisfies it.
export { RelationalEntity } from '#src/relational/core/models/relational-entity';
export { ModelFactory } from '#src/relational/core/models/factory';
export type { TDefinedEntityClass } from '#src/relational/core/models/factory';
export { many, one, RelationDeclaration } from '#src/relational/core/models/relations';
export type {
  IDefinedEntity,
  IManyRelation,
  TEntityObject,
  IOneRelation,
  TRelationConfig,
  TRelationDefinition,
  TRelationDefinitions,
  TRelationMetadata,
  TTableColumns,
} from '#src/relational/core/models/common/index';
