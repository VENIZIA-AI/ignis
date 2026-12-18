import { PostgresIdEnricher } from '#src/relational/postgres/models/enrichers/id.enricher';
import { describe, expect, test } from 'bun:test';
import { getTableColumns } from 'drizzle-orm';
import { pgTable } from 'drizzle-orm/pg-core';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('PostgresIdEnricher.generateColumnDefs - string ids', () => {
  test('default to a time-ordered UUID v7, so later rows sort after earlier ones', () => {
    const table = pgTable(
      'id_enricher_default',
      PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    );

    const first = table.id.defaultFn?.();
    const second = table.id.defaultFn?.();

    expect(first).toMatch(UUID_V7);
    expect(String(second) > String(first)).toBe(true);
  });

  test('a caller-supplied generator still wins', () => {
    const table = pgTable(
      'id_enricher_custom',
      PostgresIdEnricher.generateColumnDefs({
        id: {
          dataType: 'string',
          generator: () => {
            return 'custom-id';
          },
        },
      }),
    );

    expect(table.id.defaultFn?.()).toBe('custom-id');
  });
});

describe('PostgresIdEnricher.generateColumnDefs - the id column name', () => {
  test('no option renames the column: an untyped columnName is a type error and changes nothing', () => {
    const table = pgTable('id_enricher_name', {
      ...PostgresIdEnricher.generateColumnDefs({
        // @ts-expect-error: the id column is always `id`
        id: { dataType: 'string', columnName: 'user_id' },
      }),
    });

    expect(table.id.name).toBe('id');
  });

  test('a variable that still holds the key is a type error for every data type, and the columns stay', () => {
    const text: { id: { dataType: 'string'; columnName: string } } = {
      id: { dataType: 'string', columnName: 'user_id' },
    };
    const number: { id: { dataType: 'number'; columnName: string } } = {
      id: { dataType: 'number', columnName: 'user_id' },
    };
    const big: { id: { dataType: 'big-number'; numberMode: 'number'; columnName: string } } = {
      id: { dataType: 'big-number', numberMode: 'number', columnName: 'user_id' },
    };
    const pairs = [
      [
        // @ts-expect-error: the key is not an option
        PostgresIdEnricher.generateColumnDefs(text),
        PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
      ],
      [
        // @ts-expect-error: the key is not an option
        PostgresIdEnricher.generateColumnDefs(number),
        PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'number' } }),
      ],
      [
        // @ts-expect-error: the key is not an option
        PostgresIdEnricher.generateColumnDefs(big),
        PostgresIdEnricher.generateColumnDefs({
          id: { dataType: 'big-number', numberMode: 'number' },
        }),
      ],
    ];

    const indexedPairs = pairs.entries();

    for (const [index, pair] of indexedPairs) {
      const [kept, plain] = pair.map((columns, side) => {
        const { id } = getTableColumns(
          pgTable(`id_enricher_kept_${index}_${side}`, { ...columns }),
        );

        return [
          id.name,
          id.getSQLType(),
          id.primary,
          id.notNull,
          id.hasDefault,
          id.generatedIdentity?.type,
        ];
      });

      expect(plain[0]).toBe('id');
      expect(kept).toEqual(plain);
    }
  });
});
