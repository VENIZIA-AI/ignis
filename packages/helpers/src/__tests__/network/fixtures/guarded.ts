/**
 * `fetchGuarded` as the tests of the guard wrote it before the guard moved into the fetchers: one call, a policy, an
 * engine. It is a `NativeFetcher` with a `guard`, so these tests exercise the real pipeline.
 */

import type { THTTPMethod } from '#src/common/constants/http';
import type { IFetchGuard } from '#src/modules/network/http-request/fetcher/common/guard';
import { NativeFetcher } from '#src/modules/network/http-request/fetcher/native-fetcher';
import type { IURLSafetyPolicy } from '#src/modules/network/url/safety/common/types';

export const createFetchGuarded = (opts: { engine: IFetchGuard }) => {
  return (call: {
    url: string;
    policy?: IURLSafetyPolicy;
    method?: THTTPMethod;
    headers?: Record<string, string>;
    body?: string | Uint8Array;
    signal?: AbortSignal;
  }) => {
    return new NativeFetcher({ name: 'guarded-test', guardEngine: opts.engine }).send({
      url: call.url,
      method: call.method,
      headers: call.headers,
      body: call.body,
      signal: call.signal,
      guard: call.policy ?? {},
      // The tests read the answer whatever its status: the typed error is what they assert on, so keep the default.
    });
  };
};
