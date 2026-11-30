import type { TTableSchemaWithId } from './common';

/** Helpers for reading facts off an entity table schema. */
export class RelationalEntityUtility {
  static getIdType<T extends TTableSchemaWithId>(opts: { entity: T }) {
    return opts.entity?.id?.dataType ?? 'unknown';
  }
}
