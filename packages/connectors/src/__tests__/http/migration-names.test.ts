import type {
  HTTPRepository,
  IAuthToken,
  IHTTPDataSourceSettings,
  IHTTPRequestContext,
  THTTPFetch,
} from '#src/http/index';
import type { THTTPHeaders, TNativeFetchSender } from '@venizia/ignis-helpers/core';
import { describe, expect, test } from 'bun:test';

/** The replacements the migration of `remove-unused-network-exports` names must compile: this file is that check. */
type TRepositoryOptions = NonNullable<Parameters<HTTPRepository['existsWith']>[0]['options']>;

type TResolvers = NonNullable<IHTTPDataSourceSettings['resolvers']>;

type TAuthTokenResolver = NonNullable<TResolvers['authToken']>;

type THeadersResolver = NonNullable<TResolvers['headers']>;

describe('the replacement types of the removed connectors/http names', () => {
  test('compile, and THTTPFetch is the helpers sender type', () => {
    const options: TRepositoryOptions = {};

    const resolveToken: TAuthTokenResolver = (
      _context: IHTTPRequestContext,
    ): IAuthToken | undefined => {
      return undefined;
    };

    const resolveHeaders: THeadersResolver = (_context): THTTPHeaders | undefined => {
      return undefined;
    };

    const sender: THTTPFetch = async () => {
      return new Response('ok');
    };

    const nativeSender: TNativeFetchSender = sender;

    expect(typeof resolveToken).toBe('function');
    expect(typeof resolveHeaders).toBe('function');
    expect(typeof nativeSender).toBe('function');
    expect(options).toEqual({});
  });
});
