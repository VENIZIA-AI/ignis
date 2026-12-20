import type { TTableSchemaWithId } from './common/index.ts';

/** Helpers for reading facts off an entity table schema. */
export class RelationalEntity {
  static getIdType<T extends TTableSchemaWithId>(opts: { entity: T }) {
    return opts.entity?.id?.dataType ?? 'unknown';
  }
}
