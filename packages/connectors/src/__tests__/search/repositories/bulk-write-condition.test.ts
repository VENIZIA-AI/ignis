// Must precede the repository import below: avoids a circular-import TDZ error.
import '@venizia/ignis-kernel';

import { describe, expect, test } from 'bun:test';
import type { TWhere } from '@venizia/ignis-kernel';
import { model } from '@venizia/ignis-kernel';
import { BaseSearchEntity, field, SearchCollectionFactory } from '#src/search/core/models/index';
import { DefaultSearchRepository } from '#src/search/typesense/repositories/index';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import { FakeSearchDataSource } from './fake-search-connector.ts';

/** `updateBy` and `deleteBy` need a condition of the caller's own, or `options.force`. */
@model({
  type: 'entity',
  name: 'bulk_condition_documents',
  settings: { query: { filter: { where: { isActive: true } } } },
})
class BulkDocument extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'bulk_condition_documents',
    fields: [field.string('title', { searchable: true }), field.boolean('isActive')],
  });
}

/** Adds a condition of its own to every filter. */
class NarrowedRepository extends DefaultSearchRepository {
  protected override compileEffectiveWhere(opts: { where?: TWhere; defaultWhere?: TWhere }) {
    const own = this.queryDialect.compileWhere({ where: { title: 'a' } });

    return this.queryDialect.conjoin({ clauses: [own, super.compileEffectiveWhere(opts)] });
  }
}

let sequence = 0;

const build = (opts: { isNarrowed?: boolean } = {}) => {
  sequence += 1;
  const dataSource = new FakeSearchDataSource({ name: `bulk-condition-${sequence}`, config: {} });
  const Repository = opts.isNarrowed ? NarrowedRepository : DefaultSearchRepository;
  const repository = new Repository(dataSource, { entityClass: BulkDocument });

  return { connector: dataSource.fakeConnector, repository };
};

describe('bulk update and delete need a condition or force', () => {
  const empty: Array<[string, TWhere]> = [
    ['an empty object', {}],
    ['an empty and', { and: [] }],
    ['an undefined value', { title: undefined }],
  ];

  for (const isNarrowed of [false, true]) {
    const scope = isNarrowed ? 'a repository that adds a condition' : 'a repository';

    test.each(empty)(`${scope} refuses %s`, async (_label, where) => {
      const { repository, connector } = build({ isNarrowed });

      const update = await captureRejection(() => {
        return repository.updateBy({ data: { title: 'b' }, where });
      });
      const removal = await captureRejection(() => {
        return repository.deleteBy({ where });
      });

      expect(String(update)).toContain('DENY');
      expect(String(removal)).toContain('DENY');

      expect(connector.updateByFilterCalls).toEqual([]);
      expect(connector.deleteByFilterCalls).toEqual([]);
      expect(connector.deleteAllDocumentsCalls).toEqual([]);
    });
  }

  test('with force the default filter still applies', async () => {
    const { repository, connector } = build();

    await repository.updateBy({ data: { title: 'b' }, where: {}, options: { force: true } });
    await repository.deleteBy({ where: {}, options: { force: true } });

    expect(
      connector.updateByFilterCalls.map((call) => {
        return call.filterBy;
      }),
    ).toEqual(['isActive:=true']);
    expect(
      connector.deleteByFilterCalls.map((call) => {
        return call.filterBy;
      }),
    ).toEqual(['isActive:=true']);
    expect(connector.deleteAllDocumentsCalls).toEqual([]);
  });

  test('a condition that matches nothing writes nothing', async () => {
    const { repository, connector } = build();

    await repository.deleteBy({ where: { or: [] } });

    expect(connector.deleteByFilterCalls).toEqual([]);
    expect(connector.deleteAllDocumentsCalls).toEqual([]);
  });
});
