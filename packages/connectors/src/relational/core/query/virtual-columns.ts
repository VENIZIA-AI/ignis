import { HTTP } from '@venizia/ignis-helpers/common';
import { VirtualColumnTypes } from '@venizia/ignis-kernel';
import type {
  IVirtualColumn,
  TDrizzleQueryOptions,
  TVirtualColumnType,
} from '@venizia/ignis-kernel';
import { getTableColumns, is, SQL, sql } from 'drizzle-orm';
import type { DriverValueDecoder, Table } from 'drizzle-orm';
import { refuse, RESERVED_PREFIX } from './refusal.ts';
import type { TRelationalDialect } from '../drivers/index.ts';

/** A whole number as PostgreSQL writes it: no sign but a minus, no leading zero, no space. */
const INTEGER_TEXT = /^-?(0|[1-9]\d*)$/;

/** A decimal as PostgreSQL writes it, with an exponent only in its signed form (e+20); never NaN, Infinity, hex or a padded string. */
const DECIMAL_TEXT = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]\d+)?$/;

/** What an expression IGNIS built for a virtual column is called and how its value is read back. */
export interface IVirtualMark {
  name: string;
  type: TVirtualColumnType;
}

/**
 * Virtual columns: computed on the server (`@model` `settings.properties.virtual`), named by a client in `fields`, read
 * only. An expression is built here, marked by object identity, and carried as an `extras` entry; an `extras` entry that
 * is not marked is the app's own SQL and stays refused.
 */
export class VirtualColumns {
  private static readonly marks = new WeakMap<object, IVirtualMark>();
  /** Declarations that passed `assertEntry`, so a level of an include is checked once, not per read. */
  private static readonly checked = new WeakSet<object>();

  /** The mark of an expression this class built, or `undefined`. */
  static find(opts: { node: unknown }): IVirtualMark | undefined {
    const { node } = opts;

    return typeof node === 'object' && node !== null ? VirtualColumns.marks.get(node) : undefined;
  }

  /**
   * Refuses the declaration of a registered model: its relations are read from the model's own resolver. Called when a
   * repository is made and when a datasource builds its schema, so a model reached only through an include is checked too.
   */
  static assertEntry(opts: {
    model: string;
    virtual: Record<string, IVirtualColumn> | undefined;
    table: Table;
    relationsResolver: unknown;
  }): void {
    if (!opts.virtual || VirtualColumns.checked.has(opts.virtual)) {
      return;
    }

    const declared: unknown =
      typeof opts.relationsResolver === 'function'
        ? opts.relationsResolver()
        : opts.relationsResolver;

    VirtualColumns.assertDeclared({
      model: opts.model,
      virtual: opts.virtual,
      table: opts.table,
      relations: Array.isArray(declared)
        ? declared.map((relation) => {
            return String(Reflect.get(Object(relation), 'name'));
          })
        : [],
    });
    VirtualColumns.checked.add(opts.virtual);
  }

  /** Refuses a declaration that cannot be read; called when a repository is made, before any query. */
  static assertDeclared(opts: {
    model: string;
    virtual: Record<string, IVirtualColumn> | undefined;
    table: Table;
    relations: string[];
  }): void {
    const { model, virtual, table, relations } = opts;

    if (!virtual) {
      return;
    }

    const columns = getTableColumns(table);

    const declarations = Object.entries(virtual);

    for (const [name, declared] of declarations) {
      const at = `[${model}] Virtual column '${name}'`;
      const clash = [
        Object.hasOwn(columns, name) && 'a column of the table',
        relations.includes(name) && 'a relation of the model',
        name.toLowerCase().startsWith(RESERVED_PREFIX) &&
          `a name that starts with the reserved prefix '${RESERVED_PREFIX}'`,
      ].find(Boolean);

      if (clash) {
        throw refuse({ reason: `${at} cannot be declared: its name is ${clash}` });
      }

      if (!VirtualColumnTypes.isValid(declared.type)) {
        throw refuse({
          reason: `${at} has a type that is not supported: '${String(declared.type)}' | Supported: ${VirtualColumnTypes.values().join(', ')}`,
        });
      }

      if (typeof declared.sql !== 'function') {
        throw refuse({
          reason: `${at} needs \`sql\`, a function that takes { table } and returns SQL`,
        });
      }

      // Only the call is made, with the table's columns: nothing is sent to a database.
      if (!is(declared.sql({ table: columns }), SQL)) {
        throw refuse({
          reason: `${at} has an \`sql\` that does not return SQL built with Drizzle's \`sql\` tag`,
        });
      }
    }
  }

  /** The 400 for a filter or an order on a virtual column, or `undefined` when `key` is not one. */
  static readOnlyError(opts: {
    virtual: Record<string, IVirtualColumn> | undefined;
    key: string;
    clause: string;
  }): Error | undefined {
    const { virtual, key, clause } = opts;

    if (!virtual || !Object.hasOwn(virtual, key)) {
      return undefined;
    }

    return refuse({
      statusCode: HTTP.ResultCodes.RS_4.BadRequest,
      reason: `Virtual column '${key}' is read-only: it cannot be used in '${clause}'`,
    });
  }

  /**
   * The query with the virtual columns it names moved from `columns` to `extras`, each as a marked expression built on
   * `table`. A hidden one is dropped. The same query is answered when it names none.
   */
  static split(opts: {
    query: TDrizzleQueryOptions;
    virtual: Record<string, IVirtualColumn> | undefined;
    hidden: ReadonlySet<string>;
    table: Table;
  }): TDrizzleQueryOptions {
    const { query, virtual, hidden, table } = opts;
    const named = Object.keys(query.columns ?? {}).filter((key) => {
      return virtual && Object.hasOwn(virtual, key);
    });

    if (!virtual || named.length === 0) {
      return query;
    }

    const columns = Object.fromEntries(
      Object.entries(query.columns ?? {}).filter(([key]) => {
        return !named.includes(key);
      }),
    );
    const { extras } = query;
    const kept = extras ?? {};
    const own = getTableColumns(table);
    const built = named
      .filter((name) => {
        return query.columns?.[name] === true && !hidden.has(name);
      })
      .map((name) => {
        const { type } = virtual[name];
        const expression = virtual[name].sql({ table: own });

        if (!is(expression, SQL)) {
          throw refuse({ reason: `Virtual column '${name}' did not build SQL` });
        }

        // A newline ends a trailing line comment, so the bracket the expression stands in is never swallowed.
        const aliased = sql`(\n${expression}\n)`.as(name);
        VirtualColumns.marks.set(aliased, { name, type });

        return [name, aliased] as const;
      });

    return { ...query, columns, extras: { ...kept, ...Object.fromEntries(built) } };
  }

  /** Reads a value as the driver returned it (a level of an include: as its codec returned it). */
  static decoderOf(opts: {
    engine: TRelationalDialect;
    mark: IVirtualMark;
  }): DriverValueDecoder<unknown, unknown> {
    const { engine, mark } = opts;

    const unfit = () => {
      return refuse({
        reason: `Virtual column '${mark.name}' of type '${mark.type}' came back as a value that does not fit it`,
      });
    };

    return {
      mapFromDriverValue: (value: unknown) => {
        if (value === null || value === undefined) {
          return null;
        }

        switch (mark.type) {
          case VirtualColumnTypes.TEXT: {
            if (typeof value !== 'string') {
              throw unfit();
            }

            return value;
          }
          case VirtualColumnTypes.INTEGER: {
            const whole = VirtualColumns.numberOf({ engine, value, pattern: INTEGER_TEXT });

            if (whole === undefined || !Number.isSafeInteger(whole)) {
              throw unfit();
            }

            return whole;
          }
          case VirtualColumnTypes.REAL: {
            const real = VirtualColumns.numberOf({ engine, value, pattern: DECIMAL_TEXT });

            if (real === undefined || !Number.isFinite(real)) {
              throw unfit();
            }

            return real;
          }
          case VirtualColumnTypes.BOOLEAN: {
            if (typeof value === 'boolean') {
              return value;
            }

            if (engine === 'sqlite' && (value === 0 || value === 1)) {
              return value === 1;
            }

            throw unfit();
          }
          case VirtualColumnTypes.JSON: {
            // PostgreSQL sends json as text too (see `selectionOf`): the driver would otherwise parse text it cannot tell from json.
            if (typeof value !== 'string') {
              throw unfit();
            }

            try {
              return JSON.parse(value);
            } catch {
              throw unfit();
            }
          }
          default: {
            throw unfit();
          }
        }
      },
    };
  }

  /**
   * A number as a column type allows it: a number. PostgreSQL also gives a string for a type wider than a JavaScript
   * number (`bigint` as in `count(*)`, `numeric`), and that string is taken only in the canonical form the driver writes it.
   * SQLite never gives a string for a number, so a string there is not one.
   */
  private static numberOf(opts: {
    engine: TRelationalDialect;
    value: unknown;
    pattern: RegExp;
  }): number | undefined {
    const { engine, value, pattern } = opts;

    if (typeof value === 'number') {
      return value;
    }

    if (engine === 'postgres' && typeof value === 'string' && pattern.test(value)) {
      return Number(value);
    }

    return undefined;
  }

  /**
   * The select field of a marked expression: its SQL, read by the type's decoder. On PostgreSQL a number or json goes as
   * text, so the root reads exactly what an include level reads, and the driver parses nothing the decoder then checks.
   */
  static selectionOf(opts: { engine: TRelationalDialect; node: SQL.Aliased; mark: IVirtualMark }) {
    const { engine, node, mark } = opts;
    const decoder = VirtualColumns.decoderOf({ engine, mark });

    return VirtualColumns.sendsAsText({ engine, mark })
      ? sql`(${node.sql})::text`.mapWith(decoder)
      : node.sql.mapWith(decoder);
  }

  /** Whether PostgreSQL sends a value of this type as text: a number or json, whose own form the driver would change. */
  static sendsAsText(opts: { engine: TRelationalDialect; mark: IVirtualMark }): boolean {
    return (
      opts.engine === 'postgres' &&
      [VirtualColumnTypes.INTEGER, VirtualColumnTypes.REAL, VirtualColumnTypes.JSON].includes(
        opts.mark.type,
      )
    );
  }
}
