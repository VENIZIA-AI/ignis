import { HTTP } from '@venizia/ignis-helpers/common';
import { Parser } from '@venizia/ignis-helpers/core';
import {
  getOperators,
  getOrderByOperators,
  getTableColumns,
  getTableName,
  getTableUniqueName,
  is,
  normalizeRelation,
  One,
  sql,
  SQL,
  Table,
} from 'drizzle-orm';
import type {
  Column,
  DriverValueDecoder,
  Relation,
  SQLWrapper,
  TablesRelationalConfig,
} from 'drizzle-orm';
import { OrderRecords } from './order-records.ts';
import type { IOrderRecord } from './order-records.ts';
import { refuse as refusal, RESERVED_PREFIX } from './refusal.ts';
import type { TRelationalDialect } from '../drivers/index.ts';
import { VirtualColumns } from './virtual-columns.ts';
import type { IVirtualMark } from './virtual-columns.ts';

export interface IBuildIncludeOptions {
  engine: TRelationalDialect;
  connector: {
    _: {
      schema: TablesRelationalConfig | undefined;
      fullSchema: Record<string, unknown>;
      tableNamesMap: Record<string, string>;
    };
  };
  tableKey: string;
  /** The relational query tree: columns, where, orderBy, limit, offset, with. */
  config: object | true;
  /** SQLite: the server reads an order inside `json_group_array`, so a level keeps its order there; otherwise the rows are numbered. */
  isOrderInAggregate?: boolean;
}

/** One statement as parts of a Core select: each field's value and decoder, the root read, and its order. */
export interface IIncludeStatement {
  fields: Array<{ property: string; value: SQL; decoder: DriverValueDecoder<unknown, unknown> }>;
  from: SQL;
  orderBy: SQL[];
}

/** How a column is written into the JSON, and how the JSON is turned back into the driver's value. */
interface ICodec {
  write: (opts: { reference: SQL }) => SQL;
  read: (opts: { value: unknown }) => unknown;
}

interface INode {
  table: Table;
  id: number;
  /** `codec` is absent at the root, whose columns the driver and Drizzle read as in a plain read. */
  columns: Array<{
    property: string;
    /** The table's column; a virtual column has none, its `select` is the expression. */
    column?: Column;
    decoder: DriverValueDecoder<unknown, unknown>;
    select?: SQL;
    codec?: ICodec;
  }>;
  keys: Column[];
  /** Set only when the level's whole order can be repeated outside it. */
  sort: IOrderRecord[];
  /** SQLite, where the server does not read an order inside the aggregate: the rows of a many level that has a `sort` are numbered after its limit, and the reader sorts by that number, which leads each row. */
  ranked: boolean;
  where?: SQLWrapper;
  orderBy: Array<SQLWrapper>;
  limit?: number;
  offset?: number;
  children: Array<{
    property: string;
    isOne: boolean;
    pairs: Array<{ field: Column; reference: Column }>;
    node: INode;
  }>;
}

// Both engines limit the arguments of one function call.
const MAX_ITEMS = 100;

// A fault of the schema, the data or the engine is the server's (500); only the caller's own input is a 400.
const refuse = (opts: { reason: string; isCallerInput?: boolean }) => {
  return refusal({
    statusCode: opts.isCallerInput ? HTTP.ResultCodes.RS_4.BadRequest : undefined,
    reason: `[IncludeStatement] ${opts.reason}`,
  });
};

const isWrapper = (value: unknown): value is SQLWrapper => {
  return typeof value === 'object' && value !== null && 'getSQL' in value;
};

const name = (opts: { value: string }) => {
  return sql.identifier(opts.value);
};

/** A `Buffer` where there is one, as the drivers give; else the `Uint8Array` a browser driver gives. */
const bytes = (opts: { hex: unknown }): Uint8Array => {
  const hex = String(opts.hex);

  if (typeof Buffer !== 'undefined') {
    return Buffer.from(hex, 'hex');
  }

  return Uint8Array.from({ length: hex.length / 2 }, (_, at) => {
    return Number.parseInt(hex.slice(at * 2, at * 2 + 2), 16);
  });
};

// PostgreSQL: a JSON number, boolean or string that reads back as the driver's own value goes as it is.
const asIs: ICodec = {
  write: ({ reference }) => {
    return reference;
  },
  read: ({ value }) => {
    return value;
  },
};

// The type's own text, which is what the driver hands to the column's decoder.
const asText: ICodec = {
  write: ({ reference }) => {
    return sql`${reference}::text`;
  },
  read: ({ value }) => {
    return value;
  },
};

const asFloat: ICodec = {
  write: asText.write,
  read: ({ value }) => {
    return Number(value);
  },
};

// Sent as text so that a JSON null (the text 'null') stays apart from a SQL NULL.
const asJSON: ICodec = {
  write: asText.write,
  read: ({ value }) => {
    return JSON.parse(String(value));
  },
};

const asBytes: ICodec = {
  write: ({ reference }) => {
    return sql`encode(${reference}, 'hex')`;
  },
  read: ({ value }) => {
    return bytes({ hex: value });
  },
};

const group = (opts: { codec: ICodec; types: string[] }) => {
  return opts.types.map((type): [string, ICodec] => {
    return [type, opts.codec];
  });
};

/** By SQL type name, without length or precision, for built-in and custom columns alike. A type that is not listed is refused. */
const POSTGRES = new Map<string, ICodec>([
  // The network types go as their JSON string: casting inet to text would add a netmask.
  ...group({
    codec: asIs,
    types: [
      'smallint',
      'int2',
      'integer',
      'int',
      'int4',
      'smallserial',
      'serial',
      'boolean',
      'bool',
      'text',
      'varchar',
      'character varying',
      'char',
      'character',
      'uuid',
      'inet',
      'cidr',
      'macaddr',
      'macaddr8',
    ],
  }),
  ...group({
    codec: asText,
    types: [
      'bigint',
      'int8',
      'bigserial',
      'numeric',
      'decimal',
      'date',
      'time',
      'time with time zone',
      'timetz',
      'timestamp',
      'timestamp without time zone',
      'timestamp with time zone',
      'timestamptz',
      'interval',
    ],
  }),
  ...group({ codec: asFloat, types: ['real', 'float4', 'double precision', 'float8'] }),
  ...group({ codec: asJSON, types: ['json', 'jsonb'] }),
  ['bytea', asBytes],
]);

/** Built-in columns whose own decoder reads the type's text. Named by column type, so a custom column of the same SQL type is not affected. */
const TEXT_COLUMNS = ['PgPointTuple', 'PgPointObject', 'PgLine', 'PgLineABC', 'PgBinaryVector'];

/** Array columns whose elements JSON keeps exactly. */
const ARRAY_ELEMENTS = ['PgInteger', 'PgSmallInt', 'PgBoolean', 'PgText', 'PgVarchar', 'PgUUID'];

// SQLite types each value, not each column. Every string carries a one-letter tag: text, real, blob.
// A negative zero reads as 0: no core SQLite function writes its sign.
const sqliteValue: ICodec = {
  write: ({ reference }) => {
    return sql`case typeof(${reference}) when 'text' then 't' || ${reference} when 'real' then 'r' || printf('%!.17g', ${reference}) when 'blob' then 'b' || hex(${reference}) else ${reference} end`;
  },
  read: ({ value }) => {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) {
      // The driver refuses such an integer in a plain read too.
      throw refuse({ reason: 'An integer cannot be safely represented as a JavaScript number' });
    }

    if (typeof value !== 'string') {
      return value;
    }

    const [tag, text] = [value.charAt(0), value.slice(1)];

    if (tag === 't') {
      return text;
    }

    if (tag === 'b') {
      return bytes({ hex: text });
    }

    const real = text === 'Inf' ? Infinity : text === '-Inf' ? -Infinity : Number(text);

    if (tag !== 'r' || text === '' || Number.isNaN(real)) {
      throw refuse({ reason: 'A value came back that cannot be read' });
    }

    return real;
  },
};

const codecOf = (opts: { engine: TRelationalDialect; column: Column }): ICodec => {
  const { engine, column } = opts;

  if (engine === 'sqlite') {
    return column.columnType === 'SQLiteNumericBigInt' ? asIs : sqliteValue;
  }

  const type = column
    .getSQLType()
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // An enum is named by its own type; an array is judged by its element.
  let codec = column.columnType.startsWith('PgEnum')
    ? asIs
    : column.columnType === 'PgArray'
      ? undefined
      : POSTGRES.get(type);

  if (
    column.columnType === 'PgArray' &&
    'baseColumn' in column &&
    Parser.isPlainRecord(column.baseColumn) &&
    ARRAY_ELEMENTS.includes(String(column.baseColumn.columnType))
  ) {
    codec = asIs;
  }

  if (TEXT_COLUMNS.includes(column.columnType)) {
    codec = asText;
  }

  if (!codec) {
    throw refuse({
      reason: `Column '${getTableName(column.table)}.${column.name}' has a type that cannot be included exactly: ${column.columnType} (${column.getSQLType()})`,
    });
  }

  return codec;
};

/** How a virtual column goes into the JSON: PostgreSQL by its declared type, SQLite by the value's own type. */
const virtualCodecOf = (opts: { engine: TRelationalDialect; mark: IVirtualMark }): ICodec => {
  if (opts.engine === 'sqlite') {
    return sqliteValue;
  }

  // A number or json goes as text and is read by the type's own decoder, as at the root.
  return VirtualColumns.sendsAsText({ engine: opts.engine, mark: opts.mark }) ? asText : asIs;
};

// Drizzle's own select reads this column as text, so its decoder expects text.
const selectOf = ({ column }: { column: Column }) => {
  return column.columnType === 'SQLiteNumericBigInt' ? sql`cast(${column} as text)` : undefined;
};

interface IOneParts {
  row: SQL;
  from: SQL;
}

interface IManyParts extends IOneParts {
  order: SQL;
}

/** The two engines differ in these. */
const DIALECTS = {
  postgres: {
    row: sql.raw('json_build_array'),
    one: ({ row, from }: IOneParts) => {
      return sql`(select ${row} from ${from})`;
    },
    many: ({ row, from, order }: IManyParts) => {
      return sql`array_to_json(array(select ${row} from ${from}${order}))`;
    },
    // A relation's value leaves as text, so no JSON parser of the app reads it.
    send: ({ value }: { value: SQL }) => {
      return sql`(${value})::text`;
    },
  },
  sqlite: {
    row: sql.raw('json_array'),
    // json() again: a subquery's result is otherwise read as a string.
    one: ({ row, from }: IOneParts) => {
      return sql`json((select ${row} from ${from}))`;
    },
    many: ({ row, from, order }: IManyParts) => {
      return sql`json((select json_group_array(${row}${order}) from ${from}))`;
    },
    send: ({ value }: { value: SQL }) => {
      return value;
    },
  },
};

const countOf = (opts: { value: unknown; key: string }): number | undefined => {
  const { value, key } = opts;

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw refuse({ reason: `'${key}' must be a non-negative integer`, isCallerInput: true });
  }

  return value;
};

/** The chosen columns, by the rules of a relational query: true includes, otherwise the listed ones are left out. */
const propertiesOf = (opts: { table: Table; requested: unknown }): string[] => {
  const all = Object.keys(getTableColumns(opts.table));
  const { requested } = opts;

  if (requested === undefined) {
    return all;
  }

  if (!Parser.isPlainRecord(requested)) {
    throw refuse({ reason: `'columns' must be an object` });
  }

  const listed = Object.entries(requested).filter(([key, value]) => {
    return value !== undefined && all.includes(key);
  });

  if (listed.length === 0) {
    return [];
  }

  const chosen = listed
    .filter(([, value]) => {
      return value === true;
    })
    .map(([key]) => {
      return key;
    });

  return chosen.length > 0
    ? chosen
    : all.filter((key) => {
        return !listed.some(([other]) => {
          return other === key;
        });
      });
};

interface INodeOptions {
  build: IBuildIncludeOptions;
  table: Table;
  /** The relations declared for this table object; absent when it is not the registered one. */
  relations?: Record<string, Relation>;
  config: unknown;
  state: { next: number; path: Set<unknown> };
  isRoot?: boolean;
  isOne?: boolean;
}

/** The order to repeat outside a level: only when every entry is a node IGNIS built on this table's own column. */
const sortOf = (opts: { table: Table; orderBy: SQLWrapper[] }): IOrderRecord[] => {
  const own: unknown[] = Object.values(getTableColumns(opts.table));
  const records = opts.orderBy.map((node) => {
    return OrderRecords.find({ node });
  });

  return records.every((record) => {
    return record !== undefined && own.includes(record.column);
  })
    ? records.filter((record) => {
        return record !== undefined;
      })
    : [];
};

const nodeOf = (opts: INodeOptions): INode => {
  const { build, table, state } = opts;
  const { schema, fullSchema, tableNamesMap } = build.connector._;
  const config = opts.config === true ? {} : opts.config;
  const tableKey = getTableName(table);
  const { path } = state;

  if (!Parser.isPlainRecord(config) || path.has(config)) {
    throw refuse({ reason: 'A level must be an object that does not contain itself' });
  }

  // An aliased table renders as its alias alone, so it cannot stand in a from clause.
  if (Reflect.get(table, Symbol.for('drizzle:IsAlias')) === true) {
    throw refuse({ reason: `Table '${tableKey}' is an alias` });
  }

  // As a read with fields: `extras` that add nothing, and keys the query does not read, change nothing. Only the
  // expressions IGNIS built for a virtual column are read; any other entry is the app's own SQL and is refused.
  const { extras } = config;
  const virtuals =
    extras && typeof extras !== 'function'
      ? Object.entries(extras).map(([property, extra]) => {
          return {
            property,
            extra,
            mark: VirtualColumns.find({ node: extra }),
          };
        })
      : [];

  if (
    (extras && typeof extras === 'function') ||
    virtuals.some(({ mark }) => {
      return !mark;
    })
  ) {
    throw refuse({ reason: 'Query keys that are not supported: extras' });
  }

  const all = getTableColumns(table);
  const where =
    typeof config.where === 'function' ? config.where(all, getOperators()) : config.where;

  if (where !== undefined && !isWrapper(where)) {
    throw refuse({ reason: `'where' must be SQL` });
  }

  const ordered =
    typeof config.orderBy === 'function'
      ? config.orderBy(all, getOrderByOperators())
      : config.orderBy;
  const orderBy: unknown[] =
    ordered === undefined ? [] : Array.isArray(ordered) ? ordered : [ordered];

  if (!orderBy.every(isWrapper)) {
    throw refuse({ reason: `'orderBy' must hold SQL or columns` });
  }

  if (config.with !== undefined && !Parser.isPlainRecord(config.with)) {
    throw refuse({ reason: `'with' must be an object` });
  }

  // A one relation has a single row.
  const sort = opts.isOne ? [] : sortOf({ table, orderBy });
  const node: INode = {
    table,
    id: state.next++,
    columns: [
      ...propertiesOf({ table, requested: config.columns }).map((property) => {
        const column = all[property];
        const codec = opts.isRoot ? undefined : codecOf({ engine: build.engine, column });

        return {
          property,
          column,
          decoder: column,
          codec,
          select: build.engine === 'sqlite' ? selectOf({ column }) : undefined,
        };
      }),
      ...virtuals.flatMap(({ property, extra, mark }) => {
        return mark && is(extra, SQL.Aliased)
          ? [
              {
                property,
                decoder: VirtualColumns.decoderOf({ engine: build.engine, mark }),
                codec: opts.isRoot ? undefined : virtualCodecOf({ engine: build.engine, mark }),
                select: VirtualColumns.sendsAsText({ engine: build.engine, mark })
                  ? sql`(${extra.sql})::text`
                  : extra.sql,
              },
            ]
          : [];
      }),
    ],
    keys: [],
    sort,
    ranked:
      build.engine === 'sqlite' && !opts.isRoot && sort.length > 0 && !build.isOrderInAggregate,
    where,
    orderBy,
    limit: countOf({ value: config.limit, key: 'limit' }),
    offset: countOf({ value: config.offset, key: 'offset' }),
    children: [],
  };
  path.add(config);

  const nestedConfigs = Object.entries(config.with ?? {});

  for (const [property, nested] of nestedConfigs) {
    if (!nested) {
      continue;
    }

    if (!opts.relations) {
      throw refuse({
        reason: `Table '${tableKey}' is declared more than once: its relations cannot be told apart`,
      });
    }

    const relation = Object.hasOwn(opts.relations, property) ? opts.relations[property] : undefined;

    if (!schema || !relation) {
      throw refuse({
        reason: `'${property}' is not a relation of '${tableKey}'`,
        isCallerInput: true,
      });
    }

    // The table the relation points to, never another one of the same name.
    const child = relation.referencedTable;

    // Only registered table objects have had their names checked, and Drizzle pairs a one relation without looking its
    // target up. The check of names is kept per schema object: a schema changed after its first read is not rechecked.
    if (!Object.values(fullSchema).includes(child)) {
      throw refuse({
        reason: `Relation '${property}' of '${tableKey}' points to a table that is not registered in the schema`,
      });
    }

    const childKey = tableNamesMap[getTableUniqueName(child)];
    const { fields, references } = normalizeRelation(schema, tableNamesMap, relation);

    if (fields.length === 0 || fields.length !== references.length) {
      throw refuse({ reason: `The key lists of relation '${property}' are empty or unequal` });
    }

    const pairs = fields.map((field, index) => {
      return { field, reference: references[index] };
    });

    const owns = ({ owner, column }: { owner: Table; column: Column }) => {
      return Object.values(getTableColumns(owner)).includes(column);
    };

    const isOwn = (pair: (typeof pairs)[number]) => {
      return (
        owns({ owner: table, column: pair.field }) && owns({ owner: child, column: pair.reference })
      );
    };

    if (!pairs.every(isOwn)) {
      throw refuse({ reason: `The keys of relation '${property}' belong to another table object` });
    }

    for (const { field } of pairs) {
      if (!node.keys.includes(field)) {
        node.keys.push(field);
      }
    }

    if (fullSchema[childKey] !== child) {
      throw refuse({
        reason: `Relation '${property}' of '${tableKey}' points to a table that is declared more than once`,
      });
    }

    const relations = schema[childKey].relations;
    const isOne = is(relation, One);
    node.children.push({
      property,
      isOne,
      pairs,
      node: nodeOf({ build, state, table: child, relations, config: nested, isOne }),
    });
  }

  path.delete(config);
  const items = node.columns.length + node.children.length;

  if (items === 0) {
    // The wording of Drizzle's own refusal, which reads without a selection gave before.
    throw refuse({
      reason: `No fields selected for table "${opts.isRoot ? build.tableKey : tableKey}"`,
      isCallerInput: true,
    });
  }

  if (!opts.isRoot && items > MAX_ITEMS) {
    throw refuse({ reason: `More than ${MAX_ITEMS} columns and relations on '${tableKey}'` });
  }

  return node;
};

/** The level's own read: only here does the app's SQL stand, with the real table in its from clause. */
const readOf = (opts: { node: INode; keys: SQL[]; isOne: boolean }): SQL => {
  const { node, keys, isOne } = opts;
  const selected = [
    ...node.columns.map((item, index) => {
      return sql`${item.select ?? item.column} as ${name({ value: `${RESERVED_PREFIX}c${node.id}_${index}` })}`;
    }),
    ...node.keys.map((column, index) => {
      return sql`${column} as ${name({ value: `${RESERVED_PREFIX}k${node.id}_${index}` })}`;
    }),
    ...node.sort.map(({ expression }, index) => {
      return sql`${expression} as ${name({ value: `${RESERVED_PREFIX}o${node.id}_${index}` })}`;
    }),
  ];
  // Each condition has its own brackets, and a newline ends a trailing line comment.
  const conditions = [...keys, ...(node.where ? [sql`(${node.where}\n)`] : [])];
  const limit = isOne ? 1 : node.limit;
  const parts = [sql`select ${sql.join(selected, sql`, `)} from ${node.table}`];

  if (conditions.length > 0) {
    parts.push(sql` where ${sql.join(conditions, sql` and `)}`);
  }

  if (node.orderBy.length > 0) {
    parts.push(
      sql` order by ${sql.join(
        node.orderBy.map((entry) => {
          return sql`${entry}\n`;
        }),
        sql`, `,
      )}`,
    );
  }

  if (limit !== undefined) {
    parts.push(sql` limit ${sql.param(limit)}`);
  }

  if (node.offset) {
    parts.push(sql` offset ${sql.param(node.offset)}`);
  }

  return sql.join(parts);
};

/** A level's own output name, read from its alias: never a column object, which a single-table select would strip of its table. */
const ownOf = (opts: { node: INode; suffix: string; index: number }) => {
  const alias = name({ value: `${RESERVED_PREFIX}a${opts.node.id}` });
  const column = name({ value: `${RESERVED_PREFIX}${opts.suffix}${opts.node.id}_${opts.index}` });

  return sql`${alias}.${column}`;
};

const orderOf = ({ node }: { node: INode }): SQL[] => {
  return node.sort.map(({ direction }, index) => {
    return sql`${ownOf({ node, suffix: 'o', index })} ${sql.raw(direction)}`;
  });
};

const fromOf = (opts: { node: INode; keys: SQL[]; isOne: boolean }) => {
  return sql`(${readOf(opts)}) as ${name({ value: `${RESERVED_PREFIX}a${opts.node.id}` })}`;
};

/** The JSON of one relation of a level's row. */
const relationOf = (opts: {
  engine: TRelationalDialect;
  node: INode;
  child: INode['children'][number];
}): SQL => {
  const { engine, node, child } = opts;
  const dialect = DIALECTS[engine];
  const keys = child.pairs.map((pair) => {
    return sql`(${pair.reference} = ${ownOf({ node, suffix: 'k', index: node.keys.indexOf(pair.field) })})`;
  });
  const plain = fromOf({ node: child.node, keys, isOne: child.isOne });
  const order = orderOf({ node: child.node });
  const alias = name({ value: `${RESERVED_PREFIX}a${child.node.id}` });
  const rank = name({ value: `${RESERVED_PREFIX}r${child.node.id}` });
  const { ranked } = child.node;
  // Where the server does not read an order inside the aggregate, the rows are numbered after the limit, in the level's order.
  const from = ranked
    ? sql`(select ${alias}.*, row_number() over (order by ${sql.join(order, sql`, `)}) as ${rank} from ${plain}) as ${alias}`
    : plain;
  const items = child.node.columns.map((item, index) => {
    return (item.codec ?? asIs).write({
      reference: ownOf({ node: child.node, suffix: 'c', index }),
    });
  });
  const relations = child.node.children.map((nested) => {
    return relationOf({ engine, node: child.node, child: nested });
  });
  const lead = ranked ? [sql`${alias}.${rank}`] : [];
  const row = sql`${dialect.row}(${sql.join([...lead, ...items, ...relations], sql`, `)})`;

  if (child.isOne) {
    return dialect.one({ row, from });
  }

  return dialect.many({
    row,
    from,
    order: order.length > 0 && !ranked ? sql` order by ${sql.join(order, sql`, `)}` : sql.empty(),
  });
};

/** Turns the parsed JSON of a relation back into rows. */
class RelationRows {
  static ofRelation(opts: { child: INode['children'][number]; value: unknown }): unknown {
    const { child, value } = opts;

    if (child.isOne) {
      return RelationRows.ofRow({ node: child.node, values: value });
    }

    if (!Array.isArray(value)) {
      throw refuse({ reason: `Relation '${child.property}' did not come back as an array` });
    }

    const rows = child.node.ranked ? RelationRows.byRank({ value }) : value;

    return rows.map((item) => {
      return RelationRows.ofRow({ node: child.node, values: item });
    });
  }

  /** The rows in the order of their leading number, which is then dropped. */
  private static byRank(opts: { value: unknown[] }): unknown[] {
    const numbered = opts.value.map((item) => {
      if (!Array.isArray(item) || typeof item[0] !== 'number') {
        throw refuse({ reason: 'A row did not come back with its number' });
      }

      return item;
    });

    return numbered
      .sort((left, right) => {
        return left[0] - right[0];
      })
      .map((item) => {
        return item.slice(1);
      });
  }

  private static ofRow(opts: { node: INode; values: unknown }): Record<string, unknown> {
    const { node, values } = opts;

    if (!Array.isArray(values)) {
      throw refuse({ reason: 'A row did not come back as an array' });
    }

    const row: Record<string, unknown> = {};
    node.columns.forEach(({ property, decoder, codec }, index) => {
      const value = values[index] === null ? null : (codec ?? asIs).read({ value: values[index] });
      // As in a plain read: a null value never reaches the column's decoder.
      row[property] = value === null ? null : decoder.mapFromDriverValue(value);
    });
    node.children.forEach((child, index) => {
      const value = values[node.columns.length + index];
      const isMissing = child.isOne && value === null;
      row[child.property] = isMissing ? null : RelationRows.ofRelation({ child, value });
    });

    return row;
  }
}

// The schema objects whose names have passed: a clash is never remembered, so it is refused every time.
const checked = new WeakSet<object>();

const assertNoClash = ({ fullSchema }: { fullSchema: Record<string, unknown> }) => {
  if (checked.has(fullSchema)) {
    return;
  }

  const schemaObjects = Object.values(fullSchema);

  for (const table of schemaObjects) {
    if (!is(table, Table)) {
      continue;
    }

    const names = [
      getTableName(table),
      ...Object.values(getTableColumns(table)).map((column) => {
        return column.name;
      }),
    ];
    const clash = names.find((value) => {
      return value.toLowerCase().startsWith(RESERVED_PREFIX);
    });

    if (clash) {
      throw refuse({ reason: `The name '${clash}' uses the reserved prefix '${RESERVED_PREFIX}'` });
    }
  }

  checked.add(fullSchema);
};

const relationDecoder = (opts: {
  child: INode['children'][number];
}): DriverValueDecoder<unknown, unknown> => {
  return {
    mapFromDriverValue: (value: unknown) => {
      return RelationRows.ofRelation({ child: opts.child, value: JSON.parse(String(value)) });
    },
  };
};

/** One statement for a query tree with relations, each level a plain read of its real table. */
export class IncludeStatement {
  /** The statement's fields as a Core select takes them. */
  static toSelection(opts: { statement: IIncludeStatement }) {
    return Object.fromEntries(
      opts.statement.fields.map(({ property, value, decoder }) => {
        return [property, value.mapWith(decoder)];
      }),
    );
  }

  static build(opts: IBuildIncludeOptions): IIncludeStatement {
    const { engine, tableKey, config } = opts;
    const { schema, fullSchema } = opts.connector._;
    assertNoClash({ fullSchema });
    const table = fullSchema[tableKey];

    if (!schema?.[tableKey] || !is(table, Table)) {
      throw refuse({ reason: `No table is registered as '${tableKey}'` });
    }

    const state = { next: 0, path: new Set<unknown>() };
    const root = nodeOf({
      build: opts,
      table,
      relations: schema[tableKey].relations,
      config,
      state,
      isRoot: true,
    });
    const columns = root.columns.map(({ property, decoder }, index) => {
      return {
        property,
        value: ownOf({ node: root, suffix: 'c', index }),
        decoder,
      };
    });
    const relations = root.children.map((child) => {
      const read = relationOf({ engine, node: root, child });
      const value = DIALECTS[engine].send({ value: read });

      return { property: child.property, value, decoder: relationDecoder({ child }) };
    });

    return {
      fields: [...columns, ...relations],
      from: fromOf({ node: root, keys: [], isOne: false }),
      orderBy: orderOf({ node: root }),
    };
  }
}
