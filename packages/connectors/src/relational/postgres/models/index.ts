export * from './columns';
export * from './common';
export * from './enrichers';

// Compatibility aliases - same class, historical public names kept for existing apps.
export {
  BaseRelationalEntity as BaseEntity,
  BaseRelationalEntity as BasePostgresEntity,
} from '@/relational/core/models/base';

export { BaseRelationalEntity } from '@/relational/core/models/base';
/** The column cache is engine-neutral; re-exported so the postgres import path keeps resolving. */
export { TableColumnCache } from '@/relational/core/models/column-cache';
// Deep re-export, never the neutral `core/models` barrel: `RelationsFactory` is reached from the
// inversion mixins, and pulling the barrel in reintroduces the init cycle documented at the source.
export { RelationsFactory } from '@/relational/core/models/relation-factory';

// The neutral constraint is `Table`-branded, so it is wider than the `PgTable`-branded one here
// and every postgres caller still satisfies it.
export { RelationalEntityUtility } from '@/relational/core/models/entity-utility';
export type { TIsEnabled } from '@/relational/core/models/common/is-enabled';
export { ModelFactory } from '@/relational/core/models/factory';
export type { TDefinedEntityClass } from '@/relational/core/models/factory';
export { many, one, RelationDeclarations } from '@/relational/core/models/relations';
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
} from '@/relational/core/models/common';
