import { describe, expect, test } from 'bun:test';
import { MeilisearchQueryDialect } from '#src/search/meilisearch/index';
import { TypesenseQueryDialect } from '#src/search/typesense/repositories/dialect/query-dialect';

const typesense = new TypesenseQueryDialect();

const meilisearch = new MeilisearchQueryDialect();

describe('an engine param with no value does not replace a compiled one', () => {
  for (const value of [undefined, null]) {
    test(`Typesense, ${String(value)}`, () => {
      const query = { query: 'x', filterBy: 'price:=1', excludeFields: 'note', prefix: 'true' };
      const engineParams = {
        ['filter_by']: value,
        ['exclude_fields']: value,
        prefix: value,
        q: value,
      };

      expect(typesense.toWireParams({ query: { ...query, engineParams } })).toEqual(
        typesense.toWireParams({ query }),
      );
    });

    test(`Meilisearch, ${String(value)}`, () => {
      const query = { query: 'x', filterBy: 'price = 1', includeFields: 'id' };
      const engineParams = { filter: value, attributesToRetrieve: value, q: value };

      expect(meilisearch.toWireParams({ query: { ...query, engineParams } })).toEqual(
        meilisearch.toWireParams({ query }),
      );
    });
  }

  test('a null for a key nothing compiled is passed on', () => {
    expect(typesense.toWireParams({ query: { engineParams: { custom: null } } })).toEqual({
      custom: null,
    });
  });
});

describe('an undefined tuning value is not given', () => {
  const names = [
    'numTypos',
    'num_typos',
    'dropTokensThreshold',
    'typoTokensThreshold',
    'infix',
    'prioritizeExactMatch',
    'prioritizeTokenPosition',
    'prioritizeNumMatchingFields',
    'textMatchType',
    'rerankHybridMatches',
    'useCache',
    'cacheTTL',
    'maxCandidates',
    'sortBy',
    'sort_by',
  ];
  const query = { query: 'x', sortBy: 'price:asc', numTypos: 1, prefix: false };

  test.each(names)('%s', (name) => {
    expect(
      typesense.toWireParams({ query: { ...query, engineParams: { [name]: undefined } } }),
    ).toStrictEqual(typesense.toWireParams({ query }));
  });

  test.each([null, Number.NaN, 'x', -1])('a given numTypos of %p is refused', (value) => {
    for (const name of ['numTypos', 'num_typos']) {
      expect(() => {
        return typesense.toWireParams({ query: { engineParams: { [name]: value } } });
      }).toThrow(name);
    }
  });
});

describe('sort', () => {
  test('a sort with a trailing comma is refused', () => {
    for (const sortBy of ['price:asc,', 'price:asc, ', 'a:asc,b:desc,']) {
      expect(() => {
        return typesense.toWireParams({ query: { engineParams: { sortBy } } });
      }).toThrow('trailing comma');
    }
  });

  test('an empty order sends no sort', () => {
    expect(
      meilisearch.toWireParams({ query: meilisearch.build({ filter: { order: [] } }) }),
    ).toStrictEqual(meilisearch.toWireParams({ query: meilisearch.build({}) }));
  });

  test('notExists: false means the field exists', () => {
    expect(meilisearch.toWhere({ where: { note: { notExists: false } } })).toBe('note EXISTS');
    expect(meilisearch.toWhere({ where: { note: { notExists: true } } })).toBe('note NOT EXISTS');
  });
});
