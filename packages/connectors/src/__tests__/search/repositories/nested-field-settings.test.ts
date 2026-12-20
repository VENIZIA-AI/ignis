// Must precede the repository import below: avoids a circular-import TDZ error.
import '@venizia/ignis-kernel';

import { BaseSearchEntity, field, SearchCollectionFactory } from '#src/search/core/models/index';
import { DefaultSearchRepository } from '#src/search/typesense/repositories/index';
import { model } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import { FakeSearchDataSource } from './fake-search-connector.ts';

/** A `properties.hidden` name may be a nested path: field lists and results follow it. */
@model({
  type: 'entity',
  name: 'nested_setting_documents',
  settings: { properties: { hidden: ['meta.internal'] } },
})
class NestedDocument extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'nested_setting_documents',
    fields: [field.string('title', { searchable: true })],
  });
}

let sequence = 0;

const build = () => {
  sequence += 1;
  const dataSource = new FakeSearchDataSource({ name: `nested-setting-${sequence}`, config: {} });
  const repository = new DefaultSearchRepository(dataSource, { entityClass: NestedDocument });

  return { connector: dataSource.fakeConnector, repository };
};

const stored = () => {
  return {
    id: '1',
    meta: { internal: 'x1', label: 'a' },
    'meta.internal': 'x1',
    'meta.internal.code': 'x1',
  };
};

const returned = { id: '1', meta: { label: 'a' } };

const hit = () => {
  return {
    document: stored(),
    highlight: { meta: { internal: 'x1', label: 'a' } },
    highlights: [{ field: 'meta.internal' }, { field: 'meta' }, { field: 'title' }],
  };
};

const shapedHit = {
  document: returned,
  highlight: { meta: { label: 'a' } },
  highlights: [{ field: 'title' }],
};

describe('search field lists follow the request field rule', () => {
  const params = [
    'queryBy',
    'facetBy',
    'groupBy',
    'highlightFields',
    'highlightFullFields',
  ] as const;

  test.each(params)('%s refuses the name, a child and a parent', async (param) => {
    for (const name of ['meta.internal', 'meta.internal.code', 'meta']) {
      const { repository, connector } = build();

      const error = await captureRejection(() => {
        return repository.search({
          mode: 'keyword',
          query: 'x',
          queryBy: ['title'],
          [param]: [name],
        });
      });

      expect(String(error)).toContain('hidden field');
      expect(connector.searchCalls).toHaveLength(0);
    }
  });

  test('a sibling path is accepted', async () => {
    const { repository, connector } = build();

    await repository.search({
      mode: 'keyword',
      query: 'x',
      queryBy: ['title'],
      facetBy: ['meta.label', 'metadata'],
    });

    expect(connector.searchCalls).toHaveLength(1);
  });
});

describe('nested field settings apply to returned documents', () => {
  test('search hits and grouped hits, without changing what the engine answered', async () => {
    const { repository, connector } = build();
    const answered = hit();
    connector.searchResponse = {
      found: 1,
      isFoundExact: true,
      hits: [answered],
      groupedHits: [{ found: 1, hits: [hit()] }, 'not a group'],
    };

    const result = await repository.search({ mode: 'keyword', query: 'x', queryBy: ['title'] });

    expect<unknown>(result.hits).toEqual([shapedHit]);
    expect<unknown>(result.groupedHits).toEqual([{ found: 1, hits: [shapedHit] }, 'not a group']);
    expect(answered).toEqual(hit());
  });

  test('findById and a write response', async () => {
    const { repository, connector } = build();
    connector.searchResponse = { found: 1, isFoundExact: true, hits: [{ document: stored() }] };

    const result2 = await repository.findById({ id: '1' });
    expect<unknown>(result2).toEqual(returned);
    const result3 = await repository.create({ data: stored() });
    expect<unknown>(result3.data).toEqual(returned);
  });

  test('a value with toJSON is converted once, with its key, and a Date is kept', async () => {
    const { repository } = build();
    const converted = {
      internal: 'x1',
      label: 'once',
      toJSON: () => {
        return { label: 'twice' };
      },
    };
    const keys: string[] = [];
    const at = new Date(0);
    const meta = [
      {
        toJSON: (key: string) => {
          keys.push(key);

          return converted;
        },
      },
      at,
    ];

    const result = await repository.createAll({ data: [{ id: '1', meta }] });

    expect(keys).toEqual(['0']);
    expect(JSON.parse(JSON.stringify(result.data))).toEqual([
      { id: '1', meta: [{ label: 'once' }, at.toISOString()] },
    ]);
    expect(typeof converted.toJSON).toBe('function');
  });

  test('a toJSON that returns a new instance each time ends', async () => {
    class Endless {
      internal = 'x1';
      toJSON(): Endless {
        return new Endless();
      }
    }
    const { repository } = build();

    const result = await repository.createAll({ data: [{ id: '1', meta: new Endless() }] });

    expect(JSON.parse(JSON.stringify(result.data))).toEqual([{ id: '1', meta: {} }]);
  });
});
