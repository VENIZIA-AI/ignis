import { HTTP } from '@venizia/ignis-helpers/common';
import { getError, NativeFetcher } from '@venizia/ignis-helpers/core';
import type { DataProvider } from 'ra-core';

/** What a method this example does not need answers: a refusal that names it, not a silent empty result. */
const unsupported = (opts: { method: string }) => {
  return async (): Promise<never> => {
    throw getError({ message: `[FetchDataProvider] ${opts.method} is not used by this example` });
  };
};

/** What `ra-core` leaves out of a list call when the screen does not ask. */
const DEFAULT_PAGINATION = { page: 1, perPage: 25 };

const DEFAULT_SORT = { field: 'id', order: 'ASC' };

/**
 * The ra-core data provider of this example: the IGNIS `NativeFetcher` against the CRUD routes of an IGNIS
 * controller. `BFFFetchBridge.install` is what makes `fetch('/api/...')` resolve to the Worker instead of the
 * network, so nothing here knows a Worker is involved. A status outside 2xx throws, so a failed call reaches the
 * screen as an error.
 */
export class FetchDataProvider {
  static build(opts: { baseURL: string }): DataProvider {
    const fetcher = new NativeFetcher({ name: 'browser-bff', baseURL: opts.baseURL });

    const read = async (call: Promise<Response>) => {
      const response = await call;

      return response.json();
    };

    return {
      getList: async (resource, params) => {
        const { page, perPage } = params.pagination ?? DEFAULT_PAGINATION;
        const { field, order } = params.sort ?? DEFAULT_SORT;

        const [list, count] = await Promise.all([
          read(
            fetcher.get({
              url: `/${resource}`,
              params: {
                filter: JSON.stringify({
                  limit: perPage,
                  skip: (page - 1) * perPage,
                  order: [`${field} ${order}`],
                }),
              },
            }),
          ),
          read(fetcher.get({ url: `/${resource}/count`, params: { where: '{}' } })),
        ]);

        return { data: list.data, total: count.count };
      },
      getOne: async (resource, params) => {
        const one = await read(fetcher.get({ url: `/${resource}/${params.id}` }));

        return { data: one.data };
      },
      create: async (resource, params) => {
        const created = await read(
          fetcher.post({
            url: `/${resource}`,
            headers: { [HTTP.Headers.CONTENT_TYPE]: HTTP.HeaderValues.APPLICATION_JSON },
            body: params.data,
          }),
        );

        return { data: created.data };
      },
      delete: async (resource, params) => {
        const deleted = await read(fetcher.delete({ url: `/${resource}/${params.id}` }));

        return { data: deleted.data };
      },
      getMany: unsupported({ method: 'getMany' }),
      getManyReference: unsupported({ method: 'getManyReference' }),
      update: unsupported({ method: 'update' }),
      updateMany: unsupported({ method: 'updateMany' }),
      deleteMany: unsupported({ method: 'deleteMany' }),
    };
  }
}
