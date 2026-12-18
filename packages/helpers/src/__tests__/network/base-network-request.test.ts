import { describe, expect, test } from 'bun:test';
import { BaseNetworkRequest, NativeFetcher } from '#src/modules/network/index';

const buildRequest = (opts: { baseURL?: string }) => {
  const fetcher = new NativeFetcher({ name: 'base-network-request', defaultConfigs: {} });

  const request = new BaseNetworkRequest<'native'>({
    name: 'base-network-request',
    baseURL: opts.baseURL,
    fetcher,
  });

  return { request, fetcher };
};

describe('BaseNetworkRequest - fetcher plumbing', () => {
  test('getNetworkService returns the SAME fetcher instance it was built with', () => {
    const { request, fetcher } = buildRequest({ baseURL: 'http://example.test' });

    expect(request.getNetworkService()).toBe(fetcher);
  });

  test('getWorker delegates to the fetcher worker', () => {
    const { request, fetcher } = buildRequest({ baseURL: 'http://example.test' });

    expect(request.getWorker()).toBe(fetcher.getWorker());
  });

  test('the scope and identifier come from the name', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test' });

    expect(request.getIdentifier()).toBe('base-network-request');
    expect(request.scope).toBe('base-network-request');
  });
});

describe('BaseNetworkRequest - getRequestPath', () => {
  test('every segment is prefixed with a single slash', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test' });

    expect(request.getRequestPath({ paths: ['users', '10', 'roles'] })).toBe('/users/10/roles');
  });

  test('segments that ALREADY carry a leading slash are not doubled', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test' });

    expect(request.getRequestPath({ paths: ['/users', '/10'] })).toBe('/users/10');
  });

  test('an empty path list joins to an empty string', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test' });

    expect(request.getRequestPath({ paths: [] })).toBe('');
  });
});

describe('BaseNetworkRequest - getRequestURL', () => {
  test('the configured baseURL is joined with the paths', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test' });

    expect(request.getRequestURL({ paths: ['users'] })).toBe('http://example.test/users');
  });

  test('a TRAILING slash on the baseURL does not produce a double slash', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test/' });

    expect(request.getRequestURL({ paths: ['users'] })).toBe('http://example.test/users');
  });

  test('an explicit baseURL overrides the configured one', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test' });

    expect(request.getRequestURL({ baseURL: 'http://other.test/', paths: ['users'] })).toBe(
      'http://other.test/users',
    );
  });

  test('a baseURL with a path prefix keeps that prefix', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test/api/v1' });

    expect(request.getRequestURL({ paths: ['users', '10'] })).toBe(
      'http://example.test/api/v1/users/10',
    );
  });

  test('NO baseURL anywhere throws a 500 instead of building a relative url', () => {
    const { request } = buildRequest({});

    expect(() => {
      request.getRequestURL({ paths: ['users'] });
    }).toThrow('Invalid configuration for third party request base url');
  });

  test('an explicit EMPTY baseURL throws - it does NOT silently fall back to the configured one', () => {
    const { request } = buildRequest({ baseURL: 'http://example.test' });

    expect(() => {
      request.getRequestURL({ baseURL: '', paths: ['users'] });
    }).toThrow('Invalid configuration for third party request base url');
  });
});
