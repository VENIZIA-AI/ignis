import 'reflect-metadata';
import type { IAuthorizationSpec } from '#src/auth/authorize/common/types/index';
import { RouteConfigResolver } from '#src/controllers/factory/definition';
import { describe, expect, test } from 'bun:test';

const READ_SPEC: IAuthorizationSpec = { action: 'read', resource: 'asset' };

const WRITE_SPEC: IAuthorizationSpec = { action: 'write', resource: 'asset' };

describe('RouteConfigResolver.resolveAuthenticate', () => {
  test('no endpoint config inherits the controller', () => {
    expect(
      RouteConfigResolver.resolveAuthenticate({ controller: { strategies: ['jwt'], mode: 'all' } }),
    ).toEqual({ strategies: ['jwt'], mode: 'all' });
  });

  test('nothing anywhere is no authenticate at all', () => {
    expect(RouteConfigResolver.resolveAuthenticate({})).toBeUndefined();
  });

  test('an endpoint config beats the controller, field by field', () => {
    expect(
      RouteConfigResolver.resolveAuthenticate({
        controller: { strategies: ['jwt'], mode: 'all' },
        endpoint: { strategies: ['basic'] },
      }),
    ).toEqual({ strategies: ['basic'], mode: 'all' });
  });

  test('skip leaves the route with no authenticate', () => {
    expect(
      RouteConfigResolver.resolveAuthenticate({
        controller: { strategies: ['jwt'] },
        endpoint: { skip: true },
      }),
    ).toBeUndefined();
  });
});

describe('RouteConfigResolver.resolveAuthorize', () => {
  // The types forbid `{ skip: false }`; plain JavaScript or a cast can still send it.
  test('only `skip: true` turns authorization off; a config with no action and resource is refused', () => {
    const notSkipped = JSON.parse('{ "skip": false }');

    expect(() => {
      return RouteConfigResolver.resolveAuthorize({
        controller: READ_SPEC,
        endpoint: { authorize: notSkipped },
      });
    }).toThrow('action and resource');
    expect(() => {
      return RouteConfigResolver.resolveAuthorize({ controller: notSkipped });
    }).toThrow('action and resource');
  });

  test('a spec that also says `skip: false` stays a spec', () => {
    const spec = JSON.parse('{ "skip": false, "action": "read", "resource": "asset" }');

    expect(RouteConfigResolver.resolveAuthorize({ endpoint: { authorize: spec } })).toEqual(spec);
  });

  test('no endpoint config inherits the controller', () => {
    expect(RouteConfigResolver.resolveAuthorize({ controller: READ_SPEC })).toEqual(READ_SPEC);
  });

  test('an endpoint spec, or a list of them, beats the controller', () => {
    expect(
      RouteConfigResolver.resolveAuthorize({
        controller: READ_SPEC,
        endpoint: { authorize: WRITE_SPEC },
      }),
    ).toEqual(WRITE_SPEC);
    expect(
      RouteConfigResolver.resolveAuthorize({
        controller: READ_SPEC,
        endpoint: { authorize: [READ_SPEC, WRITE_SPEC] },
      }),
    ).toEqual([READ_SPEC, WRITE_SPEC]);
  });

  test('authorize.skip and authenticate.skip each leave the route unauthorized', () => {
    expect(
      RouteConfigResolver.resolveAuthorize({
        controller: READ_SPEC,
        endpoint: { authorize: { skip: true } },
      }),
    ).toBeUndefined();
    expect(
      RouteConfigResolver.resolveAuthorize({
        controller: READ_SPEC,
        endpoint: { authenticate: { skip: true }, authorize: WRITE_SPEC },
      }),
    ).toBeUndefined();
  });
});
