import { IncludeStatement } from '#src/relational/core/query/include-statement';
import { expect, spyOn } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import * as pgCore from 'drizzle-orm/pg-core';
import * as sqliteCore from 'drizzle-orm/sqlite-core';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';

/** The database a run of the include statement cases brings: the repository tests and any other server use the same cases. */
export interface IIncludeContext {
  target: 'pglite' | 'libsql' | 'pg' | 'postgres-js';
  /** SQLite: the statement keeps each level's order inside `json_group_array` (the server reads it) instead of numbering the rows. */
  isOrderInAggregate?: boolean;
  /** A new database with `setup` run in it. `parseJSON` is installed as the driver's own JSON parser (PostgreSQL only). `casing` goes to Drizzle. */
  open(opts: {
    schema: Record<string, unknown>;
    setup: string;
    parseJSON?: (text: string) => unknown;
    casing?: 'snake_case';
  }): Promise<{ db: any; close(): Promise<void> }>;
}

export type TConfig = Record<string, any>;

export const toolsOf = ({ context }: { context: IIncludeContext }) => {
  const engine = context.target === 'libsql' ? ('sqlite' as const) : ('postgres' as const);
  const isPg = engine === 'postgres';
  const core: any = isPg ? pgCore : sqliteCore;

  return { engine, isPg, core, tableOf: isPg ? core.pgTable : core.sqliteTable };
};

/** The include read as an executor will run it: the builder's parts through the real `connector.select`. */
export const selectOf = (opts: {
  context: IIncludeContext;
  db: any;
  tableKey: string;
  config: TConfig;
}) => {
  const { engine } = toolsOf({ context: opts.context });
  const built = IncludeStatement.build({
    engine,
    connector: opts.db,
    tableKey: opts.tableKey,
    config: opts.config,
    isOrderInAggregate: opts.context.isOrderInAggregate,
  });
  const fields = Object.fromEntries(
    built.fields.map(({ property, value, decoder }) => {
      return [property, value.mapWith(decoder)];
    }),
  );

  return opts.db
    .select(fields)
    .from(built.from)
    .orderBy(...built.orderBy);
};

/** The read is refused with `message`, and Drizzle prepares no statement. */
export const expectRefusedUnsent = (opts: {
  context: IIncludeContext;
  db: any;
  tableKey: string;
  config: TConfig;
  message: string;
}) => {
  const prepared = spyOn(opts.db.session, 'prepareQuery');
  expect(() => {
    return selectOf(opts);
  }).toThrow(opts.message);
  expect(prepared).toHaveBeenCalledTimes(0);
  prepared.mockRestore();
};

const { sql } = drizzle;

export const plainOf = ({ context }: { context: IIncludeContext }) => {
  const { core } = toolsOf({ context });

  /** The columns of a level: listed ones in the listed order, or all but the ones left out. */
  const pickColumns = ({
    all,
    wanted,
  }: {
    all: Record<string, unknown>;
    wanted?: Record<string, boolean>;
  }) => {
    const named = Object.keys(wanted ?? all).filter((key) => {
      return key in all;
    });
    const listed = named.filter((key) => {
      return !wanted || wanted[key];
    });
    const keys =
      listed.length > 0 || named.length === 0
        ? listed
        : Object.keys(all).filter((key) => {
            return !named.includes(key);
          });

    return Object.fromEntries(
      keys.map((key) => {
        return [key, all[key]];
      }),
    );
  };

  /**
   * The expected tree: for each parent row at every level, one plain Core select of the level's real table.
   * The key condition reads the parent's row from its own table by `id`, so keys are compared column to column (as types,
   * affinity and collation need), never as bound values. Every test table has a unique `id`.
   */
  const plainTree = async ({
    db,
    tableKey,
    config = {},
    level,
    lineBreak,
  }: {
    db: any;
    tableKey: string;
    config?: TConfig;
    level?: { key: unknown; isOne: boolean };
    lineBreak?: boolean;
  }): Promise<any[]> => {
    const { schema, fullSchema, tableNamesMap } = db._;
    const { columns: all, relations } = schema[tableKey];
    const table = fullSchema[tableKey];
    const where =
      typeof config.where === 'function' ? config.where(all, drizzle.getOperators()) : config.where;
    const orderBy = [
      typeof config.orderBy === 'function'
        ? config.orderBy(all, drizzle.getOrderByOperators())
        : (config.orderBy ?? []),
    ].flat();
    const own = where && (lineBreak ? sql`(${where}\n)` : sql`(${where})`);
    const condition = level && own ? sql`(${level.key}) and ${own}` : (level?.key ?? own);
    const limit = level?.isOne ? 1 : config.limit;

    const read = ({ fields }: { fields: object }) => {
      const query = db
        .select(fields)
        .from(table)
        .where(condition)
        .orderBy(...orderBy)
        .$dynamic();

      if (limit !== undefined) {
        query.limit(limit);
      }

      if (config.offset !== undefined) {
        query.offset(config.offset);
      }

      return query;
    };

    // The exact select runs alone first. The second one adds the row id at the end, so positions in an order keep their meaning.
    const fields = pickColumns({ all, wanted: config.columns });
    let shown: any;

    if (Object.keys(fields).length > 0) {
      const result2 = await read({ fields });
      shown = result2;
    }

    const ids: Array<{ rowId: unknown }> = await read({ fields: { ...fields, rowId: table.id } });
    const result = [];

    const indexedIds = ids.entries();

    for (const [index, { rowId }] of indexedIds) {
      const row = { ...shown?.[index] };

      const nestedConfigs = Object.entries(config.with ?? {});

      for (const [name, nested] of nestedConfigs) {
        if (!nested) {
          continue;
        }

        const relation = relations[name];
        const pair = drizzle.normalizeRelation(schema, tableNamesMap, relation);
        const parent = core.alias(table, 'plain_parent');
        const same = pair.references.map((reference: unknown, at: number) => {
          return sql`${reference} = ${drizzle.aliasedTableColumn(pair.fields[at], 'plain_parent')}`;
        });
        const key = drizzle.exists(
          db
            .select({ found: sql`1` })
            .from(parent)
            .where(drizzle.and(drizzle.eq(parent.id, rowId), ...same)),
        );
        const isOne = drizzle.is(relation, drizzle.One);
        const childKey = tableNamesMap[drizzle.getTableUniqueName(relation.referencedTable)];
        const children = await plainTree({
          db,
          tableKey: childKey,
          config: nested === true ? {} : nested,
          level: { key, isOne },
          lineBreak,
        });
        row[name] = isOne ? (children[0] ?? null) : children;
      }

      result.push(row);
    }

    return result;
  };

  return plainTree;
};

/** A tree as text: `1[11 12[121]] 2[]` (the id, or the name when the id isn't asked for); `null` is a missing one relation. */
export const shape = (opts: {
  rows: Array<Record<string, any> | null>;
  config: TConfig;
}): string => {
  return opts.rows
    .map((row) => {
      if (!row) {
        return 'null';
      }

      const relations = Object.entries(opts.config.with ?? {}).filter(([, nested]) => {
        return nested;
      });

      return `${row.id ?? row.name ?? '-'}${relations
        .map(([name, nested]) => {
          return `[${shape({ rows: [row[name]].flat(), config: Object(nested) })}]`;
        })
        .join('')}`;
    })
    .join(' ');
};

/** A value written with its type and key order, so that two results are equal only when every part is. */
export const exact = ({ value }: { value: unknown }): string => {
  if (typeof value === 'number') {
    return Object.is(value, -0) ? 'number:-0' : `number:${value}`;
  }

  if (value === null || typeof value !== 'object') {
    return `${typeof value}:${JSON.stringify(typeof value === 'bigint' ? String(value) : value)}`;
  }

  if (value instanceof Date) {
    return `Date:${value.getTime()}`;
  }

  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return `${value.constructor.name}:${Array.from(new Uint8Array(ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value))}`;
  }

  if (Array.isArray(value)) {
    return `[${value
      .map((item) => {
        return exact({ value: item });
      })
      .join(',')}]`;
  }

  return `${Object.getPrototypeOf(value)?.constructor?.name ?? 'null'}{${Object.entries(value)
    .map(([key, item]) => {
      return `${JSON.stringify(key)}=${exact({ value: item })}`;
    })
    .join(',')}}`;
};

export const errorTexts = ({ error }: { error: unknown }): string => {
  return error instanceof Error ? `${error.message} ${errorTexts({ error: error.cause })}` : '';
};

/** The database's own error in a cause chain; a TypeScript, builder or connector error has none. */
export const databaseError = (opts: {
  error: unknown;
}): { code?: string; message: string } | undefined => {
  const { error } = opts;

  if (!(error instanceof Error)) {
    return undefined;
  }

  const isDatabase =
    ('severity' in error && 'code' in error) || error.constructor.name === 'LibsqlError';

  if (!isDatabase) {
    return databaseError({ error: error.cause });
  }

  return { code: 'code' in error ? String(error.code) : undefined, message: error.message };
};

/** Both reads must fail with the database error the case expects. */
export const expectBothFail = async (opts: {
  cause: { code: string } | { message: string };
  plain: () => Promise<unknown>;
  tested: () => Promise<unknown>;
}) => {
  const { cause } = opts;

  for (const read of [opts.plain, opts.tested]) {
    const result = await captureRejection(read);
    const failure = databaseError({ error: result });

    if ('code' in cause) {
      expect(failure?.code).toBe(cause.code);
    } else {
      expect(failure?.message).toContain(cause.message);
    }
  }
};

export const expectExact = (opts: { actual: unknown; expected: unknown }) => {
  return expect(exact({ value: opts.actual })).toBe(exact({ value: opts.expected }));
};
