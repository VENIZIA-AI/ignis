// Must precede the controllers/factory import below: avoids a circular-import TDZ error.
import '@venizia/ignis-kernel';

import { describe, expect, test } from 'bun:test';

import type { TWhere } from '@venizia/ignis-kernel';
import {
  controller as controllerDecorator,
  model,
  repository,
  ScopeFilters,
} from '@venizia/ignis-kernel';
import { SearchControllerFactory } from '#src/search/core/controllers/factory';
import { BaseSearchEntity, field, SearchCollectionFactory } from '#src/search/core/models/index';
import { DefaultSearchRepository } from '#src/search/core/repositories/index';
import { MeilisearchDataSource } from '#src/search/meilisearch/index';
import { MeilisearchConnector } from '#src/search/meilisearch/connector/index';
import { FakeMeilisearchClient } from '../../meilisearch/connector/fake-client.ts';
import { FakeSearchDataSource } from '../repositories/fake-search-connector.ts';
import { DurationUnits } from '@venizia/ignis-helpers/common';

/** A search controller's `scope` is applied only when it is a usable `where`; any other value refuses the request. */
@model({ type: 'entity', name: 'scope_usable_documents' })
class ScopeUsableDocument extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'scope_usable_documents',
    fields: [
      field.string('title', { searchable: true }),
      field.string('status', { optional: true }),
    ],
  });
}

class ScopeUsableTypesenseSource extends FakeSearchDataSource {}

@repository({ model: ScopeUsableDocument, dataSource: ScopeUsableTypesenseSource })
class ScopeUsableTypesenseRepository extends DefaultSearchRepository {}

class ScopeUsableMeilisearchSource extends MeilisearchDataSource {}

@repository({ model: ScopeUsableDocument, dataSource: ScopeUsableMeilisearchSource })
class ScopeUsableMeilisearchRepository extends DefaultSearchRepository {}

type TScope = TWhere | typeof ScopeFilters.UNRESTRICTED;

let sequence = 0;

const buildTypesense = async () => {
  sequence += 1;
  const dataSource = new ScopeUsableTypesenseSource({
    name: `scope-usable-typesense-${sequence}`,
    config: {},
  });

  return {
    repositoryClass: ScopeUsableTypesenseRepository,
    instance: new ScopeUsableTypesenseRepository(dataSource),
    calls: () => {
      return dataSource.fakeConnector.searchCalls.map((call) => {
        return call.params;
      });
    },
  };
};

const buildMeilisearch = async () => {
  sequence += 1;
  const client = new FakeMeilisearchClient();
  const connector = new MeilisearchConnector({
    name: `scope-usable-meilisearch-${sequence}`,
    host: 'http://localhost:7700',
    taskInterval: { value: 1, unit: DurationUnits.MILLISECOND },
    client,
  });
  await connector.collection.ensure({
    schema: { uid: 'scope_usable_documents', primaryKey: 'id', settings: {} },
  });
  const dataSource = new ScopeUsableMeilisearchSource({
    name: `scope-usable-meilisearch-${sequence}`,
    config: { host: 'http://localhost:7700' },
    connector,
  });
  await dataSource.configure();

  return {
    repositoryClass: ScopeUsableMeilisearchRepository,
    instance: new ScopeUsableMeilisearchRepository(dataSource),
    calls: () => {
      return client.searchCalls.map((call) => {
        return call.params;
      });
    },
  };
};

const searchWith = async (opts: { build: typeof buildTypesense; scope: TScope }) => {
  const engine = await opts.build();
  const Built = SearchControllerFactory.build({
    repository: engine.repositoryClass,
    routes: { search: { use: true } },
    authenticate: { skip: true },
    scope: () => {
      return opts.scope;
    },
  });

  @controllerDecorator({ path: `/scope-usable-${sequence}` })
  class Controller extends Built {}

  const controller = new Controller(engine.instance);
  await controller.configure();
  const router = controller.getRouter();
  router.onError((error, context) => {
    return context.json(
      { error: error.message },
      'statusCode' in error && error.statusCode === 403 ? 403 : 500,
    );
  });

  const response = await router.request('/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mode: 'keyword', query: 'lamp', queryBy: ['title'] }),
  });

  return { status: response.status, calls: engine.calls() };
};

/** A few values that are not a usable `where`. */
const REFUSED: Array<[string, TScope]> = [
  ['an empty object', {}],
  ['a key that is undefined', { status: undefined }],
  ['an empty and', { and: [] }],
];

for (const [name, build] of [
  ['Typesense', buildTypesense],
  ['Meilisearch', buildMeilisearch],
] as const) {
  describe(`${name}: the scope of a search controller`, () => {
    for (const [label, scope] of REFUSED) {
      test(`${label} answers 403 and nothing is sent to the engine`, async () => {
        const result = await searchWith({ build, scope });

        expect(result.status).toBe(403);
        expect(result.calls).toHaveLength(0);
      });
    }

    test('a usable where filters the search', async () => {
      const result = await searchWith({ build, scope: { status: 'active' } });

      expect(result.status).toBe(200);
      expect(result.calls).toHaveLength(1);
      expect(JSON.stringify(result.calls[0])).toContain('active');
    });

    test('UNRESTRICTED searches with no scope', async () => {
      const result = await searchWith({ build, scope: ScopeFilters.UNRESTRICTED });

      expect(result.status).toBe(200);
      expect(result.calls).toHaveLength(1);
      expect(JSON.stringify(result.calls[0])).not.toContain('active');
    });
  });
}
