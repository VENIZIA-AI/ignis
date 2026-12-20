import { PostgresFilterBuilder } from '@venizia/ignis-connectors/postgres';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { describe, expect, test } from 'bun:test';
import { integer, pgTable, serial } from 'drizzle-orm/pg-core';

describe('PostgresQueryOperators.FNS - between/notBetween invalid-value errors', () => {
  const table = pgTable('items', {
    id: serial('id').primaryKey(),
    price: integer('price'),
  });

  const filterBuilder = new PostgresFilterBuilder();

  test('between with a single-element array throws an ApplicationError naming [PostgresQueryOperators][BETWEEN]', () => {
    let caught: unknown;

    try {
      filterBuilder.toWhere({
        tableName: 'items',
        schema: table,
        // Deliberately wrong arity to prove the RUNTIME guard fires for a wire caller TypeScript cannot see.
        where: { price: { between: [10] as any } },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApplicationError);
    expect((caught as ApplicationError).message).toMatch(/\[PostgresQueryOperators\]\[BETWEEN\]/);
  });

  test('notBetween with a 3-element array throws an ApplicationError naming [PostgresQueryOperators][NOT_BETWEEN]', () => {
    let caught: unknown;

    try {
      filterBuilder.toWhere({
        tableName: 'items',
        schema: table,
        // Deliberately wrong arity to prove the RUNTIME guard fires for a wire caller TypeScript cannot see.
        where: { price: { notBetween: [10, 20, 30] as any } },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApplicationError);
    expect((caught as ApplicationError).message).toMatch(
      /\[PostgresQueryOperators\]\[NOT_BETWEEN\]/,
    );
  });

  test('a valid [min, max] tuple still builds the condition without throwing', () => {
    expect(() => {
      return filterBuilder.toWhere({
        tableName: 'items',
        schema: table,
        where: { price: { between: [10, 20] } },
      });
    }).not.toThrow();
  });
});
