import { HTTP, type THTTPMethod } from '#src/common/index';
// Module path, never the barrel: axios is an optional peer.
import { AxiosNetworkRequest } from '#src/modules/network/http-request/fetcher/axios-fetcher';
import { NativeFetchNetworkRequest } from '#src/modules/network/index';
import { describe, expect, test } from 'bun:test';

/** Method casing must always reach the wire uppercase: undici normalizes only DELETE/GET/HEAD/OPTIONS/POST/PUT, so lowercase `patch`/`query` travels verbatim and the server rejects it - Bun's fetch hides this by uppercasing everything. Echoed via a HEADER, not the body, so HEAD is covered too. */
const METHODS = Object.values(HTTP.Methods);

const withEchoServer = async (assertion: (opts: { baseURL: string }) => Promise<void>) => {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      return new Response(null, {
        status: 204,
        headers: { ['x-echo-method']: request.method },
      });
    },
  });

  try {
    await assertion({ baseURL: `http://localhost:${server.port}` });
  } finally {
    await server.stop(true);
  }
};

describe('HTTP method case - every method, both spellings, both clients', () => {
  for (const method of METHODS) {
    const lower = method;
    const upper = method.toUpperCase() as THTTPMethod;

    test(`NativeFetch: '${lower}' and '${upper}' both reach the wire as ${upper}`, async () => {
      await withEchoServer(async ({ baseURL }) => {
        const client = new NativeFetchNetworkRequest({
          name: 'node-case',
          networkOptions: { baseURL },
        });

        const spellings = [lower, upper] as THTTPMethod[];

        for (const spelling of spellings) {
          const response = await client
            .getNetworkService()
            .send({ url: `${baseURL}/probe`, method: spelling });

          expect(response.headers.get('x-echo-method')).toBe(upper);
        }
      });
    });

    test(`Axios: '${lower}' and '${upper}' both reach the wire as ${upper}`, async () => {
      await withEchoServer(async ({ baseURL }) => {
        const client = new AxiosNetworkRequest({
          name: 'axios-case',
          networkOptions: { baseURL },
        });

        const spellings = [lower, upper] as THTTPMethod[];

        for (const spelling of spellings) {
          const response = await client
            .getNetworkService()
            .send({ url: `${baseURL}/probe`, method: spelling });

          expect(response.headers['x-echo-method']).toBe(upper);
        }
      });
    });
  }

  test('an omitted method defaults to GET on the wire', async () => {
    await withEchoServer(async ({ baseURL }) => {
      const nodeClient = new NativeFetchNetworkRequest({
        name: 'node-default',
        networkOptions: { baseURL },
      });
      const axiosClient = new AxiosNetworkRequest({
        name: 'axios-default',
        networkOptions: { baseURL },
      });

      const nodeResponse = await nodeClient.getNetworkService().send({ url: `${baseURL}/probe` });
      const axiosResponse = await axiosClient.getNetworkService().send({ url: `${baseURL}/probe` });

      expect(nodeResponse.headers.get('x-echo-method')).toBe('GET');
      expect(axiosResponse.headers['x-echo-method']).toBe('GET');
    });
  });

  test('the convenience verbs put the uppercase token on the wire', async () => {
    await withEchoServer(async ({ baseURL }) => {
      const client = new NativeFetchNetworkRequest({
        name: 'node-verbs',
        networkOptions: { baseURL },
      });
      const service = client.getNetworkService();

      const verbs = [
        {
          run: () => {
            return service.get({ url: `${baseURL}/probe` });
          },
          expected: 'GET',
        },
        {
          run: () => {
            return service.post({ url: `${baseURL}/probe` });
          },
          expected: 'POST',
        },
        {
          run: () => {
            return service.put({ url: `${baseURL}/probe` });
          },
          expected: 'PUT',
        },
        {
          run: () => {
            return service.patch({ url: `${baseURL}/probe` });
          },
          expected: 'PATCH',
        },
        {
          run: () => {
            return service.delete({ url: `${baseURL}/probe` });
          },
          expected: 'DELETE',
        },
        {
          run: () => {
            return service.query({ url: `${baseURL}/probe` });
          },
          expected: 'QUERY',
        },
      ];

      for (const verb of verbs) {
        const response = await verb.run();
        expect(response.headers.get('x-echo-method')).toBe(verb.expected);
      }
    });
  });
});
