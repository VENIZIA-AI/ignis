import type { IModelTable, TIdSchemaType, TSchemaType } from '@venizia/ignis-kernel';
import { AbstractEntity, MetadataRegistry, SchemaTypes } from '@venizia/ignis-kernel';
import type {
  TRelationConfig,
  IEntity,
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from './common';
import type { TValueOrResolver } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { createSchemaFactory } from 'drizzle-zod';
import type { Table } from 'drizzle-orm';
import { RelationalEntityUtility } from './entity-utility';
import type { TPgTableConfig, TSqliteTableConfig, TTableConfigOf } from './table-config';
import { TableConfig } from './table-config';

/** Lazy singleton, shared by every entity. */
let schemaFactory: ReturnType<typeof createSchemaFactory> | undefined;

const getSchemaFactory = (): ReturnType<typeof createSchemaFactory> => {
  return (schemaFactory ??= createSchemaFactory());
};

/** Base entity with Drizzle ORM support. Supports static schema or constructor-based schema. */
export class BaseRelationalEntity<Schema extends TTableSchemaWithId = TTableSchemaWithId>
  extends AbstractEntity
  implements IEntity<Schema>
{
  schema: Schema;

  // Phantom type carriers (no runtime value; `declare` emits nothing).
  declare readonly $inferData?: TTableObject<Schema>;
  declare readonly $inferPersist?: TTableInsert<Schema>;

  /**
   * What an authorization rule names this model by: the `authorize.principal` of `@model`, else the model's name (the class
   * name, which a minified build changes: give the principal to any model a rule names). `@model` defines the principal on
   * the class; a class that is not decorated, or has no principal, answers its name, so the value is never `undefined` and
   * `Model.AUTHORIZATION_SUBJECT` needs no `!`.
   */
  static get AUTHORIZATION_SUBJECT(): string {
    return this.name;
  }

  /**
   * A subclass that declares `static readonly AUTHORIZATION_SUBJECT = '...'` is compiled by `tsc` (with
   * `useDefineForClassFields: false`, which IGNIS needs) to an assignment: this setter turns it into the class's own value,
   * as a field declaration would be under Bun.
   */
  static set AUTHORIZATION_SUBJECT(value: string) {
    Object.defineProperty(this, 'AUTHORIZATION_SUBJECT', {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  /** A carrier, deliberately widened to `Table`: a factory-built entity knows its table precisely, and a narrower static would reject that precise type. The CONTRACT stays on the instance, typed `Schema`. */
  static schema: Table;
  static relations?: TValueOrResolver<Array<TRelationConfig>>;

  /** Drizzle's own config of the entity's table (its name, schema, columns, indexes, policies), the one every other reading of the table comes from. */
  static getTableConfig<Entity extends { schema: Table }>(
    this: Entity,
  ): TTableConfigOf<Entity['schema']>;
  static getTableConfig(this: { schema: Table }): TPgTableConfig | TSqliteTableConfig | undefined {
    return TableConfig.of({ schema: this.schema });
  }

  /** The table the model registry holds for this entity, read from `getTableConfig`. */
  static get table(): IModelTable | undefined {
    return TableConfig.tableOf({ schema: this.schema });
  }

  /** A subclass that declares `static table = ...` is compiled to an assignment: this setter makes it the class's own value, as for `AUTHORIZATION_SUBJECT`. */
  static set table(value: IModelTable | undefined) {
    Object.defineProperty(this, 'table', {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }

  constructor(opts?: { name?: string; schema?: Schema }) {
    const ctor = new.target;
    const name = opts?.name ?? MetadataRegistry.getInstance().models.keyOf({ modelClass: ctor });

    super({ name });

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the static `schema` of the subclass is the schema its generic names; `new.target` does not carry that
    this.schema = opts?.schema ?? (ctor.schema as Schema);
  }

  /** Maps the schema's id column's Drizzle `dataType` to 'number' (serial/integer) or 'string' (everything else, including bigint/unknown). */
  override getIdType(): TIdSchemaType {
    return RelationalEntityUtility.getIdType({ entity: this.schema }) === 'number'
      ? 'number'
      : 'string';
  }

  getSchema<T = unknown>(opts: { type: TSchemaType }): T {
    const factory = getSchemaFactory();

    switch (opts.type) {
      case SchemaTypes.CREATE: {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the schema type; the factory's zod type depends on the table
        return factory.createInsertSchema(this.schema) as T;
      }
      case SchemaTypes.UPDATE: {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the schema type; the factory's zod type depends on the table
        return factory.createUpdateSchema(this.schema) as T;
      }
      case SchemaTypes.SELECT: {
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the schema type; the factory's zod type depends on the table
        return factory.createSelectSchema(this.schema) as T;
      }
      default: {
        throw getError({
          message: `[getSchema] Invalid schema type | type: ${opts.type} | valid: ${[SchemaTypes.SELECT, SchemaTypes.UPDATE, SchemaTypes.CREATE]}`,
        });
      }
    }
  }
}
