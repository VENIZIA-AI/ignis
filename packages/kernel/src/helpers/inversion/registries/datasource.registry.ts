import 'reflect-metadata';

import { HTTP } from '@venizia/ignis-helpers/common';
import type { TClass } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { MetadataKeys } from '../common/keys.ts';
import type {
  IDataSourceMetadata,
  IEntityStatics,
  IModelRegistryEntry,
} from '../common/types/index.ts';
import type { ModelRegistry } from './model.registry.ts';

/** A datasource named by its class, or by the string a repository named it with. Only a map key and a name are read, so any class, `this.constructor` included, names it. */
export type TDataSourceRef = string | Function;

/** A model class read for the statics `@model` entities carry; each is optional, so any class fits. */
type TStaticReadableModelClass = TClass<unknown> & IEntityStatics;

/** The datasources: which models each owns, the schema they assemble and what `@datasource` declared. */
export class DatasourceRegistry {
  private readonly modelRegistry: ModelRegistry;

  /**
   * The model classes each datasource owns, keyed by the datasource class - or by the string a
   * repository named it with (`dataSource: 'PgDataSource'`), which only a class of that name
   * can match. Never by class name alone: a minified build gives two datasources one name.
   */
  private modelsByDataSource = new Map<string | Function, Set<TClass<unknown>>>();

  constructor(opts: { models: ModelRegistry }) {
    this.modelRegistry = opts.models;
  }

  /** Records that `modelClass` belongs to `dataSource`; the same model twice is one entry. */
  attach(opts: { dataSource: string | Function; modelClass: TClass<unknown> }): void {
    const { dataSource, modelClass } = opts;
    const owned = this.modelsByDataSource.get(dataSource) ?? new Set<TClass<unknown>>();

    owned.add(modelClass);
    this.modelsByDataSource.set(dataSource, owned);
  }

  /** A class finds what was attached under it, and under a string equal to its name. */
  modelClasses(opts: { dataSource: TDataSourceRef }): Array<TClass<unknown>> {
    const { dataSource } = opts;

    if (typeof dataSource === 'string') {
      return [...(this.modelsByDataSource.get(dataSource) ?? [])];
    }

    return [
      ...new Set([
        ...(this.modelsByDataSource.get(dataSource) ?? []),
        ...(this.modelsByDataSource.get(dataSource.name) ?? []),
      ]),
    ];
  }

  has(opts: { dataSource: TDataSourceRef }): boolean {
    return this.modelClasses(opts).length > 0;
  }

  /**
   * Models of a datasource, relations resolved lazily. `schema`/`relations` stay `unknown`: the registry is
   * shared across connectors, so each connector narrows at its call site. A model with no schema is left out.
   */
  models(opts: { dataSource: TDataSourceRef }): Array<{
    name: string;
    schema: unknown;
    relations?: unknown;
  }> {
    const rs: Array<{ name: string; schema: unknown; relations?: unknown }> = [];

    const modelClasses = this.modelClasses(opts);

    for (const modelClass of modelClasses) {
      // Read straight off the class: a class -> name -> registry round-trip collapses two
      // same-named models onto one entry, silently swapping schemas.
      const statics: TStaticReadableModelClass = modelClass;
      const entry: Pick<IModelRegistryEntry, 'schema' | 'relationsResolver'> = {
        schema: statics.schema,
        relationsResolver: statics.relations,
      };

      if (entry.schema === undefined) {
        continue;
      }

      rs.push({
        name: this.modelRegistry.keyOf({ modelClass }),
        schema: entry.schema,
        relations: this.modelRegistry.relations({ entry }),
      });
    }

    return rs;
  }

  /** Assembles table schemas and relations for the models of a datasource. */
  schema(opts: { dataSource: TDataSourceRef }): {
    schema: Record<string, unknown>;
    relations: Record<string, unknown>;
  } {
    const rs: { schema: Record<string, unknown>; relations: Record<string, unknown> } = {
      schema: {},
      relations: {},
    };

    const models = this.models(opts);

    for (const model of models) {
      if (model.schema) {
        // A key is one table: a second schema under it would replace the first, and a read would use the other model's table.
        if (Object.hasOwn(rs.schema, model.name) && rs.schema[model.name] !== model.schema) {
          throw getError({
            statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
            message: `[DatasourceRegistry][schema] The model name '${model.name}' is held by two different tables | Give one of the models @model({ name: '...' })`,
          });
        }

        rs.schema[model.name] = model.schema;
      }

      if (model.relations) {
        rs.relations[`${model.name}Relations`] = model.relations;
      }
    }

    return rs;
  }

  /** Stores what `@datasource` declared; `autoDiscovery` is on unless it says otherwise. */
  setMetadata(opts: { target: object; metadata?: IDataSourceMetadata }): void {
    const { target, metadata } = opts;

    Reflect.defineMetadata(
      MetadataKeys.DATASOURCE,
      Object.assign({}, { autoDiscovery: true }, metadata),
      target,
    );
  }

  /** Read along the prototype chain, so a subclass reads what its parent declared. */
  metadata(opts: { target: object }): IDataSourceMetadata | undefined {
    return Reflect.getMetadata(MetadataKeys.DATASOURCE, opts.target);
  }

  /** Drops every attachment. Tests only. */
  reset(): void {
    this.modelsByDataSource.clear();
  }
}
