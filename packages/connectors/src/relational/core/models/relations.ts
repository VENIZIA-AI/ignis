import { RelationTypes } from '@venizia/ignis-kernel';
import type {
  TRelationConfig,
  TTableSchemaWithId,
  IManyRelation,
  IOneRelation,
  TRelationDefinitions,
  TRelationMetadata,
} from './common/index.ts';

/** Declares a to-many relation to `schema`. */
export const many = <Schema extends TTableSchemaWithId>(
  schema: Schema,
  metadata?: TRelationMetadata<typeof RelationTypes.MANY>,
): IManyRelation<Schema> => {
  return { type: RelationTypes.MANY, schema, metadata };
};

/** Declares a to-one relation to `schema`. */
export const one = <Schema extends TTableSchemaWithId>(
  schema: Schema,
  metadata?: TRelationMetadata<typeof RelationTypes.ONE>,
): IOneRelation<Schema> => {
  return { type: RelationTypes.ONE, schema, metadata };
};

/** Converts relations declared with `many()` and `one()` into the config array the query dialect reads. */
export class RelationDeclaration {
  /** Flattens the keyed form into the array shape the query dialect reads, taking each relation's name from its key. */
  static toConfigs(opts: { relations: TRelationDefinitions }): Array<TRelationConfig> {
    const { relations } = opts;
    const configs: Array<TRelationConfig> = [];

    const entries = Object.entries(relations);

    for (const [name, relation] of entries) {
      configs.push(
        relation.type === RelationTypes.MANY
          ? { name, type: RelationTypes.MANY, schema: relation.schema, metadata: relation.metadata }
          : { name, type: RelationTypes.ONE, schema: relation.schema, metadata: relation.metadata },
      );
    }

    return configs;
  }
}
