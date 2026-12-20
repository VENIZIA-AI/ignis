import { DefaultSearchRepository } from '#src/search/typesense/repositories/index';
import type { ICRUDRepository } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { FakeSearchDataSource, ProductDocument } from './fake-search-connector.ts';

/** `DefaultSearchRepository` must satisfy the neutral `ICRUDRepository` contract - a verb-parity break with the base `AbstractRepository` fails to compile, not at runtime. */
interface IProductDocument {
  id: string;
  title: string;
  secret?: string;
}

const assertDefaultSearchSatisfiesICRUDRepository = (
  repo: DefaultSearchRepository<IProductDocument>,
): ICRUDRepository<IProductDocument> => {
  return repo;
};

describe('DefaultSearchRepository satisfies ICRUDRepository (type-level, compile-time only)', () => {
  test('assignment compiles - see assertDefaultSearchSatisfiesICRUDRepository above', () => {
    const dataSource = new FakeSearchDataSource({ name: 'icrud-conformance-ds', config: {} });
    const repo = new DefaultSearchRepository<IProductDocument>(dataSource, {
      entityClass: ProductDocument,
    });

    expect(assertDefaultSearchSatisfiesICRUDRepository(repo)).toBe(repo);
  });
});
