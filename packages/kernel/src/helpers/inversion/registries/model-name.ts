import { HTTP, ResolverUtility } from '@venizia/ignis-helpers/common';
import type { TClass, TValueOrResolver } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { IModelMetadata } from '../common/types/model';

/** The name a model is registered under, and the refusal of the two ways older code gave it. */
export class ModelName {
  /** The name the decorator was given, else the class name. */
  static of(opts: { modelClass: { name: string }; metadata?: IModelMetadata }): string {
    return opts.metadata?.name ?? opts.modelClass.name;
  }

  /** Refuses `@model({ tableName })`, a static `TABLE_NAME` and an empty `name`: the name is `@model({ name })`, and the table is read from the entity's Drizzle table. */
  static assertCurrent(opts: { modelClass: { name: string }; metadata: IModelMetadata }): void {
    const { modelClass, metadata } = opts;
    const used = [
      'tableName' in metadata && '@model({ tableName })',
      'TABLE_NAME' in modelClass && 'a static TABLE_NAME',
    ].filter(Boolean);

    if (used.length > 0) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[@model] ${modelClass.name} uses ${used.join(' and ')}, which is removed | The name is @model({ name: '...' }) and defaults to the class name; the SQL table name and schema are read from the entity's Drizzle table, so state them once, there`,
      });
    }

    if (
      metadata.name !== undefined &&
      (typeof metadata.name !== 'string' || metadata.name === '')
    ) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[@model] ${modelClass.name} has a name that is not a non-empty string | Leave @model({ name }) out to use the class name`,
      });
    }
  }

  /** Whether `modelClass` extends the class that holds a name: the override pattern, which may take the name over. */
  static extendsHolder(opts: {
    modelClass: { prototype: object };
    holder: TValueOrResolver<TClass<unknown>>;
  }): boolean {
    const holder = ResolverUtility.resolveValue({ value: opts.holder });

    return opts.modelClass.prototype instanceof holder;
  }

  /** The holder of a name, as a refusal names it. */
  static describe(opts: { holder: TValueOrResolver<{ name: string }> }): string {
    return ResolverUtility.resolveValue({ value: opts.holder }).name;
  }
}
