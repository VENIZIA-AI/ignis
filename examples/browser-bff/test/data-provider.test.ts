// A status outside 2xx must reach the screen as an error: the provider relies on the fetcher refusing it.
import { Rejection } from '@venizia/dev-configs/testing';
import { describe, test } from 'bun:test';
import { FetchDataProvider } from '../src/app/data-provider';

describe('FetchDataProvider - a failed call', () => {
  test('a 500 and a 404 reject with the status, never resolve as data', async () => {
    const server = Bun.serve({
      port: 0,
      fetch: (request) => {
        return new Response(JSON.stringify({ message: 'no' }), {
          status: new URL(request.url).pathname.endsWith('/missing') ? 404 : 500,
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    try {
      const provider = FetchDataProvider.build({ baseURL: `http://127.0.0.1:${server.port}/api` });

      const broken = provider.getOne('notes', { id: 'x' });
      await Rejection.expect({ task: broken, message: '500' });

      const missing = provider.getOne('notes', { id: 'missing' });
      await Rejection.expect({ task: missing, message: '404' });
    } finally {
      await server.stop(true);
    }
  });
});
