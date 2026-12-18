/** AbstractRedisHelper.isRedisHelper - the brand check that replaced `instanceof AbstractRedisHelper` at the two component call sites. */

import { describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import {
  AbstractRedisHelper,
  REDIS_HELPER_BRAND,
  type TRedisClient,
} from '#src/modules/redis/index';

const isRedisClient = (value: unknown): value is TRedisClient => {
  return value instanceof EventEmitter;
};

const buildHelper = () => {
  const client = new EventEmitter();

  if (!isRedisClient(client)) {
    throw new Error('[buildHelper] The fake is not an event emitter');
  }

  return new AbstractRedisHelper({
    scope: 'IsRedisHelperTest',
    identifier: 'is-redis-helper',
    client,
  });
};

describe('AbstractRedisHelper.isRedisHelper', () => {
  it('accepts a real helper', () => {
    expect(AbstractRedisHelper.isRedisHelper(buildHelper())).toBe(true);
  });

  it('accepts a helper built by a SECOND copy of this package', () => {
    // A second installed copy is a different class object built from the same source: `instanceof`
    // against the local class is false for it, the brand is not. This is the whole reason the check
    // moved off `instanceof` - reproduced here, since no test can install two copies.
    class ForeignRedisHelper {
      readonly [REDIS_HELPER_BRAND] = true;
    }

    const foreign = new ForeignRedisHelper();

    expect(foreign instanceof AbstractRedisHelper).toBe(false);
    expect(AbstractRedisHelper.isRedisHelper(foreign)).toBe(true);
  });

  it('rejects anything without the brand', () => {
    expect(AbstractRedisHelper.isRedisHelper(null)).toBe(false);
    expect(AbstractRedisHelper.isRedisHelper(undefined)).toBe(false);
    expect(AbstractRedisHelper.isRedisHelper({})).toBe(false);
    expect(AbstractRedisHelper.isRedisHelper({ client: {}, name: 'looks-like-one' })).toBe(false);
    expect(AbstractRedisHelper.isRedisHelper('redis')).toBe(false);
    expect(AbstractRedisHelper.isRedisHelper(AbstractRedisHelper)).toBe(false);
  });

  it('anchors the brand on Symbol.for, so both copies compute the same key', () => {
    // `keyFor` returns a value ONLY for a registry symbol, so this pins the exact key and proves
    // the symbol is realm-wide in one assertion - a plain `Symbol()` would return undefined.
    expect(Symbol.keyFor(REDIS_HELPER_BRAND)).toBe('@venizia/ignis-helpers:abstract-redis-helper');
  });
});
