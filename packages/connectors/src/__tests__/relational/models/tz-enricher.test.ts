import { describe, expect, test } from 'bun:test';
import { PostgresTzEnricher } from '@/relational/postgres/models';
import type { TTzEnricherOptions as TPostgresOptions } from '@/relational/postgres/models';
import { SqliteTzEnricher } from '@/relational/sqlite/models';
import type { TTzEnricherOptions as TSqliteOptions } from '@/relational/sqlite/models';

const column = { columnName: 'x', withTimezone: true };

/** Options the types refuse, as untyped JavaScript or JSON configuration can still give them. */
const refused: Array<[label: string, option: unknown]> = [
  ['{ enable: false }', { enable: false }],
  ['{ enable: true }', { enable: true, ...column }],
  ['columns with no use', column],
  ['a custom prototype', Object.assign(Object.create({ enable: false }), { use: true, ...column })],
  ['an inherited use', Object.create({ use: false })],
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

describe('the Tz option types refuse the old shapes', () => {
  test('in a literal, a typed variable and a shared helper', () => {
    const typed = { enable: false as const };
    const both = { use: false as const, enable: true };
    const shared = () => ({ deleted: { enable: true, ...column } });

    // Type checks only: the functions are never called.
    const checks = [
      // @ts-expect-error enable is no longer an option
      (): TPostgresOptions => ({ deleted: { enable: false } }),
      // @ts-expect-error use is required
      (): TPostgresOptions => ({ deleted: column }),
      // @ts-expect-error a typed variable with the old key
      (): TPostgresOptions => ({ modified: typed }),
      // @ts-expect-error both keys
      (): TPostgresOptions => ({ modified: both }),
      // @ts-expect-error a shared helper with the old key
      () => PostgresTzEnricher.generateColumnDefs(shared()),
      // @ts-expect-error enable is no longer an option
      (): TSqliteOptions => ({ deleted: { enable: false } }),
      // @ts-expect-error use is required
      (): TSqliteOptions => ({ deleted: { columnName: 'x' } }),
      // @ts-expect-error both keys
      (): TSqliteOptions => ({ modified: both }),
      // @ts-expect-error a shared helper with the old key
      () => SqliteTzEnricher.generateColumnDefs(shared()),
    ];

    expect(checks).toHaveLength(9);
  });
});
