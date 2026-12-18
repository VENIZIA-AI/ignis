// What `search()` takes as its filter. The typecheck is the test of the types.
import type { DefaultSearchRepository, TSearchInput } from '#src/search/core/index';
import { describe, expect, test } from 'bun:test';

declare const repository: Pick<DefaultSearchRepository, 'search'>;

const searches = async () => {
  await repository.search({
    mode: 'keyword',
    query: 'x',
    queryBy: ['title'],
    filter: { fields: ['title'] },
  });
  await repository.search({
    mode: 'keyword',
    query: 'x',
    queryBy: ['title'],
    filter: { fields: { title: true } },
  });
  await repository.search({
    mode: 'keyword',
    query: 'x',
    queryBy: ['title'],
    // @ts-expect-error `fields` is not a number
    filter: { fields: 123 },
  });
  await repository.search({
    mode: 'keyword',
    query: 'x',
    queryBy: ['title'],
    // @ts-expect-error a field is selected with a boolean
    filter: { fields: { title: 'yes' } },
  });
};

/** A search input built by hand takes plain field names. */
const handBuilt: TSearchInput = { mode: 'keyword', query: 'x', filter: { fields: ['title'] } };

describe('the search filter types', () => {
  test('are checked by the typecheck', () => {
    expect([searches, handBuilt.mode]).toHaveLength(2);
  });
});
