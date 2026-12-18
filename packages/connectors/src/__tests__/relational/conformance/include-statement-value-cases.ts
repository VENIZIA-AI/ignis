import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import {
  PostgresDataTypeEnricher,
  isoTimestamp as pgIsoTimestamp,
} from '#src/relational/postgres/index';
import {
  SqliteDataTypeEnricher,
  isoTimestamp as sqliteIsoTimestamp,
} from '#src/relational/sqlite/index';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import {
  errorTexts,
  expectExact,
  plainOf,
  selectOf,
  toolsOf,
  type IIncludeContext,
} from './include-statement-harness.ts';

/** The PostgreSQL types the include refuses below the root. */
const REFUSED = [
  'array.2d',
  'array.bigint',
  'array.numeric',
  'array.timestamp',
  'array.json',
  'custom.money',
  'custom.int4range',
  'custom.varbit',
  'custom.tsvector',
  'custom.xid8',
];

/** Known differences below the root: what the include answers where the driver's plain read answers something else. */
const KNOWN: Record<string, Record<string, (opts: { value: any }) => unknown>> = {
  pglite: {
    bytea: ({ value }: { value: any }) => {
      return Buffer.from(value);
    },
    'custom.bytea': ({ value }: { value: any }) => {
      return Buffer.from(value);
    },
    'custom.int8': ({ value }: { value: any }) => {
      return String(value);
    },
  },
  libsql: {
    'custom.blob': ({ value }: { value: any }) => {
      return Object.is(value, -0) ? 0 : value;
    },
    // The local driver's plain read ends a text at its first zero byte ('a', ''); the include returns the full text, as a remote read does.
    'text.zero': ({ value }: { value: any }) => {
      return value === 'a' ? 'a\0b' : value === '' ? '\0' : value;
    },
  },
  pg: {},
  'postgres-js': {
    'array.nulls': ({ value }: { value: any }) => {
      return value.map((item: unknown) => {
        return item === 'NULL' ? null : item;
      });
    },
  },
};

/** Every type is read below the root (a many relation and a one relation to itself) and at the root. */
export const defineIncludeValueCases = (context: IIncludeContext) => {
  const { isPg, core: c, tableOf } = toolsOf({ context });
  const plainTree = plainOf({ context });
  const isoTimestamp: any = isPg ? pgIsoTimestamp : sqliteIsoTimestamp;
  describe(`include statement values [${context.target}]`, () => {
    const bytes = () => {
      return (isPg ? PostgresDataTypeEnricher : SqliteDataTypeEnricher).generateColumnDefs().bValue;
    };

    /** A custom column that keeps the driver's own value, so its type shows too. */
    const raw = ({ type }: { type: string }) => {
      return c.customType({
        dataType: () => {
          return type;
        },
      })('v');
    };

    /** [type, column, SQL values]. Each type also gets a SQL NULL, unless it is a serial. */
    type TValues = [string, any, ...string[]];
    const TEXT = [
      "''",
      `'it''s "q" \\ / ☕ 😀'`,
      "'null'",
      "'007'",
      "' a '",
      isPg ? "E'\\n\\t\\x01\\x7f'" : 'char(10, 9, 1, 127)',
    ];
    const JSONS = [
      "'null'",
      `'"null"'`,
      `'"12"'`,
      "'12'",
      "'true'",
      `'{"b":[null,1.50],"a":"\\"😀"}'`,
      `'[]'`,
    ];
    const FLOATS = isPg
      ? ["'NaN'", "'Infinity'", "'-Infinity'", "'-0'", '0.1', '16777217', '1.17549435e-38']
      : [
          '9e999',
          '-9e999',
          '-0.0',
          '0.1',
          '0.1 + 0.2',
          '3.0',
          '9007199254740993.0',
          '5e-324',
          '1.7976931348623157e308',
        ];
    const TIMES = [
      "'2024-01-02 03:04:05.123456'",
      "'2024-07-01 00:00:00'",
      "'1999-12-31 23:59:59.9'",
    ];
    const ZONED = ["'2024-01-02 03:04:05.123456+07'", "'2024-07-01 00:00:00-03:30'"];
    const MIXED = ['5', '1.5', "'abc'", "x'00ff'", "''"];

    const postgresTypes = (): TValues[] => {
      return [
        ['smallint', c.smallint('v'), '-32768'],
        ['integer', c.integer('v'), '-2147483648'],
        [
          'bigint.number',
          c.bigint('v', { mode: 'number' }),
          '9007199254740991',
          '9007199254740993',
        ],
        ['bigint', c.bigint('v', { mode: 'bigint' }), '9223372036854775807', '-9007199254740993'],
        ['serial', c.serial('v'), '7'],
        ['smallserial', c.smallserial('v'), '7'],
        ['bigserial.number', c.bigserial('v', { mode: 'number' }), '7'],
        ['bigserial', c.bigserial('v', { mode: 'bigint' }), '9007199254740993'],
        ['boolean', c.boolean('v'), 'true', 'false'],
        ['text', c.text('v'), ...TEXT],
        ['varchar', c.varchar('v', { length: 40 }), ...TEXT],
        ['char', c.char('v', { length: 5 }), "'ab'", "''"],
        ['enum', c.pgEnum('mood', ['ok', "it's"])('v'), "'ok'", "'it''s'"],
        [
          'numeric',
          c.numeric('v'),
          '12345678901234567890.12345678900',
          "'NaN'",
          "'-Infinity'",
          '1e-20',
        ],
        ['numeric.scale', c.numeric('v', { precision: 10, scale: 2 }), '1.5', '-0.00'],
        ['numeric.number', c.numeric('v', { mode: 'number' }), '0.10', '9007199254740993'],
        ['numeric.bigint', c.numeric('v', { mode: 'bigint' }), '123456789012345678901234567890'],
        ['real', c.real('v'), ...FLOATS],
        [
          'double',
          c.doublePrecision('v'),
          ...FLOATS,
          '9007199254740993',
          '5e-324',
          '1.7976931348623157e308',
        ],
        ['json', c.json('v'), ...JSONS, `'{"a":1,"a":2}'`],
        ['json.big', c.json('v'), '\'{"n":12345678901234567890.5}\''],
        ['jsonb', c.jsonb('v'), ...JSONS],
        ['jsonb.big', c.jsonb('v'), "'12345678901234567890'"],
        ['time', c.time('v'), "'12:34:56.789012'", "'24:00'"],
        ['timetz', c.time('v', { withTimezone: true }), "'12:34:56.7+05:30'"],
        ['interval', c.interval('v'), "'1 year 2 mons -3 days 04:05:06.789'"],
        ['timestamp', c.timestamp('v'), ...TIMES, "'infinity'"],
        [
          'timestamp.text',
          c.timestamp('v', { mode: 'string', precision: 3 }),
          ...TIMES,
          "'0044-03-15 BC'",
        ],
        ['timestamptz', c.timestamp('v', { withTimezone: true }), ...ZONED],
        [
          'timestamptz.text',
          c.timestamp('v', { withTimezone: true, mode: 'string' }),
          ...ZONED,
          "'-infinity'",
          "'1800-01-01'",
        ],
        ['date', c.date('v', { mode: 'date' }), "'2024-02-29'"],
        ['date.text', c.date('v'), "'2024-02-29'", "'infinity'", "'0044-03-15 BC'"],
        ['iso', isoTimestamp('v'), ...TIMES],
        ['iso.tz', isoTimestamp('v', { withTimezone: true }), ...ZONED],
        ['bytea', bytes(), "''", "'\\x00ff5c22'"],
        ['uuid', c.uuid('v'), "'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11'"],
        ['inet', c.inet('v'), "'10.0.0.1/8'", "'10.0.0.1'"],
        ['cidr', c.cidr('v'), "'10.0.0.0/8'"],
        ['macaddr', c.macaddr('v'), "'08:00:2b:01:02:03'"],
        ['macaddr8', c.macaddr8('v'), "'08:00:2b:01:02:03:04:05'"],
        ['point', c.point('v'), "'(0.1,-2)'"],
        ['point.xy', c.point('v', { mode: 'xy' }), "'(0.1,-2)'"],
        ['line', c.line('v'), "'{1,-1,0.5}'"],
        ['line.abc', c.line('v', { mode: 'abc' }), "'{1,-1,0.5}'"],
        ['bit', c.bit('v', { dimensions: 3 }), "'101'"],
        ['array.integer', c.integer('v').array(), "'{}'", "'{1,2}'"],
        ['array.text', c.text('v').array(), `array['', 'null', 'a,b', 'it''s "q" \\ 😀']`],
        ['array.2d', c.integer('v').array().array(), "'{{1,2},{3,4}}'"],
        ['array.nulls', c.text('v').array(), 'array[null, $$null$$]'],
        ['array.bigint', c.bigint('v', { mode: 'bigint' }).array(), "'{9007199254740993}'"],
        ['array.numeric', c.numeric('v').array(), "'{1.50,12345678901234567890.1}'"],
        ['array.timestamp', c.timestamp('v').array(), `'{"2024-01-02 03:04:05.123"}'`],
        ['array.json', c.jsonb('v').array(), `array['null', '{"a":1.50}']::jsonb[]`],
        ...Object.entries({
          text: TEXT,
          int8: ['9007199254740993', '1'],
          float8: FLOATS,
          numeric: ['1.50'],
          jsonb: JSONS,
          json: JSONS,
          timestamptz: ZONED,
          date: ["'2024-02-29'"],
          bytea: ["'\\x00ff'"],
          money: ['12.5'],
          int4range: ["'[1,5)'"],
          varbit: ["'101'"],
          tsvector: ["'a b'"],
          xid8: ["'9007199254740993'"],
        }).map(([type, values]): TValues => {
          return [`custom.${type}`, raw({ type }), ...values];
        }),
      ];
    };

    const sqliteTypes = (): TValues[] => {
      return [
        ['integer', c.integer('v'), '9007199254740991', '-9007199254740991', ...MIXED],
        ['boolean', c.integer('v', { mode: 'boolean' }), '0', '1', '2', "'abc'"],
        ['timestamp', c.integer('v', { mode: 'timestamp' }), '1700000000', '1.5', '-1'],
        [
          'timestamp_ms',
          c.integer('v', { mode: 'timestamp_ms' }),
          '1700000000123',
          "'2024-01-02T03:04:05Z'",
        ],
        ['real', c.real('v'), ...FLOATS, ...MIXED],
        ['numeric', c.numeric('v'), '12345678901234567890.5', "'007'", '1e3', ...MIXED],
        ['numeric.number', c.numeric('v', { mode: 'number' }), '0.1', '9e999', "'abc'"],
        ['numeric.bigint', c.numeric('v', { mode: 'bigint' }), '9007199254740991', '-5'],
        ['text', c.text('v', { length: 40 }), ...TEXT, ...MIXED],
        ['text.enum', c.text('v', { enum: ['ok'] }), "'ok'"],
        ['text.zero', c.text('v'), "'a' || char(0) || 'b'", 'char(0)'],
        ['json', c.text('v', { mode: 'json' }), ...JSONS, '5', `'{"a":1,"a":2}'`],
        ['json.big', c.text('v', { mode: 'json' }), "'12345678901234567890'"],
        ['blob', c.blob('v', { mode: 'buffer' }), "x''", "x'00ff5c22'", 'zeroblob(3)', "'abc'"],
        [
          'blob.json',
          c.blob('v', { mode: 'json' }),
          ...JSONS.map((value) => {
            return `cast(${value} as blob)`;
          }),
        ],
        [
          'blob.bigint',
          c.blob('v', { mode: 'bigint' }),
          "cast('-123456789012345678901234567890' as blob)",
        ],
        ['iso', isoTimestamp('v'), "'2024-01-02 03:04:05'", "'2024-01-02T03:04:05.678+07:00'"],
        ['bytes', bytes(), "x''", "x'00ff'"],
        ...['text', 'integer', 'real', 'blob', 'numeric'].map((type): TValues => {
          return [`custom.${type}`, raw({ type }), '-0.0', '3.0', '9e999', "x''", ...MIXED];
        }),
      ];
    };

    // Decoding errors, not database errors: [type, column, value, text both sides must show]. Two SQLite texts were corrected to the plain read's (see notes.md).
    const errors: Array<[string, any, string, string]> = isPg
      ? [
          ['error.iso', isoTimestamp('v'), "'infinity'", 'Invalid date string: infinity'],
          [
            'error.bigint',
            c.numeric('v', { mode: 'bigint' }),
            '1.5',
            'Failed to parse String to BigInt',
          ],
        ]
      : [
          ['error.iso', isoTimestamp('v'), "'zzz'", 'Invalid date string: zzz'],
          [
            'error.bigint',
            c.numeric('v', { mode: 'bigint' }),
            '1.5',
            'Failed to parse String to BigInt',
          ],
          ['error.json', c.text('v', { mode: 'json' }), "'zzz'", 'JSON Parse error'],
          [
            'error.integer',
            c.integer('v'),
            '9007199254740993',
            'cannot be safely represented as a JavaScript number',
          ],
        ];
    const types: TValues[] = [
      ...(isPg ? postgresTypes() : sqliteTypes()),
      ...errors.map(([name, column, value]): TValues => {
        return [name, column, value];
      }),
    ];
    const schema: Record<string, unknown> = {};
    let setup = isPg
      ? `set time zone 'Asia/Kolkata'; create type mood as enum ('ok', 'it''s');`
      : '';

    const indexedTypes = types.entries();

    for (const [at, [name, column, ...values]] of indexedTypes) {
      const table = tableOf(`t${at}`, {
        id: c.integer('id').notNull(),
        up: c.integer('up'),
        v: column,
      });
      schema[name] = table;
      schema[`${name}Relations`] = drizzle.relations(table, ({ one, many }: any) => {
        return {
          kids: many(table, { relationName: 'kids' }),
          parent: one(table, { fields: [table.up], references: [table.id], relationName: 'kids' }),
          self: one(table, { fields: [table.id], references: [table.id], relationName: 'self' }),
        };
      });
      const rows = [...values, ...(name.includes('serial') ? [] : ['null'])].map((value, index) => {
        return `insert into t${at} values (${index + 1}, 1, ${value});`;
      });
      setup += `create table t${at} (id integer, up integer, ${table.v.name} ${table.v.getSQLType()}); ${rows.join(' ')}`;
    }

    let opened: Awaited<ReturnType<IIncludeContext['open']>>;
    beforeAll(async () => {
      const result = await context.open({ schema, setup });
      opened = result;
    });
    afterAll(async () => {
      await opened.close();
    });

    for (const [tableKey] of types) {
      const table: any = schema[tableKey];
      const failure = errors.find(([name]) => {
        return name === tableKey;
      })?.[3];
      const order = [drizzle.asc(table.id)];
      const below = {
        columns: { id: true },
        where: drizzle.eq(table.id, 1),
        with: { kids: { orderBy: order, with: { self: { columns: { v: true } } } } },
      };
      const root = { orderBy: order, with: { parent: { columns: { id: true } } } };

      const read = ({ config }: { config: object }) => {
        return selectOf({ context, db: opened.db, tableKey, config });
      };

      // A decoding error: the plain read and the include both fail with the text the case names.
      const fails = async ({ config }: { config: object }) => {
        for (const task of [
          async () => {
            return plainTree({ db: opened.db, tableKey, config });
          },
          async () => {
            return read({ config });
          },
        ]) {
          const error = await captureRejection(task);
          expect(errorTexts({ error })).toContain(String(failure));
        }
      };

      test(`${tableKey} below the root`, async () => {
        if (isPg && REFUSED.includes(tableKey)) {
          expect(() => {
            return read({ config: below });
          }).toThrow('cannot be included exactly');

          return;
        }

        if (failure) {
          return fails({ config: below });
        }

        const expected: any = await plainTree({ db: opened.db, tableKey, config: below });
        const change = KNOWN[context.target][tableKey];

        if (change) {
          for (const kid of expected[0].kids) {
            for (const holder of [kid, kid.self]) {
              holder.v = holder.v === null ? null : change({ value: holder.v });
            }
          }
        }

        const result2 = await read({ config: below });
        expectExact({ actual: result2, expected });
      });
      test(`${tableKey} at the root`, async () => {
        if (failure) {
          return fails({ config: root });
        }

        const result3 = await read({ config: root });
        const result4 = await plainTree({ db: opened.db, tableKey, config: root });
        expectExact({ actual: result3, expected: result4 });
      });
    }
  });
};
