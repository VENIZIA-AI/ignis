export * from './base.ts';
export * from './columns.ts';
export * from './common/index.ts';
export * from './enrichers/index.ts';

// The neutral constraint is `Table`-branded, so it is wider than the `SQLiteTable`-branded one here
// and every sqlite caller still satisfies it.
export { RelationalEntity } from '#src/relational/core/models/relational-entity';
export { ModelFactory } from '#src/relational/core/models/factory';
export type { TDefinedEntityClass } from '#src/relational/core/models/factory';
export { many, one, RelationDeclaration } from '#src/relational/core/models/relations';
export type {
  IDefinedEntity,
  IManyRelation,
  TEntityObject,
  IOneRelation,
  TRelationDefinition,
  TRelationDefinitions,
  TRelationMetadata,
  TTableColumns,
} from '#src/relational/core/models/common/index';
