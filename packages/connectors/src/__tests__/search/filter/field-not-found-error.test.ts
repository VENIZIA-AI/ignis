import { MeilisearchQueryDialect } from '#src/search/meilisearch/repositories/dialect/query-dialect';
import { TypesenseQueryDialect } from '#src/search/typesense/repositories/dialect/query-dialect';
import { describe, expect, test } from 'bun:test';

/**
 * `fieldNotFoundError` is what a request guard throws for a hidden field, so it must read as the query's own refusal of a field
 * the collection does not declare - on the same path (`where` or `order`).
 */

const FIELDS = new Set(['title']);

const messageOf = (task: () => unknown): string => {
  try {
    task();
  } catch (error) {
    return (error as Error).message;
  }

  throw new Error('expected a refusal');
};

describe('Typesense', () => {
  const dialect = new TypesenseQueryDialect();

  test('a where field reads as the undeclared where field does', () => {
    const own = messageOf(() => {
      return dialect.compileWhere({ where: { nope: 'x' }, capabilities: { fields: FIELDS } });
    });

    expect(dialect.fieldNotFoundError({ clause: 'where', field: 'nope' }).message).toBe(own);
  });

  test('an order field reads as the undeclared order field does', () => {
    const own = messageOf(() => {
      return dialect.build({ filter: { order: ['nope ASC'] }, capabilities: { fields: FIELDS } });
    });

    expect(dialect.fieldNotFoundError({ clause: 'order', field: 'nope' }).message).toBe(own);
  });
});

describe('Meilisearch', () => {
  const dialect = new MeilisearchQueryDialect();

  test('a where field reads as the undeclared where field does', () => {
    const own = messageOf(() => {
      return dialect.compileWhere({ where: { nope: 'x' }, capabilities: { fields: FIELDS } });
    });

    expect(dialect.fieldNotFoundError({ clause: 'where', field: 'nope' }).message).toBe(own);
  });

  test('a dotted where field reads as the JSON-path refusal the query gives first', () => {
    const own = messageOf(() => {
      return dialect.compileWhere({ where: { 'meta.pin': 'x' }, capabilities: { fields: FIELDS } });
    });

    expect(dialect.fieldNotFoundError({ clause: 'where', field: 'meta.pin' }).message).toBe(own);
  });

  test('an order field reads as the undeclared order field does', () => {
    const own = messageOf(() => {
      return dialect.build({ filter: { order: ['nope ASC'] }, capabilities: { fields: FIELDS } });
    });

    expect(dialect.fieldNotFoundError({ clause: 'order', field: 'nope' }).message).toBe(own);
  });

  test('an order with no declared fields to check against is left to the engine', () => {
    expect(dialect.build({ filter: { order: ['nope ASC'] } }).sortBy).toBe('nope:asc');
  });
});
