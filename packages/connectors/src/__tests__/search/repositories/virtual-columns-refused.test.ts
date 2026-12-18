import { describe, expect, test } from 'bun:test';
import { model, repository } from '@venizia/ignis-kernel';
import { SearchCollectionFactory, field } from '#src/search/core/models/index';
import { BaseSearchEntity } from '#src/search/core/models/index';
import { ReadableSearchRepository } from '#src/search/typesense/repositories/index';
import { FakeSearchDataSource } from './fake-search-connector.ts';

@model({
  type: 'entity',
  name: 'virtual_documents',
  settings: {
    properties: {
      virtual: {
        x: {
          sql: () => {
            return 1;
          },
          type: 'text',
        },
      },
    },
  },
})
class VirtualDocument extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'virtual_documents',
    fields: [field.string('title')],
  });
}

@repository({ model: VirtualDocument, dataSource: FakeSearchDataSource })
class BoundVirtualRepository extends ReadableSearchRepository<object> {}

describe('a search model that declares virtual columns', () => {
  test('is refused when the repository is bound by @repository, with no entityClass', () => {
    const dataSource = new FakeSearchDataSource({ name: 'virtual-bound-ds', config: {} });

    expect(() => {
      return new BoundVirtualRepository(dataSource);
    }).toThrow('declares virtual columns, which only a relational model reads');
  });

  test('is refused when its repository is made', () => {
    const dataSource = new FakeSearchDataSource({ name: 'virtual-ds', config: {} });

    const make = () => {
      return new ReadableSearchRepository(dataSource, { entityClass: VirtualDocument });
    };

    expect(make).toThrow('declares virtual columns, which only a relational model reads');
  });
});
