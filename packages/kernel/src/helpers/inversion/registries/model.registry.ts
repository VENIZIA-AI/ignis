import 'reflect-metadata';

import type { AbstractEntity } from '#src/models/index';
import { HTTP, Resolver } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { AuthorizeModelFormats, type TAuthorizeModelFormat } from '../common/constants.ts';
import { MetadataKeys } from '../common/keys.ts';
import { RelationBuilderRegistry } from '../common/relation-builder.registry.ts';
import type {
  IModelAuthorizeSettings,
  IModelMetadata,
  IModelRegistryEntry,
  TDecoratorModelTarget,
  TModelClass,
} from '../common/types/index.ts';
import { ModelName } from './model-name.ts';

/** A decorator types its target as any function; a model is a class, which every function but an arrow function is. */
const isModelClass = <Model extends AbstractEntity>(
  target: TDecoratorModelTarget<Model>,
): target is TModelClass<Model> => {
  return typeof target === 'function' && target.prototype !== undefined;
};

/** The authorize settings of the registered models: which model declares which principal. */
export class ModelAuthorization {
  private readonly models: { list(): ReadonlyMap<string, IModelRegistryEntry> };

  constructor(opts: { models: { list(): ReadonlyMap<string, IModelRegistryEntry> } }) {
    this.models = opts.models;
  }

  /** Principals across all models that declare an authorize setting, in registry order. */
  principals(opts: { format: typeof AuthorizeModelFormats.ARRAY }): string[];
  principals(opts: { format: typeof AuthorizeModelFormats.RECORD }): Record<string, string>;
  /** A format read from config: refused with an error when it is neither `array` nor `record`. */
  principals(opts: { format: TAuthorizeModelFormat }): string[] | Record<string, string>;
  principals(opts: { format: TAuthorizeModelFormat }) {
    const principals: Array<{ name: string; principal: string }> = [];

    const registeredModels = this.models.list();

    for (const [name, entry] of registeredModels) {
      const principal = entry.metadata.settings?.authorize?.principal;

      if (principal) {
        principals.push({ name, principal });
      }
    }

    switch (opts.format) {
      case AuthorizeModelFormats.ARRAY: {
        return principals.map((item) => {
          return item.principal;
        });
      }
      case AuthorizeModelFormats.RECORD: {
        const record: Record<string, string> = {};

        for (const item of principals) {
          record[item.name] = item.principal;
        }

        return record;
      }
      default: {
        throw getError({
          message: `[ModelAuthorization][principals] Invalid format | format: ${opts.format} | valid: array, record`,
        });
      }
    }
  }

  /** The authorize setting of every model that declares one, with its registry entry, in registry order. */
  settings(opts: { format: typeof AuthorizeModelFormats.ARRAY }): Array<{
    name: string;
    authorize: IModelAuthorizeSettings;
    entry: IModelRegistryEntry;
  }>;
  settings(opts: {
    format: typeof AuthorizeModelFormats.RECORD;
  }): Record<string, { authorize: IModelAuthorizeSettings; entry: IModelRegistryEntry }>;
  settings(opts: {
    format: TAuthorizeModelFormat;
  }):
    | Array<{ name: string; authorize: IModelAuthorizeSettings; entry: IModelRegistryEntry }>
    | Record<string, { authorize: IModelAuthorizeSettings; entry: IModelRegistryEntry }>;
  settings(opts: { format: TAuthorizeModelFormat }) {
    const items: Array<{
      name: string;
      authorize: IModelAuthorizeSettings;
      entry: IModelRegistryEntry;
    }> = [];

    const registeredModels = this.models.list();

    for (const [name, entry] of registeredModels) {
      const authorize = entry.metadata.settings?.authorize;

      if (authorize) {
        items.push({ name, authorize, entry });
      }
    }

    switch (opts.format) {
      case AuthorizeModelFormats.ARRAY: {
        return items;
      }
      case AuthorizeModelFormats.RECORD: {
        const record: Record<
          string,
          { authorize: IModelAuthorizeSettings; entry: IModelRegistryEntry }
        > = {};

        for (const item of items) {
          record[item.name] = { authorize: item.authorize, entry: item.entry };
        }

        return record;
      }
      default: {
        throw getError({
          message: `[ModelAuthorization][settings] Invalid format | format: ${opts.format} | valid: array, record`,
        });
      }
    }
  }
}

/**
 * The one place that knows the registered models: the entry of each name, the entry of each table schema, the
 * schemas two classes share, the `@model` metadata of a class and the relations of an entry.
 */
export class ModelRegistry {
  private entries = new Map<string, IModelRegistryEntry>();
  private bySchema = new WeakMap<object, IModelRegistryEntry>();

  /** Schemas two model classes have claimed: no model answers for them, and a later class cannot take the claim back. */
  private shared = new WeakSet<object>();

  readonly authorize = new ModelAuthorization({ models: this });

  /** Registers a model (called by @model) - relations are stored as a resolver, not resolved immediately, so circular references between models resolve lazily in `datasources.schema`. */
  register<Model extends AbstractEntity = AbstractEntity>(opts: {
    target: TDecoratorModelTarget<Model>;
    metadata: IModelMetadata;
  }): void {
    const { target, metadata } = opts;

    if (!isModelClass(target)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[@model] The target is not a class | Got: ${typeof target === 'function' ? target.name : typeof target}`,
      });
    }

    const modelClass = target;

    ModelName.assertCurrent({ modelClass, metadata });

    const name = ModelName.of({ modelClass, metadata });

    // Resolver, not resolved value - executed lazily once all models are loaded
    const relationsResolver = modelClass.relations;

    const previous = this.entries.get(name);

    // A name is one model. A class that extends the one holding it, on the same schema, takes its place (the override pattern): its entry is then
    // the only one, so the settings of the parent and the child cannot split between a root read and an include. Any other class is refused.
    if (
      previous !== undefined &&
      previous.target !== modelClass &&
      !(
        ModelName.extendsHolder({ modelClass, holder: previous.target }) &&
        previous.schema === modelClass.schema
      )
    ) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[@model] The name '${name}' is held by ${ModelName.describe({ holder: previous.target })} and cannot also be given to ${modelClass.name} | Give one of them @model({ name: '...' }); a subclass takes the name over only on the same schema`,
      });
    }

    const entry: IModelRegistryEntry = {
      target: modelClass,
      metadata,
      schema: modelClass.schema,
      ...(modelClass.table ? { table: modelClass.table } : {}),
      relationsResolver,
    };
    this.entries.set(name, entry);

    const { schema } = modelClass;

    if (schema && typeof schema === 'object') {
      const claimed = this.bySchema.get(schema);
      // The class this one replaces held the schema alone: the override takes it over, it is not a second claim.
      const isReplaced = claimed !== undefined && claimed.target === previous?.target;

      if ((claimed && claimed.target !== modelClass && !isReplaced) || this.shared.has(schema)) {
        // Two classes on one schema: neither is the model of it, and a third must not become it.
        this.bySchema.delete(schema);
        this.shared.add(schema);
      } else {
        this.bySchema.set(schema, entry);
      }
    }

    // Mirrored on the class, so `metadata({ target })` sees it too
    this.setMetadata({ target, metadata });
  }

  /** The entry registered under a model name. */
  get(opts: { name: string }): IModelRegistryEntry | undefined {
    return this.entries.get(opts.name);
  }

  /** The model of a table schema; none when two classes share the table. */
  getBySchema(opts: { schema: object }): IModelRegistryEntry | undefined {
    return this.bySchema.get(opts.schema);
  }

  /** Whether two model classes claimed this table schema, so no model answers for it. */
  isShared(opts: { schema: object }): boolean {
    return this.shared.has(opts.schema);
  }

  /** Every registered model by name, in registration order. */
  list(): ReadonlyMap<string, IModelRegistryEntry> {
    return this.entries;
  }

  /** The `@model` metadata of a class (inherited along the prototype chain, as the decorator metadata is). */
  metadata<Target extends object = object>(opts: { target: Target }): IModelMetadata | undefined {
    return Reflect.getMetadata(MetadataKeys.MODEL, opts.target);
  }

  setMetadata<Target extends object = object>(opts: {
    target: Target;
    metadata: IModelMetadata;
  }): void {
    Reflect.defineMetadata(MetadataKeys.MODEL, opts.metadata, opts.target);
  }

  /** The name a model class is registered under: its `@model({ name })`, or its class name when it has none. */
  keyOf(opts: { modelClass: { name: string } }): string {
    const { modelClass } = opts;

    return ModelName.of({ modelClass, metadata: this.metadata({ target: modelClass }) });
  }

  /**
   * Resolves and caches the relations of an entry - called lazily when a datasource assembles its schema, so that
   * every `@model` class is registered first, which avoids circular-dependency ordering issues.
   */
  relations(opts: {
    entry: Pick<IModelRegistryEntry, 'schema' | 'relationsResolver' | '_builtRelations'>;
  }): unknown {
    const { entry } = opts;

    if (entry._builtRelations !== undefined) {
      return entry._builtRelations;
    }

    if (!entry.relationsResolver) {
      return undefined;
    }

    const relations = Resolver.resolveValue({ value: entry.relationsResolver });

    if (!relations || !entry.schema) {
      return undefined;
    }

    const builder = RelationBuilderRegistry.resolve();

    // Relations were declared but no connector installed a builder - silently dropping them
    // would surface much later as an empty `with` clause.
    if (!builder) {
      throw getError({
        message: `[ModelRegistry][relations] Model declares relations but no relation builder is registered | Import the relational connector so it installs one`,
      });
    }

    const builtRelations = builder({ source: entry.schema, relations });

    entry._builtRelations = builtRelations?.relations;

    return entry._builtRelations;
  }

  /** Drops one model by name; its table claim stays, as a claim of a class that was loaded. Tests only. */
  remove(opts: { name: string }): void {
    this.entries.delete(opts.name);
  }

  /** Tests only: the registry is process-wide and a suite that registers models would leak into the next one. */
  reset(): void {
    this.entries.clear();
    this.bySchema = new WeakMap<object, IModelRegistryEntry>();
    this.shared = new WeakSet<object>();
  }
}
