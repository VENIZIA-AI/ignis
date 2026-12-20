import { DurationUnits } from '#src/common/constants/duration';
import type { BaseNetworkRequest } from '#src/modules/network/http-request/base-network-request';
import type {
  AxiosFetcher,
  IAxiosNetworkRequestOptions,
} from '#src/modules/network/http-request/fetcher/axios-fetcher';
import {
  type INativeFetchNetworkRequestOptions,
  NativeFetcher,
} from '#src/modules/network/http-request/fetcher/native-fetcher';
import type { ISecretHelperOptions } from '#src/modules/secret/common/types/helper';
import { describe, expect, test } from 'bun:test';

type TBaseOptions = ConstructorParameters<typeof BaseNetworkRequest>[0];

type TAxiosOptions = ConstructorParameters<typeof AxiosFetcher>[0];

type TNativeOptions = ConstructorParameters<typeof NativeFetcher>[0];

// The old keys are refused by the type, also on an object built as a variable (an object literal alone
// would be caught by the excess-property check). `bun check` is the test: an expect-error that stops
// erroring is itself an error.
describe('the keys renamed in 0.5.1 are refused under their old name', () => {
  test('baseUrl on a network request, a fetcher and the request options', () => {
    const base = { name: 'a', baseUrl: 'https://api.example.com' };
    const request = { name: 'a', baseURL: 'https://api.example.com' };

    // @ts-expect-error baseUrl is now baseURL
    const refusedBase: TBaseOptions = { ...base, fetcher: new NativeFetcher({ name: 'a' }) };
    // @ts-expect-error baseUrl is now baseURL
    const refusedAxios: TAxiosOptions = base;
    // @ts-expect-error baseUrl is now baseURL
    const refusedNative: TNativeOptions = base;
    const acceptedNative: TNativeOptions = request;
    const refusedAxiosRequest: IAxiosNetworkRequestOptions = {
      name: 'a',
      // @ts-expect-error baseUrl is now baseURL
      networkOptions: base,
    };
    const refusedNativeRequest: INativeFetchNetworkRequestOptions = {
      name: 'a',
      // @ts-expect-error baseUrl is now baseURL
      networkOptions: base,
    };

    expect([
      refusedBase,
      refusedAxios,
      refusedNative,
      acceptedNative,
      refusedAxiosRequest,
      refusedNativeRequest,
    ]).toHaveLength(6);
  });

  test('cacheTtlSeconds on the options of a secret helper', () => {
    const built = { scope: 's', cacheTtlSeconds: 30 };

    // @ts-expect-error cacheTtlSeconds is now cacheTTL
    const refused: ISecretHelperOptions = built;
    const accepted: Pick<ISecretHelperOptions, 'cacheTTL'> = {
      cacheTTL: { value: 30, unit: DurationUnits.SECOND },
    };

    expect([refused, accepted]).toHaveLength(2);
  });
});
