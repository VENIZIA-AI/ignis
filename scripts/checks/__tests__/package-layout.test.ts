import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Every framework package keeps the same root: nothing missing, nothing extra. */

const ROOT = join(import.meta.dir, '..', '..', '..');
const PACKAGES = readdirSync(join(ROOT, 'packages')).sort();
const REQUIRED = [
  '.configs',
  'LICENSE.md',
  'Makefile',
  'README.md',
  'package.json',
  'src',
  'tsconfig.json',
];
/** The one package whose root holds a folder besides `src`: the lint presets Bun reads by file. */
const EXTRA_ROOT: Record<string, string[]> = { 'dev-configs': ['linters'] };

const FILES = [
  'README.md',
  'LICENSE.md',
  'dist',
  '!**/__tests__',
  '!**/*.d.ts.map',
  '!**/*.tsbuildinfo',
];

const trackedRootOf = (opts: { name: string }): string[] => {
  const listed = Bun.spawnSync(['git', 'ls-files', `packages/${opts.name}`], {
    cwd: ROOT,
  }).stdout.toString();
  const prefix = `packages/${opts.name}/`;

  return [
    ...new Set(
      listed
        .trim()
        .split('\n')
        .map((path) => path.slice(prefix.length).split('/')[0]),
    ),
  ].sort();
};

describe('package layout', () => {
  test.each(PACKAGES)('%s tracks exactly the shared root entries', (name) => {
    expect(trackedRootOf({ name })).toEqual([...REQUIRED, ...(EXTRA_ROOT[name] ?? [])].sort());
  });

  test('no bunfig.toml is tracked', () => {
    const listed = Bun.spawnSync(['git', 'ls-files', '*bunfig.toml'], {
      cwd: ROOT,
    }).stdout.toString();

    expect(listed.trim()).toBe('');
  });

  test.each(PACKAGES)('%s has a test script that loads the temp preload', async (name) => {
    const manifest = await Bun.file(join(ROOT, 'packages', name, 'package.json')).json();

    expect(manifest.scripts.test).toContain(
      name === 'dev-configs'
        ? '--preload ./src/testing/tmpdir-preload.ts'
        : '--preload @venizia/dev-configs/testing/tmpdir-preload',
    );
  });

  test.each(PACKAGES)('%s publishes the shared files list', async (name) => {
    const manifest = await Bun.file(join(ROOT, 'packages', name, 'package.json')).json();
    // dev-configs also ships its tsconfig bases, which consumers extend, and the lint preset files `bun lint` reads.
    const expected =
      name === 'dev-configs'
        ? [...FILES.slice(0, 3), 'src/tsconfig', 'linters', ...FILES.slice(3)]
        : FILES;

    expect(manifest.files).toEqual(expected);
  });

  test.each(PACKAGES)('%s runs force-update from the shared root script', async (name) => {
    const manifest = await Bun.file(join(ROOT, 'packages', name, 'package.json')).json();

    expect(manifest.scripts['force-update']).toBe('sh ../../scripts/build/force-update.sh');
  });
});
