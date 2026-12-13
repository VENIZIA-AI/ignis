import { describe, expect, expectTypeOf, test } from 'bun:test';
import { PostgresTzEnricher } from '@/relational/postgres/models';
import type { TTzEnricherOptions as TPostgresOptions } from '@/relational/postgres/models';
import { SqliteTzEnricher } from '@/relational/sqlite/models';
import type { TTzEnricherOptions as TSqliteOptions } from '@/relational/sqlite/models';
import { pgTable } from 'drizzle-orm/pg-core';
import { sqliteTable } from 'drizzle-orm/sqlite-core';

const column = { columnName: 'x', withTimezone: true };

/** Options the types refuse, as untyped JavaScript or JSON configuration can still give them. */
const refused: Array<[label: string, option: unknown]> = [
  ['{ enable: false }', { enable: false }],
  ['{ enable: true }', { enable: true, ...column }],
  ['columns with no use', column],
  ['a custom prototype', Object.assign(Object.create({ enable: false }), { use: true, ...column })],
  ['a string use', { use: 'false' }],
  ['null', null],
];

const engines = [
  ['PostgresTzEnricher', PostgresTzEnricher],
  ['SqliteTzEnricher', SqliteTzEnricher],
] as const;

describe.each(engines)('%s options', (name, enricher) => {
  const generate = (opts: unknown): string[] =>
    Object.keys(Reflect.apply(enricher.generateColumnDefs, enricher, [opts]));

  test.each(['modified', 'deleted'])('refuses an old or incomplete %s option by name', (option) => {
    for (const [label, value] of refused) {
      const run = () => generate({ [option]: value });

      expect(run, label).toThrow('A toggle must be { use: true } or { use: false }');
      expect(run, label).toThrow(`[${name}] ${option}`);
    }
  });

  test('keeps the defaults when an option is missing or undefined', () => {
    for (const opts of [undefined, {}, { modified: undefined, deleted: undefined }]) {
      expect(generate(opts)).toEqual(['createdAt', 'modifiedAt']);
    }
  });

  test('lets only use decide when an old enable is beside it', () => {
    expect(
      generate({
        modified: { use: false, enable: true },
        deleted: { use: true, enable: false, ...column },
      }),
    ).toEqual(['createdAt', 'deletedAt']);
  });

  test('follows use, with an enable that is only undefined ignored', () => {
    expect(
      generate({ modified: { use: false }, deleted: { use: false, enable: undefined } }),
    ).toEqual(['createdAt']);
    expect(generate({ deleted: { use: true, ...column } })).toEqual([
      'createdAt',
      'modifiedAt',
      'deletedAt',
    ]);
  });
});

test('turns modified on under the column name it is given', () => {
  const modified = { use: true as const, columnName: 'changed_at', withTimezone: true };
  const postgres = pgTable('t', PostgresTzEnricher.generateColumnDefs({ modified }));
  const sqlite = sqliteTable('t', SqliteTzEnricher.generateColumnDefs({ modified }));

  expect(postgres.modifiedAt.name).toBe('changed_at');
  expect(sqlite.modifiedAt.name).toBe('changed_at');
});

describe('the Tz column types follow use', () => {
  type TDeleted = { use: true; columnName: string; withTimezone: boolean };
  type TDefault = 'createdAt' | 'modifiedAt';

  test('on PostgreSQL', () => {
    // Type checks only: the functions are never called.
    const off = () => PostgresTzEnricher.generateColumnDefs({ modified: { use: false } });
    const union = (deleted: TDeleted | { use: false }) =>
      PostgresTzEnricher.generateColumnDefs({ deleted });
    const optional = (opts: { deleted?: TDeleted }) => PostgresTzEnricher.generateColumnDefs(opts);
    const wide = (opts: TPostgresOptions) => PostgresTzEnricher.generateColumnDefs(opts);

    expectTypeOf<keyof ReturnType<typeof off>>().toEqualTypeOf<'createdAt'>();
    expectTypeOf<keyof ReturnType<typeof union>>().toEqualTypeOf<TDefault>();
    expectTypeOf<keyof ReturnType<typeof optional>>().toEqualTypeOf<TDefault>();
    expectTypeOf<keyof ReturnType<typeof wide>>().toEqualTypeOf<TDefault>();
  });

  test('on SQLite', () => {
    // Type checks only: the functions are never called.
    const off = () => SqliteTzEnricher.generateColumnDefs({ modified: { use: false } });
    const union = (deleted: TDeleted | { use: false }) =>
      SqliteTzEnricher.generateColumnDefs({ deleted });
    const optional = (opts: { deleted?: TDeleted }) => SqliteTzEnricher.generateColumnDefs(opts);
    const wide = (opts: TSqliteOptions) => SqliteTzEnricher.generateColumnDefs(opts);

    expectTypeOf<keyof ReturnType<typeof off>>().toEqualTypeOf<'createdAt'>();
    expectTypeOf<keyof ReturnType<typeof union>>().toEqualTypeOf<TDefault>();
    expectTypeOf<keyof ReturnType<typeof optional>>().toEqualTypeOf<TDefault>();
    expectTypeOf<keyof ReturnType<typeof wide>>().toEqualTypeOf<TDefault>();
  });
});

describe('the Tz option types refuse the old shapes', () => {
  test('in a literal, a typed variable and a shared helper', () => {
    const typed = { enable: false as const };
    const both = { use: false as const, enable: true };
    const shared = () => ({ deleted: { use: true as const, enable: true, ...column } });

    // Type checks only: the functions are never called.
    const checks = [
      // @ts-expect-error the old shape: no use, and enable
      (): TPostgresOptions => ({ deleted: { enable: false } }),
      // @ts-expect-error use is required
      (): TPostgresOptions => ({ deleted: column }),
      // @ts-expect-error a typed variable of the old shape: no use, and enable
      (): TPostgresOptions => ({ modified: typed }),
      // @ts-expect-error a typed variable with both keys: enable is refused
      (): TPostgresOptions => ({ modified: both }),
      // @ts-expect-error a shared helper with both keys: enable is refused
      () => PostgresTzEnricher.generateColumnDefs(shared()),
      // @ts-expect-error the old shape: no use, and enable
      (): TSqliteOptions => ({ deleted: { enable: false } }),
      // @ts-expect-error use is required
      (): TSqliteOptions => ({ deleted: { columnName: 'x' } }),
      // @ts-expect-error a typed variable with both keys: enable is refused
      (): TSqliteOptions => ({ modified: both }),
      // @ts-expect-error a shared helper with both keys: enable is refused
      () => SqliteTzEnricher.generateColumnDefs(shared()),
    ];

    expect(checks).toHaveLength(9);
  });
});
