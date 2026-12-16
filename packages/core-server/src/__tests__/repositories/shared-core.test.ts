import { describe, expect, test } from 'bun:test';
import { ApplicationError } from '@venizia/ignis-helpers/core';

import { AbstractRepository } from '@venizia/ignis-kernel';
import type { TCount, TFilter } from '@venizia/ignis-kernel';
import { DataRangeUtility, RepositoryErrorCodes } from '@venizia/ignis-kernel';
import { ReadableRelationalRepository } from '@venizia/ignis-connectors/relational';
import { ReadableSearchRepository } from '@venizia/ignis-connectors/search';

import { FakeSearchDataSource, ProductDocument } from './fake-search-connector';

/**
 * Every engine-touching seam of `find()` is stubbed out, so the real range-building tail runs
 * without a database or an engine binding.
 */
class StubbedRelationalRepository extends ReadableRelationalRepository {
  rows: Array<Record<string, unknown>> = [];
  total = 0;

  override applyDefaultFilter<DataObject = unknown>(opts: {
    userFilter?: TFilter<DataObject>;
  }): TFilter<DataObject> {
    return opts.userFilter ?? {};
  }

  override getDefaultLimit(): number | undefined {
    return undefined;
  }

  protected override validateLockOptions(): void {}

  protected override async findWithCoreAPI<R = unknown>(): Promise<Array<R>> {
    return this.rows as Array<R>;
  }

  override async count(): Promise<TCount> {
    return { count: this.total };
  }
}

describe('shared AbstractRepository core helpers', () => {
  describe('denyOperation', () => {
    test('is owned by AbstractRepository - no readable family redeclares it', () => {
      expect(
        Object.getOwnPropertyDescriptor(AbstractRepository.prototype, 'denyOperation'),
      ).toBeDefined();
      expect(
        Object.getOwnPropertyDescriptor(ReadableRelationalRepository.prototype, 'denyOperation'),
      ).toBeUndefined();
      expect(
        Object.getOwnPropertyDescriptor(ReadableSearchRepository.prototype, 'denyOperation'),
      ).toBeUndefined();
    });

    test('both readable families throw the identical deny message', () => {
      const relationalRepository = new StubbedRelationalRepository();
      const searchRepository = new ReadableSearchRepository(
        new FakeSearchDataSource({ name: 'deny-search-ds', config: {} }),
        { entityClass: ProductDocument },
      );

      const expectedMessage = '[create] Repository operation is NOT ALLOWED | scope: READ_ONLY';

      expect(() => {
        return relationalRepository.create({ data: {} });
      }).toThrow(expectedMessage);
      expect(() => {
        return searchRepository.create({ data: {} });
      }).toThrow(expectedMessage);
    });

    test('the denial carries a machine-readable messageCode, identical for both families', () => {
      const relationalRepository = new StubbedRelationalRepository();
      const searchRepository = new ReadableSearchRepository(
        new FakeSearchDataSource({ name: 'deny-code-search-ds', config: {} }),
        { entityClass: ProductDocument },
      );

      // Returns undefined when the call did NOT throw - the expectation below fails on that just as
      // loudly as on a wrong code, so no raw `new Error` guard is needed.
      const denialCodeOf = (repository: { create(opts: { data: {} }): unknown }) => {
        try {
          repository.create({ data: {} });

          return undefined;
        } catch (error) {
          return ApplicationError.isApplicationError(error) ? error.normalized.code : undefined;
        }
      };

      const denialCodes = [relationalRepository, searchRepository].map((repository) => {
        return denialCodeOf(repository);
      });

      // The literal is the contract - clients branch on the code, never on the message text.
      // Changing this string breaks every caller that maps it.
      expect(denialCodes).toEqual([
        'core.repository.operation_not_allowed',
        'core.repository.operation_not_allowed',
      ]);
      expect(RepositoryErrorCodes.OPERATION_NOT_ALLOWED).toBe(
        'core.repository.operation_not_allowed',
      );
    });
  });

  describe('DataRangeUtility.buildDataRange', () => {
    test('follows the HTTP Content-Range convention (inclusive end index)', () => {
      expect(DataRangeUtility.buildDataRange({ skip: 20, dataLength: 2, total: 100 })).toEqual({
        start: 20,
        end: 21,
        total: 100,
      });
      expect(DataRangeUtility.buildDataRange({ offset: 5, dataLength: 3, total: 9 })).toEqual({
        start: 5,
        end: 7,
        total: 9,
      });
      expect(DataRangeUtility.buildDataRange({ dataLength: 0, total: 0 })).toEqual({
        start: 0,
        end: 0,
        total: 0,
      });
    });

    test('skip wins over offset', () => {
      expect(
        DataRangeUtility.buildDataRange({ skip: 10, offset: 3, dataLength: 1, total: 50 }),
      ).toEqual({
        start: 10,
        end: 10,
        total: 50,
      });
    });

    test('the relational readable builds its range through the shared helper', async () => {
      const repository = new StubbedRelationalRepository();
      repository.rows = [{ id: 21 }, { id: 22 }];
      repository.total = 100;

      const result = await repository.find({
        filter: { skip: 20, limit: 2 },
        options: { shouldQueryRange: true },
      });

      expect(result.range).toEqual(
        DataRangeUtility.buildDataRange({ skip: 20, dataLength: 2, total: 100 }),
      );
    });

    test('the search readable builds its range through the shared helper', async () => {
      const dataSource = new FakeSearchDataSource({ name: 'range-search-ds', config: {} });
      const repository = new ReadableSearchRepository(dataSource, { entityClass: ProductDocument });

      dataSource.fakeConnector.searchResponse = {
        found: 100,
        isFoundExact: true,
        hits: [{ document: { id: '21' } }, { document: { id: '22' } }],
      };

      const result = await repository.find({
        filter: { skip: 20, limit: 2 },
        options: { shouldQueryRange: true },
      });

      expect(result.range).toEqual(
        DataRangeUtility.buildDataRange({ skip: 20, dataLength: 2, total: 100 }),
      );
    });
  });
});
