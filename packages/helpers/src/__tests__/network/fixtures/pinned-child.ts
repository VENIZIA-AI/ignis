/**
 * Runs in a CHILD process (`bun test` on this file), started by `pinned-fetch-process.test.ts` with the environment it
 * needs: a trusted test CA (NODE_EXTRA_CA_CERTS), an HTTP_PROXY, the port of a local server. Not collected on its own:
 * the name has no `.test.`.
 */

import { describe, expect, mock, spyOn, test } from 'bun:test';

await mock.module('node:dns/promises', () => {
  return {
    lookup: async () => {
      return [{ address: '127.0.0.1', family: 4 }];
    },
  };
});

const { URLGuard } = await import('#src/modules/network/url/safety/guard');

const { createFetchGuarded } = await import('./guarded');

const fetchGuarded = createFetchGuarded({ engine: URLGuard });

const { URLPolicy } = await import('#src/modules/network/url/safety/policy');

const { URLSchemes } = await import('#src/modules/network/url/safety/common/constants');

const original = URLPolicy.isNonPublicAddress.bind(URLPolicy);

spyOn(URLPolicy, 'isNonPublicAddress').mockImplementation((opts) => {
  return opts.address === '127.0.0.1' ? false : original(opts);
});

const port = process.env.PIN_PORT;

const policy = { allowedSchemes: [URLSchemes.HTTP, URLSchemes.HTTPS] };

describe('pinned fetch in a child process', () => {
  test.skipIf(process.env.PIN_MODE !== 'tls')(
    'https: connects to the vetted address, sends the host as SNI, verifies the certificate for it',
    async () => {
      const response = await fetchGuarded({
        url: `https://${process.env.PIN_NAME}:${port}/hello`,
        policy,
      });

      const result = await response.text();
      expect(result).toBe('ok');
    },
  );

  test.skipIf(process.env.PIN_MODE !== 'tls')(
    'https: a name the certificate does not cover is refused, though the address answers',
    async () => {
      let message = '';

      try {
        await fetchGuarded({ url: `https://not-in-the-cert.test:${port}/hello`, policy });
      } catch (error) {
        message = `${(error as { code?: string }).code ?? ''} ${(error as Error).message}`;
      }

      expect(message).toContain('ERR_TLS_CERT_ALTNAME_INVALID');
    },
  );

  test.skipIf(process.env.PIN_MODE !== 'proxy')(
    'an HTTP_PROXY in the environment is ignored on a pinned connection',
    async () => {
      const response = await fetchGuarded({
        url: `http://hook.example.test:${port}/hello`,
        policy,
      });

      const result2 = await response.text();
      expect(result2).toBe('direct');
    },
  );

  test.skipIf(process.env.PIN_MODE !== 'proxy')(
    'policy.proxy sends the request through that proxy, unpinned',
    async () => {
      const response = await fetchGuarded({
        url: `http://hook.example.test:${port}/hello`,
        policy: { ...policy, proxy: process.env.HTTP_PROXY },
      });

      const result3 = await response.text();
      expect(result3).toBe('via-proxy');
    },
  );
});
