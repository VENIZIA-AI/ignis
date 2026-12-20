import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, resolve } from 'node:path';

const PACKAGE_DIRECTORY = resolve(__dirname, '..', '..', '..');

const ROOT_BARREL = resolve(PACKAGE_DIRECTORY, 'src', 'index.ts');

/** Top-level static `import`/`export ... from` specifiers. `import type` is erased at build and a dynamic `import()` or `require()` inside a function is lazy - both stay out on purpose. `#src/` is the package's own `src` alias. */
const STATIC_SPECIFIER = /^(?:import|export)\s(?!type\s)[^;]*?\sfrom\s+['"]([^'"]+)['"]/gm;

const BARE_IMPORT = /^import\s+['"]([^'"]+)['"]/gm;

const packageNameOf = (specifier: string): string => {
  const segments = specifier.split('/');

  return specifier.startsWith('@') ? `${segments[0]}/${segments[1]}` : segments[0];
};

const resolveRelative = (opts: { from: string; specifier: string }): string | undefined => {
  const base = resolve(dirname(opts.from), opts.specifier);
  const candidates = [base, `${base}.ts`, resolve(base, 'index.ts')];

  return candidates.find((candidate) => {
    return candidate.endsWith('.ts') && existsSync(candidate);
  });
};

/** Every bare package the root barrel loads at import time, following relative imports transitively. */
const collectLoadTimePackages = (opts: { entry: string }): Set<string> => {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const queue = [opts.entry];

  while (queue.length > 0) {
    const file = queue.pop()!;

    if (seen.has(file)) {
      continue;
    }

    seen.add(file);

    const source = readFileSync(file, 'utf8');
    const specifiers = [...source.matchAll(STATIC_SPECIFIER), ...source.matchAll(BARE_IMPORT)].map(
      (match) => {
        return match[1];
      },
    );

    for (const specifier of specifiers) {
      const isRelative = specifier.startsWith('.') || specifier.startsWith('#src/');

      if (!isRelative && !specifier.startsWith('node:') && !builtinModules.includes(specifier)) {
        packages.add(packageNameOf(specifier));
      }

      if (!isRelative) {
        continue;
      }

      const target = specifier.startsWith('#src/')
        ? resolve(PACKAGE_DIRECTORY, 'src', specifier.slice('#src/'.length))
        : specifier;
      const next = resolveRelative({ from: file, specifier: target });

      if (next) {
        queue.push(next);
      }
    }
  }

  return packages;
};

describe('helpers manifest - the root barrel declares everything it loads', () => {
  test('every package the root barrel imports at load time is a dependency or a peer', () => {
    const manifest = JSON.parse(readFileSync(resolve(PACKAGE_DIRECTORY, 'package.json'), 'utf8'));
    const declared = new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
    ]);

    const loaded = collectLoadTimePackages({ entry: ROOT_BARREL });
    const undeclared = [...loaded]
      .filter((name) => {
        return !declared.has(name);
      })
      .sort();

    expect(loaded.size).toBeGreaterThan(2);
    expect(undeclared).toEqual([]);
  });

  test('the walker sees through a relative re-export chain (positive control)', () => {
    const loaded = collectLoadTimePackages({ entry: ROOT_BARREL });

    expect(loaded.has('@venizia/ignis-inversion')).toBe(true);
    expect(loaded.has('zod')).toBe(true);
  });

  // Optional peers: an app that never builds a Redis client or an OpenAPI route installs neither.
  // The set is pinned whole - naming only the two absences would miss a third peer creeping back in
  // through a re-exported sub-path.
  test('the root barrel loads exactly three packages at import time', () => {
    const loaded = collectLoadTimePackages({ entry: ROOT_BARREL });

    expect([...loaded].sort()).toEqual(['@venizia/ignis-inversion', 'reflect-metadata', 'zod']);
  });
});
