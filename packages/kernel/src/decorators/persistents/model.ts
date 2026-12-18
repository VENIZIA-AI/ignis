import { ArtifactTypes, MetadataRegistry } from '#src/helpers/inversion/index';
import type { IModelMetadata, IModelMigrationSettings } from '#src/helpers/inversion/index';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError, Parser, Toggle } from '@venizia/ignis-helpers/core';
import { injectable, InjectableConfig } from '../injectable.ts';
import { ModelTypes } from '../../models/common/constants.ts';

/**
 * The one place the `@model` metadata outside `settings` is checked and normalised.
 *
 * - `type` is optional; a value must be one of {@link ModelTypes}.
 * - `migration` must be a plain object whose `use`, when set, is a boolean; anything else throws.
 * - The old keys (`skipMigrate`, and the flat `defaultFilter`, `defaultLimit`, `maxLimit`, `scopeFilter` of `settings`)
 *   are not read: the types refuse them as excess properties, and an untyped caller's key is ignored.
 * - When the model declares `migration`, the registry entry carries it with `use` filled in.
 */
const normalizeModelMetadata = (opts: {
  model: string;
  metadata: IModelMetadata;
}): IModelMetadata => {
  const { model, metadata } = opts;
  const { type, migration } = metadata;

  if (type !== undefined && !ModelTypes.isValid(type)) {
    throw getError({
      message: `[model][${model}] Invalid 'type' | Expected one of: ${ModelTypes.values().join(', ')} (or leave it out) | Got: ${String(type)}`,
    });
  }

  if (migration === undefined) {
    return metadata;
  }

  if (!Parser.isPlainObject(migration)) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: `[model][${model}] migration must be a plain object, such as { use: false }`,
    });
  }

  // The guard widens `use` to `unknown`; the declared type is what `isUsed` takes. Left out, `use` is on.
  const settings: IModelMigrationSettings = migration;
  const use =
    settings.use === undefined ||
    Toggle.isUsed({ use: settings.use }, { name: `[model][${model}] migration` });

  return { ...metadata, migration: { ...migration, use } };
};

/**
 * Registers a model class with its static schema and relations.
 *
 * @example
 * ```typescript
 * import { model } from '@venizia/ignis';
 * import { ModelFactory } from '@venizia/ignis-connectors/postgres';
 * import { pgTable, serial, text } from 'drizzle-orm/pg-core';
 *
 * const noteTable = pgTable('Note', { id: serial('id').primaryKey(), body: text('body') });
 *
 * export @model({ settings: { query: { limit: { default: 20 } } } })
 * class Note extends ModelFactory.defineEntity({ table: noteTable }) {}
 * ```
 */
export const model = (input: IModelMetadata = {}): ClassDecorator => {
  return (target) => {
    injectable({
      type: ArtifactTypes.MODEL,
      ...InjectableConfig.pickRegistrationOptions({ metadata: input }),
    })(target);

    const metadata = normalizeModelMetadata({
      model: target.name,
      metadata: input,
    });

    const { settings } = metadata;

    if (settings && Reflect.has(settings, 'hiddenProperties')) {
      throw getError({
        message: `[model][${target.name}] hiddenProperties was replaced by properties.hidden`,
      });
    }

    const defaultLimit = settings?.query?.limit?.default;

    if (defaultLimit !== undefined && (!Number.isInteger(defaultLimit) || defaultLimit <= 0)) {
      throw getError({
        message: `[model][${target.name}] Invalid 'query.limit.default' | Expected a positive integer | Got: ${defaultLimit}`,
      });
    }

    // Validated at DECORATION time, like the default limit: a bad ceiling is a wiring mistake, and
    // catching it at boot beats catching it on the one request that happens to reach the limit.
    const maxLimit = settings?.query?.limit?.max;

    if (maxLimit !== undefined && (!Number.isInteger(maxLimit) || maxLimit <= 0)) {
      throw getError({
        message: `[model][${target.name}] Invalid 'query.limit.max' | Expected a positive integer | Got: ${maxLimit}`,
      });
    }

    // The principal a model declares becomes its authorization subject; a subject the class declares itself is kept. A model
    // with no principal is left alone: it inherits its parent's subject, or the entity base answers the class name. The value
    // is DEFINED, not assigned, so it goes over the getter the base answers (an assignment is the base setter's business).
    const principal = settings?.authorize?.principal;

    if (principal && !Object.hasOwn(target, 'AUTHORIZATION_SUBJECT')) {
      const isDefined = Reflect.defineProperty(target, 'AUTHORIZATION_SUBJECT', {
        value: principal,
        writable: true,
        enumerable: true,
        configurable: true,
      });

      if (!isDefined) {
        throw getError({
          message: `[model][${target.name}] Cannot set 'AUTHORIZATION_SUBJECT' | The class is not extensible`,
        });
      }
    }

    MetadataRegistry.getInstance().models.register({ target, metadata });
  };
};
