import { describe, expect, test } from 'bun:test';
import { ReleaseTarballs } from '../release-tarballs';

/** A registry that answers 404 `misses` times for a file, whatever the query, then 200. */
const fakeRegistry = (opts: { misses: Record<string, number> }) => {
  const asked: string[] = [];
  const fetchFn = async (url: string) => {
    asked.push(url);
    const [plain] = url.split('?');
    const left = opts.misses[plain] ?? 0;
    if (left > 0) {
      opts.misses[plain] = left - 1;
      return { ok: false, status: 404 };
    }

    return { ok: true, status: 200 };
  };

  return { asked, fetchFn };
};

const noSleep = async () => {};

describe('ReleaseTarballs.getUrl', () => {
  test('names the file by the unscoped package name', () => {
    expect(ReleaseTarballs.getUrl({ packageName: '@venizia/ignis-kernel', version: '0.4.5' })).toBe(
      'https://registry.npmjs.org/@venizia/ignis-kernel/-/ignis-kernel-0.4.5.tgz',
    );
    expect(ReleaseTarballs.getUrl({ packageName: '@venizia/ignis', version: '0.4.5' })).toBe(
      'https://registry.npmjs.org/@venizia/ignis/-/ignis-0.4.5.tgz',
    );
  });
});

describe('ReleaseTarballs.waitFor', () => {
  test('polls with a query until the file answers, then asks the plain URL once', async () => {
    const url = ReleaseTarballs.getUrl({ packageName: '@venizia/ignis', version: '0.4.5' });
    const registry = fakeRegistry({ misses: { [url]: 2 } });

    await ReleaseTarballs.waitFor({
      packageName: '@venizia/ignis',
      version: '0.4.5',
      fetchFn: registry.fetchFn,
      sleepFn: noSleep,
    });

    const probes = registry.asked.slice(0, -1);
    expect(probes).toHaveLength(3);
    expect(probes.every((asked) => asked.startsWith(`${url}?t=`))).toBe(true);
    expect(registry.asked.at(-1)).toBe(url);
  });

  test('a file whose plain URL still answers 404 is not done', async () => {
    const error = await ReleaseTarballs.waitFor({
      packageName: '@venizia/ignis',
      version: '0.4.5',
      fetchFn: async (url) =>
        url.includes('?t=') ? { ok: true, status: 200 } : { ok: false, status: 404 },
      sleepFn: noSleep,
      attempts: 3,
    }).catch((caught: unknown) => caught);

    expect(String(error)).toContain('last answer: 404');
  });

  test('a dropped connection means "not yet", not a failure', async () => {
    let calls = 0;

    await ReleaseTarballs.waitFor({
      packageName: '@venizia/ignis',
      version: '0.4.5',
      fetchFn: async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error('socket closed');
        }

        return { ok: true, status: 200 };
      },
      sleepFn: noSleep,
    });

    // The dropped probe, the probe that answers, and the plain URL.
    expect(calls).toBe(3);
  });

  test('gives up after the attempts and names the package and the version', async () => {
    const error = await ReleaseTarballs.waitFor({
      packageName: '@venizia/ignis',
      version: '0.4.5',
      fetchFn: async () => ({ ok: false, status: 404 }),
      sleepFn: noSleep,
      attempts: 4,
    }).catch((caught: unknown) => caught);

    expect(String(error)).toContain('@venizia/ignis@0.4.5');
    expect(String(error)).toContain('404');
  });
});

describe('ReleaseTarballs.waitForAll', () => {
  test('resolves only when every package of the train answers 200', async () => {
    const slow = ReleaseTarballs.getUrl({ packageName: '@venizia/ignis-kernel', version: '0.4.5' });
    const registry = fakeRegistry({ misses: { [slow]: 3 } });

    await ReleaseTarballs.waitForAll({
      packages: [
        { packageName: '@venizia/ignis-helpers', version: '0.4.5' },
        { packageName: '@venizia/ignis-kernel', version: '0.4.5' },
        { packageName: '@venizia/ignis', version: '0.4.5' },
      ],
      fetchFn: registry.fetchFn,
      sleepFn: noSleep,
    });

    // 3 misses and the probe that answers, then the plain URL; the other two take a probe and the plain URL.
    expect(registry.asked.filter((url) => url.split('?')[0] === slow)).toHaveLength(5);
    expect(registry.asked).toHaveLength(9);
  });

  test('rejects when one package never answers, naming it', async () => {
    const error = await ReleaseTarballs.waitForAll({
      packages: [
        { packageName: '@venizia/ignis-helpers', version: '0.4.5' },
        { packageName: '@venizia/ignis', version: '0.4.5' },
      ],
      fetchFn: async (url) =>
        url.includes('/ignis-0.4.5.tgz') ? { ok: false, status: 404 } : { ok: true, status: 200 },
      sleepFn: noSleep,
      attempts: 3,
    }).catch((caught: unknown) => caught);

    expect(String(error)).toContain('@venizia/ignis@0.4.5');
    expect(String(error)).not.toContain('ignis-helpers@');
  });
});
