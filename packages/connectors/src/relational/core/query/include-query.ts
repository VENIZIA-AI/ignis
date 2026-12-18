import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { getTableColumns, getTableUniqueName } from 'drizzle-orm';
import type { IModelRegistryEntry, TDrizzleQueryOptions } from '@venizia/ignis-kernel';
import type { TTableSchemaWithId } from '#src/relational/core/models/common/index';
import { VirtualColumns } from './virtual-columns.ts';
import { ScopeThroughLink } from '../scope/through.ts';
import type { IRelationalQueryDialect } from './common/index.ts';
import type { IBuildIncludeOptions } from './include-statement.ts';

interface ILevel {
  query: TDrizzleQueryOptions;
  /** The table IGNIS knows this level by, and its hidden properties. */
  schema: TTableSchemaWithId;
  hidden: Set<string>;
  tableKey: string;
  /** The model of the root table, for a table that several models share; a related table is found by its schema. */
  modelEntry?: IModelRegistryEntry;
}

/** A built query with includes, checked against the datasource and with hidden columns left out at every level. */
export class IncludeQuery {
  static prepare(
    opts: ILevel & {
      scope: string;
      dialect: IRelationalQueryDialect;
      connector: unknown;
      /** Gets the authorization subject of every related model that declares one, at every level. */
      subjects?: Set<string>;
    },
  ): TDrizzleQueryOptions {
    const { query, schema, hidden, tableKey, scope, dialect, connector, modelEntry } = opts;

    if (!IncludeQuery.isRelational(connector)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${scope}][include] Connector query interface not available | Ensure datasource is properly configured with schema`,
      });
    }

    const relational = connector._;

    // The key this level is read by must be its own table: a name two models share would read the other model's table.
    if (relational.fullSchema[tableKey] !== schema) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${scope}][include] The datasource schema key '${tableKey}' is not the table of the model read | Two models may share one name, or the schema was keyed by another name`,
      });
    }

    const columns = IncludeQuery.columnsOf({ query, schema, hidden });
    const nested = Object.entries(query.with ?? {}).filter(([, value]) => {
      return value;
    });

    if (!relational.schema || nested.length === 0) {
      return { ...query, ...columns };
    }

    const declared = dialect.resolveRelations({ schema, modelEntry });
    const relations = relational.schema[tableKey]?.relations ?? {};
    const prepared = nested.map(([name, value]) => {
      const referenced = relations[name]?.referencedTable;

      // The builder refuses a name the datasource schema does not declare.
      if (!referenced) {
        return [name, value];
      }

      const known = Object.hasOwn(declared, name) ? declared[name].schema : undefined;

      // Its hidden columns are the model's to name, and the model does not declare this relation.
      if (!known) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          message: `[${scope}][include] Relation '${name}' is not declared by the model, so its hidden columns are unknown`,
        });
      }

      if (known !== referenced) {
        throw getError({
          statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
          message: `[${scope}][include] Relation '${name}' resolves to another table in the datasource schema than the model declares`,
        });
      }

      const childKey = relational.tableNamesMap[getTableUniqueName(referenced)];
      const principal = ScopeThroughLink.entryOf({ schema: known })?.metadata.settings?.authorize
        ?.principal;

      if (principal) {
        opts.subjects?.add(principal);
      }

      const childHidden = dialect.resolveHiddenProperties({ schema: known });
      const child = IncludeQuery.prepare({
        ...opts,
        query: VirtualColumns.split({
          query: value === true ? {} : value,
          virtual: dialect.resolveVirtual?.({ schema: known }),
          hidden: childHidden,
          table: known,
        }),
        schema: known,
        hidden: childHidden,
        tableKey: childKey,
        modelEntry: undefined,
      });

      return [name, child];
    });

    return { ...query, ...columns, with: Object.fromEntries(prepared) };
  }

  private static isRelational(value: unknown): value is IBuildIncludeOptions['connector'] {
    return typeof value === 'object' && value !== null && '_' in value;
  }

  /**
   * The columns of a level on a table with hidden properties: the `true` entries when there are any, as asked; otherwise
   * every visible column the selection does not name. A selection that names no column stays empty.
   */
  private static columnsOf(opts: Pick<ILevel, 'query' | 'schema' | 'hidden'>) {
    const { query, schema, hidden } = opts;
    const requested = query.columns;

    if (hidden.size === 0) {
      return {};
    }

    const all = Object.keys(getTableColumns(schema));
    const listed = Object.entries(requested ?? {}).filter(([key, value]) => {
      return value !== undefined && all.includes(key);
    });

    if (
      listed.some(([, value]) => {
        return value === true;
      }) ||
      (requested && listed.length === 0)
    ) {
      return {};
    }

    const named = new Set(
      listed.map(([key]) => {
        return key;
      }),
    );
    const visible = all.filter((key) => {
      return !hidden.has(key) && !named.has(key);
    });

    return {
      columns: Object.fromEntries(
        visible.map((key) => {
          return [key, true];
        }),
      ),
    };
  }
}
