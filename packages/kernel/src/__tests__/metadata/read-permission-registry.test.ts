import { type IReadPermissionChecker, ReadPermissionRegistry } from '#src/helpers/inversion/index';
import { afterEach, describe, expect, test } from 'bun:test';

describe('ReadPermissionRegistry', () => {
  afterEach(() => {
    ReadPermissionRegistry.clear();
  });

  test('the slot is empty until a component installs a checker', () => {
    expect(ReadPermissionRegistry.resolve()).toBeUndefined();
  });

  test('set installs a checker and resolve hands back that object', async () => {
    const seen: Array<ReadonlyArray<string>> = [];
    const checker: IReadPermissionChecker = {
      assertRead: async (opts) => {
        seen.push(opts.subjects);
      },
    };

    ReadPermissionRegistry.set({ checker });

    expect(ReadPermissionRegistry.resolve()).toBe(checker);
    await ReadPermissionRegistry.resolve()?.assertRead({ subjects: ['invoice'] });
    expect(seen).toEqual([['invoice']]);
  });

  test('clear empties the slot', () => {
    ReadPermissionRegistry.set({ checker: { assertRead: async () => {} } });
    ReadPermissionRegistry.clear();

    expect(ReadPermissionRegistry.resolve()).toBeUndefined();
  });
});
