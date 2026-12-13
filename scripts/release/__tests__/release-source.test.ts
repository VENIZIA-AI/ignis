import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { ReleaseSource } from '../release-source';

/** A clone whose working tree sits on another branch, dirty and behind `origin/develop`. */
describe('ReleaseSource reads origin/develop, not the checkout', () => {
  const ref = ReleaseSource.refOf({ branch: 'develop' });
  let root = '';
  let clone = '';

  const git = (cwd: string, ...args: string[]) => {
    const identity = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'maintenance.auto=false'];
    expect(Bun.spawnSync(['git', ...identity, ...args], { cwd }).exitCode).toBe(0);
  };

  const commit = (cwd: string, message: string, files: Record<string, string>) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), content);
    }
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-q', '-m', message);
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'release-source-'));
    const origin = join(root, 'origin.git');
    const other = join(root, 'other');
    clone = join(root, 'clone');

    git(root, 'init', '-q', '--bare', '-b', 'develop', origin);
    git(root, 'clone', '-q', origin, other);
    git(other, 'switch', '-q', '-c', 'develop');
    commit(other, 'chore: release v1.0.0', {
      'packages/kernel/package.json': '{"version":"1.0.0"}',
      'packages/filter/package.json': '{"version":"1.0.0"}',
      'packages/kernel/src/a.ts': '1',
    });
    git(other, 'push', '-q', 'origin', 'develop');
    git(root, 'clone', '-q', origin, clone);
    git(clone, 'switch', '-q', '-c', 'feature');

    commit(other, 'feat: more', {
      'packages/kernel/package.json': '{"name":"k","version":"1.0.1"}',
      'packages/kernel/src/b.ts': '2',
      'presets/app/preset.json': '{"dependencies":{"a":"workspace:*"}}',
      'presets/app/files/preset.json': '{}',
    });
    git(other, 'push', '-q', 'origin', 'develop');
    writeFileSync(join(clone, 'packages/kernel/package.json'), '{"version":"9.9.9"}');

    ReleaseSource.fetch({ branch: 'develop', cwd: clone });
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  test('a manifest is the one of the ref; a missing file is null', () => {
    const read = (path: string) => ReleaseSource.readManifest({ ref, path, cwd: clone });

    expect(read('packages/kernel/package.json')).toEqual({ name: 'k', version: '1.0.1' });
    expect(read('packages/boot/package.json')).toBeNull();
  });

  test('the preset templates are those of the ref, one level under presets', () => {
    expect(ReleaseSource.readPresetTemplates({ ref, cwd: clone })).toEqual([
      { dependencies: { a: 'workspace:*' } },
    ]);
  });

  test('changed files are counted up to the ref', () => {
    const count = (name: string) =>
      ReleaseSource.countChangedSinceRelease({ ref, name, cwd: clone });

    expect(count('kernel')).toBe(1);
    expect(count('filter')).toBe(0);
    expect(count('boot')).toBe(Number.POSITIVE_INFINITY);
  });
});
