// Must precede the controllers/factory import below: avoids a circular-import TDZ error (BaseRESTController not yet defined when health-check's controller extends it).
import '@venizia/ignis-kernel';

import { describe, expect, test } from 'bun:test';

import { repository, controller as controllerDecorator } from '@venizia/ignis-kernel';
import { SearchControllerFactory } from '#src/search/core/controllers/factory';
import { DefaultSearchRepository } from '#src/search/typesense/repositories/index';
import { SearchModes } from '#src/search/core/repositories/common/index';
import { HTTP } from '@venizia/ignis-helpers/common';

import {
  FakeSearchDataSource,
  ProductDocument,
  type TProductDocument,
} from '../repositories/fake-search-connector.ts';

// Own datasource class: the model registry is a process-wide singleton keyed by class name.
// `FakeSearchEngineHelper.multiSearch()` returns `Promise<never>`, which no subclass override can widen, so it is patched onto the fake instance directly.
class SearchFactoryDataSource extends FakeSearchDataSource {
  multiSearchCalls: Array<{ searches: unknown[]; union?: boolean; commonParams?: unknown }> = [];
  multiSearchResponse: unknown = { results: [{ found: 2, isFoundExact: true, hits: [] }] };

  constructor(opts: { name: string; config?: {}; autoProvision?: boolean }) {
    super(opts);

    (this.fakeConnector as any).multiSearch = async (searchOpts: {
      searches: unknown[];
      union?: boolean;
      commonParams?: unknown;
    }) => {
      this.multiSearchCalls.push(searchOpts);

      return this.multiSearchResponse;
    };
  }
}

// Distinctly named because MetadataRegistry keys repository bindings by class name and the CRUD-factory wiring test loaded in the same process already uses `ProductSearchRepository`.
@repository({ model: ProductDocument, dataSource: SearchFactoryDataSource })
class SearchFactoryProductRepository extends DefaultSearchRepository<TProductDocument> {}

/** Minimal `TRouteContext`-shaped fake: records the JSON body/status the handler responds with. */
const fakeContext = <TInput>(input: TInput, requestHeaders: Record<string, string> = {}) => {
  let jsonBody: unknown;
  let jsonStatus: number | undefined;
  const responseHeaders: Record<string, string> = {};

  const context = {
    req: {
      valid: () => {
        return input;
      },
      header: (name: string) => {
        return requestHeaders[name.toLowerCase()];
      },
    },
    header: (name: string, value: string) => {
      responseHeaders[name.toLowerCase()] = value;
    },
    json: (body: unknown, status?: number) => {
      jsonBody = body;
      jsonStatus = status;

      return body;
    },
  };

  return {
    context: context as any,
    responseHeaders,
    getJSONBody: () => {
      return jsonBody;
    },
    getJSONStatus: () => {
      return jsonStatus;
    },
  };
};

describe('SearchControllerFactory.build', () => {
  test('registers exactly the search + multiSearch POST routes', async () => {
    const dataSource = new SearchFactoryDataSource({ name: 'factory-test-ds-1', config: {} });
    const repositoryInstance = new SearchFactoryProductRepository(dataSource);

    const BuiltProductSearchController = SearchControllerFactory.build({
      repository: SearchFactoryProductRepository,
      routes: { search: { use: true }, multiSearch: { use: true } },
      authenticate: { skip: true },
    });

    @controllerDecorator({ path: '/products' })
    class ProductSearchController extends BuiltProductSearchController {}

    const controller = new ProductSearchController(repositoryInstance);
    await controller.configure();

    // OpenAPIHono.openapi() registers more than one internal `.routes` entry per call (pre-existing Hono behavior), so route counts dedupe via Set.
    const distinctRoutes = new Set(
      controller.router.routes.map((route) => {
        return `${route.method} ${route.path}`;
      }),
    );
    expect(distinctRoutes.size).toBe(2);
    expect(distinctRoutes).toContain('POST /search');
    expect(distinctRoutes).toContain('POST /multi-search');
  });

  test('a route that is not listed is not registered', async () => {
    const dataSource = new SearchFactoryDataSource({ name: 'factory-test-ds-2', config: {} });
    const repositoryInstance = new SearchFactoryProductRepository(dataSource);

    const BuiltSearchOnlyController = SearchControllerFactory.build({
      repository: SearchFactoryProductRepository,
      routes: { search: { use: true } },
      authenticate: { skip: true },
    });

    @controllerDecorator({ path: '/products' })
    class SearchOnlyController extends BuiltSearchOnlyController {}

    const controller = new SearchOnlyController(repositoryInstance);
    await controller.configure();

    const distinctRoutes = new Set(
      controller.router.routes.map((route) => {
        return `${route.method} ${route.path}`;
      }),
    );
    expect(distinctRoutes).toEqual(new Set(['POST /search']));
  });

  test('POST /search dispatches to repository.search() and returns { found, hits }', async () => {
    const dataSource = new SearchFactoryDataSource({ name: 'factory-test-ds-3', config: {} });
    dataSource.fakeConnector.searchResponse = {
      found: 1,
      isFoundExact: true,
      hits: [{ document: { id: '1', title: 'foo' } }],
    };
    const repositoryInstance = new SearchFactoryProductRepository(dataSource);

    const BuiltProductSearchController = SearchControllerFactory.build({
      repository: SearchFactoryProductRepository,
      routes: { search: { use: true }, multiSearch: { use: true } },
      authenticate: { skip: true },
    });

    @controllerDecorator({ path: '/products' })
    class ProductSearchController extends BuiltProductSearchController {}
    const controller = new ProductSearchController(repositoryInstance);

    const { context, getJSONBody, getJSONStatus } = fakeContext({
      mode: SearchModes.KEYWORD,
      query: 'foo',
      queryBy: ['title'],
    });

    await controller['search']({ context });

    expect(dataSource.fakeConnector.searchCalls.length).toBe(1);
    expect(dataSource.fakeConnector.searchCalls[0]?.collection).toBe('products');
    expect(getJSONBody()).toEqual({
      found: 1,
      isFoundExact: true,
      hits: [{ document: { id: '1', title: 'foo' } }],
    });
    expect(getJSONStatus()).toBe(HTTP.ResultCodes.RS_2.Ok);
  });

  test('POST /multi-search dispatches to dataSource.multiSearch() and returns its result verbatim', async () => {
    const dataSource = new SearchFactoryDataSource({ name: 'factory-test-ds-4', config: {} });
    const repositoryInstance = new SearchFactoryProductRepository(dataSource);

    const BuiltProductSearchController = SearchControllerFactory.build({
      repository: SearchFactoryProductRepository,
      routes: { search: { use: true }, multiSearch: { use: true } },
      authenticate: { skip: true },
      // Multi-search hands the engine its own parameters, so a controller serves it only when it opts in.
      modes: { raw: { use: true } },
    });

    @controllerDecorator({ path: '/products' })
    class ProductSearchController extends BuiltProductSearchController {}
    const controller = new ProductSearchController(repositoryInstance);

    const searches = [{ collection: 'products', query: 'foo' }];
    const { context, getJSONBody, getJSONStatus } = fakeContext({ searches, union: true });

    await controller['multiSearch']({ context });

    // The controller passes the friendly body through; the datasource maps `query` -> wire `q` and injects the collection's @model hidden properties (`secret`) into exclude_fields.
    expect(dataSource.multiSearchCalls).toEqual([
      {
        searches: [{ collection: 'products', q: 'foo', ['exclude_fields']: 'secret' }],
        union: true,
      },
    ]);
    expect(getJSONBody()).toEqual({ results: [{ found: 2, isFoundExact: true, hits: [] }] });
    expect(getJSONStatus()).toBe(HTTP.ResultCodes.RS_2.Ok);
  });
});

describe('AbstractSearchController list headers', () => {
  const twoHits = [
    { document: { id: '1', title: 'foo' } },
    { document: { id: '2', title: 'bar' } },
  ];

  const makeController = (opts: {
    name: string;
    found: number;
    isFoundExact: boolean;
    hits: Array<{ document: { id: string; title: string } }>;
    isRawAllowed?: boolean;
  }) => {
    const dataSource = new SearchFactoryDataSource({ name: opts.name, config: {} });
    dataSource.fakeConnector.searchResponse = {
      found: opts.found,
      isFoundExact: opts.isFoundExact,
      hits: opts.hits,
    };
    const BuiltController = SearchControllerFactory.build({
      repository: SearchFactoryProductRepository,
      routes: { search: { use: true }, multiSearch: { use: true } },
      authenticate: { skip: true },
      modes: opts.isRawAllowed ? { raw: { use: true } } : undefined,
    });

    @controllerDecorator({ path: '/products' })
    class Controller extends BuiltController {}

    return new Controller(new SearchFactoryProductRepository(dataSource));
  };

  test('POST /search sets Content-Range from offset and found, X-Response-Count from the page, and keeps the body', async () => {
    const controller = makeController({
      name: 'factory-test-ds-headers-1',
      found: 7,
      isFoundExact: false,
      hits: twoHits,
    });
    const { context, responseHeaders, getJSONBody } = fakeContext({
      mode: SearchModes.KEYWORD,
      query: 'foo',
      queryBy: ['title'],
      filter: { offset: 3, limit: 2 },
    });

    await controller['search']({ context });

    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records 3-4/7');
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('2');
    expect(responseHeaders[HTTP.Headers.RESPONSE_FORMAT]).toBe('array');
    // The body keeps its shape: `isFoundExact` has no place in a `{ count, data }` envelope.
    expect(getJSONBody()).toEqual({ found: 7, isFoundExact: false, hits: twoHits });
  });

  test('POST /search in raw mode derives the start from page and per_page', async () => {
    const controller = makeController({
      name: 'factory-test-ds-headers-2',
      found: 7,
      isFoundExact: true,
      hits: twoHits,
      isRawAllowed: true,
    });
    // Raw params are the engine wire form; the snake_case keys are assigned through string access so no object-literal key carries them.
    const rawParams: Record<string, unknown> = { q: 'foo', page: 2 };
    rawParams['query_by'] = 'title';
    rawParams['per_page'] = 2;
    const { context, responseHeaders } = fakeContext({ mode: SearchModes.RAW, params: rawParams });

    await controller['search']({ context });

    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records 2-3/7');
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('2');
  });

  test('an empty search page reports records */found', async () => {
    const controller = makeController({
      name: 'factory-test-ds-headers-3',
      found: 0,
      isFoundExact: true,
      hits: [],
    });
    const { context, responseHeaders } = fakeContext({
      mode: SearchModes.KEYWORD,
      query: 'zzz',
      queryBy: ['title'],
      filter: { offset: 0, limit: 2 },
    });

    await controller['search']({ context });

    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records */0');
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('0');
  });
});
