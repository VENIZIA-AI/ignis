import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * `@venizia/dev-configs/linters` and `/linters/house-plugin` are what `bun lint` loads for every project, so they
 * must not pull in ESLint, `typescript-eslint` or a plugin of theirs: that costs about a second per run, and a
 * project that does not install them would fail to load the config. Nothing in the type system guards it, since one
 * runtime import in any module an entry reaches brings ESLint back. The check loads each built entry in a fresh process
 * and lists every module that process loaded. It reads the build output as it is; it builds nothing.
 */

const DEV_CONFIGS_DIR = resolve(import.meta.dir, '..', '..', '..', 'packages', 'dev-configs');

const ENTRIES = [
  { subpath: './linters', file: join(DEV_CONFIGS_DIR, 'dist', 'linters', 'index.js') },
  {
    subpath: './linters/house-plugin',
    file: join(DEV_CONFIGS_DIR, 'dist', 'linters', 'house-plugin.js'),
  },
];

const ESLINT_PATH_MARKERS = ['/eslint', 'typescript-eslint', '@typescript-eslint', 'eslint-plugin'];

const LOADED_MODULES_PROBE =
  'require(process.env.PROBE_ENTRY); process.stdout.write(JSON.stringify(Object.keys(require.cache)));';

const loadedModules = (opts: { entry: string }): string[] => {
  const child = Bun.spawnSync({
    cmd: [process.execPath, '-e', LOADED_MODULES_PROBE],
    env: { ...process.env, PROBE_ENTRY: opts.entry },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(child.exitCode, child.stderr.toString()).toBe(0);

  return JSON.parse(child.stdout.toString());
};

for (const { subpath, file } of ENTRIES) {
  describe(`@venizia/dev-configs/${subpath.slice(2)}`, () => {
    test('the export map points at the entry the check loads', () => {
      const manifest = JSON.parse(readFileSync(join(DEV_CONFIGS_DIR, 'package.json'), 'utf8'));
      const target = manifest.exports[subpath].default;
      expect(resolve(DEV_CONFIGS_DIR, target)).toBe(file);
    });

    test('loads no ESLint module', () => {
      const modules = loadedModules({ entry: file });
      expect(modules.length).toBeGreaterThan(1);

      const eslintModules = modules.filter((path) => {
        return ESLINT_PATH_MARKERS.some((marker) => {
          return path.includes(marker);
        });
      });
      const sample = eslintModules.slice(0, 3).join(', ');
      expect(
        eslintModules.length,
        `${eslintModules.length} ESLint modules reached from ${subpath}, e.g. ${sample}`,
      ).toBe(0);
    });
  });
}
