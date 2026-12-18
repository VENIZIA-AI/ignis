import { describe, expect, test } from 'bun:test';
import { StaticAssetLimits } from '#src/components/static-asset/common/limits';
import type { TStaticAssetLimitContext } from '#src/components/static-asset/common/types';
import { type ISize, SizeUnits } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

/** A stand-in for the request: the limits only read it as a key and hand it to the resolver. */
const requestOf = (plan: string): TStaticAssetLimitContext => {
  return JSON.parse(`{"plan":"${plan}"}`);
};

const planOf = (context: TStaticAssetLimitContext): string => {
  return JSON.parse(JSON.stringify(context)).plan;
};

/** The message a call rejected with, or `undefined` when it resolved (`await expect(...).rejects` is typed as a plain value, which `await-thenable` refuses). */
const messageOf = async (promise: Promise<unknown>): Promise<string | undefined> => {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  return undefined;
};

describe('StaticAssetLimits - one limit in its three forms', () => {
  const megabytes = (value: number): ISize => {
    return { value, unit: SizeUnits.MEGABYTE };
  };

  test('a plain size is whole bytes', async () => {
    const bytes = await StaticAssetLimits.resolveBytes({ limit: megabytes(2), name: 'maxSize' });

    expect(bytes).toBe(2 * 1024 * 1024);
  });

  test('a promise of a size is awaited', async () => {
    const bytes = await StaticAssetLimits.resolveBytes({
      limit: Promise.resolve(megabytes(3)),
      name: 'maxSize',
    });

    expect(bytes).toBe(3 * 1024 * 1024);
  });

  test('a resolver reads the request it is given, sync or async', async () => {
    const bySync = await StaticAssetLimits.resolveBytes({
      limit: ({ context }) => {
        return planOf(context) === 'pro' ? megabytes(50) : megabytes(5);
      },
      context: requestOf('pro'),
      name: 'maxSize',
    });
    const byAsync = await StaticAssetLimits.resolveBytes({
      limit: async ({ context }) => {
        return planOf(context) === 'pro' ? megabytes(50) : megabytes(5);
      },
      context: requestOf('free'),
      name: 'maxSize',
    });

    expect(bySync).toBe(50 * 1024 * 1024);
    expect(byAsync).toBe(5 * 1024 * 1024);
  });

  test('a count takes the same three forms', async () => {
    const result = await StaticAssetLimits.resolveCount({ limit: 4, name: 'maxFiles' });
    expect(result).toBe(4);
    const result2 = await StaticAssetLimits.resolveCount({
      limit: Promise.resolve(6),
      name: 'maxFiles',
    });
    expect(result2).toBe(6);
    const result3 = await StaticAssetLimits.resolveCount({
      limit: ({ context }) => {
        return planOf(context) === 'pro' ? 40 : 2;
      },
      context: requestOf('pro'),
      name: 'maxFiles',
    });
    expect(result3).toBe(40);
  });

  test('a resolver with no request to read is refused, naming the option', async () => {
    const message = await messageOf(
      StaticAssetLimits.resolveBytes({
        limit: () => {
          return megabytes(1);
        },
        name: 'directUpload.maxSize',
      }),
    );

    expect(message).toMatch(/directUpload.maxSize/);
  });

  test("a resolver that throws reaches the caller unchanged, so its own status is the client's", async () => {
    const refusal = getError({ message: 'plan over quota', statusCode: 403 });
    let caught: unknown;

    try {
      await StaticAssetLimits.resolveBytes({
        limit: () => {
          throw refusal;
        },
        context: requestOf('free'),
        name: 'maxSize',
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBe(refusal);
  });

  test('a size that is not one is refused, however it arrives', async () => {
    const malformed = JSON.parse('{"unit":"parsec","value":1}');

    const plain = await messageOf(
      StaticAssetLimits.resolveBytes({ limit: malformed, name: 'serverUpload.maxSize' }),
    );
    const resolved = await messageOf(
      StaticAssetLimits.resolveBytes({
        limit: () => {
          return malformed;
        },
        context: requestOf('x'),
        name: 'serverUpload.maxSize',
      }),
    );

    expect(plain).toMatch(/serverUpload.maxSize must be/);
    expect(resolved).toMatch(/serverUpload.maxSize must be/);
  });

  test('a count that is not a positive integer is refused', async () => {
    const bads = [0, -1, 1.5, Number.NaN];

    for (const bad of bads) {
      const message = await messageOf(
        StaticAssetLimits.resolveCount({ limit: bad, name: 'maxFiles' }),
      );

      expect(message).toMatch(/maxFiles must be a positive integer/);
    }
  });
});

describe('StaticAssetLimits.serverUpload - resolved once per request', () => {
  test('both limits are resolved on the first read and reused by the second', async () => {
    let sizeCalls = 0;
    let countCalls = 0;
    const serverUpload = {
      maxSize: (): ISize => {
        sizeCalls += 1;

        return { value: 1, unit: SizeUnits.MEGABYTE };
      },
      maxFiles: () => {
        countCalls += 1;

        return 3;
      },
    };
    const context = requestOf('pro');

    const first = await StaticAssetLimits.serverUpload({ context, serverUpload });
    const second = await StaticAssetLimits.serverUpload({ context, serverUpload });

    expect(first).toEqual({ maxBytes: 1024 * 1024, maxFiles: 3 });
    expect(second).toBe(first);
    expect({ sizeCalls, countCalls }).toEqual({ sizeCalls: 1, countCalls: 1 });
  });

  test('another request resolves again', async () => {
    let calls = 0;
    const serverUpload = {
      maxFiles: () => {
        calls += 1;

        return 2;
      },
    };

    await StaticAssetLimits.serverUpload({ context: requestOf('a'), serverUpload });
    await StaticAssetLimits.serverUpload({ context: requestOf('b'), serverUpload });

    expect(calls).toBe(2);
  });

  test('no maxSize leaves the route with no size limit of its own', async () => {
    const limits = await StaticAssetLimits.serverUpload({
      context: requestOf('a'),
      serverUpload: { maxFiles: 5 },
    });

    expect(limits).toEqual({ maxBytes: undefined, maxFiles: 5 });
  });

  test('a plain limit is checked at startup, a resolver is left to the request', () => {
    const malformed = JSON.parse('{"unit":"parsec","value":1}');

    expect(() => {
      StaticAssetLimits.assertPlainSize({ limit: malformed, name: 'serverUpload.maxSize' });
    }).toThrow(/serverUpload.maxSize must be/);
    expect(() => {
      StaticAssetLimits.assertPlainSize({
        limit: () => {
          return malformed;
        },
        name: 'serverUpload.maxSize',
      });
    }).not.toThrow();
    expect(() => {
      StaticAssetLimits.assertPlainCount({ limit: 0, name: 'serverUpload.maxFiles' });
    }).toThrow(/serverUpload.maxFiles must be a positive integer/);
  });
});
