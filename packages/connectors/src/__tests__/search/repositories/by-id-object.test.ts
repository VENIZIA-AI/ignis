import { DefaultSearchRepository } from '#src/search/typesense/repositories/index';
import type { IdType } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import { FakeSearchDataSource, ProductDocument } from './fake-search-connector.ts';

interface IProductDocument {
  id: string;
  title: string;
}

describe('search findById with an undefined id', () => {
  test('finds nothing and runs no query', async () => {
    const dataSource = new FakeSearchDataSource({ name: 'by-id-undefined-ds', config: {} });
    // A document the unfiltered read would hand back.
    dataSource.fakeConnector.searchResponse = {
      found: 1,
      isFoundExact: true,
      hits: [{ document: { id: 'victim', title: 'x' } }],
    };
    const repository = new DefaultSearchRepository<IProductDocument>(dataSource, {
      entityClass: ProductDocument,
    });
    const missing: IdType = [][0]!;

    const found = await repository.findById({ id: missing });

    expect(found).toBeNull();
    expect(dataSource.fakeConnector.searchCalls).toEqual([]);
  });
});

describe('search by-id methods refuse an object or an array as the id', () => {
  test('nothing reaches the engine', async () => {
    const dataSource = new FakeSearchDataSource({ name: 'by-id-object-ds', config: {} });
    const repository = new DefaultSearchRepository<IProductDocument>(dataSource, {
      entityClass: ProductDocument,
    });
    const forged: IdType[] = [JSON.parse('{"inq":["1","2"]}'), JSON.parse('["1"]')];
    const refused = {
      statusCode: 400,
      normalized: expect.objectContaining({ code: 'core.repository.id.validate.not_scalar' }),
      message: expect.stringContaining('id must be'),
    };

    for (const id of forged) {
      const operations = [
        () => {
          return repository.findById({ id });
        },
        () => {
          return repository.updateById({ id, data: { title: 'x' } });
        },
        () => {
          return repository.deleteById({ id });
        },
      ];

      for (const operation of operations) {
        const error = await captureRejection(operation);
        expect(error).toMatchObject(refused);
      }
    }

    expect(dataSource.fakeConnector.searchCalls).toEqual([]);
  });
});
