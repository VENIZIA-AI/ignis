#!/usr/bin/env bun
/**
 * Loads every published sub-path the way a consumer's machine does: packed tarballs, installed into
 * an empty project, each package ALONE with its required peers plus the optional peers the manifest
 * grants that sub-path - under both the hoisted and the isolated linker.
 *
 * Two checks per sub-path: `import()` under Bun, and a `bun build --target=browser` for every entry
 * the purity gate claims. Inside the workspace every optional peer resolves, so a leak there is
 * invisible; here it fails on the line that pulls it.
 *
 * Usage: bun scripts/checks/clean-install/cli.ts [package ...] [--keep]
 */
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { PURITY_MANIFEST } from '../purity/manifest';
import { INSTALL_CLAIMS, InstallManifest } from './manifest';
import type { IInstallClaim, IInstallRow } from './manifest';

const REPOSITORY_ROOT = join(import.meta.dir, '../../..');
const WORKSPACE_SCOPE = '@venizia/';
const LINKERS = ['hoisted', 'isolated'];

interface ICheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

const run = async (opts: {
  command: string[];
  cwd: string;
}): Promise<{ ok: boolean; output: string }> => {
  const child = Bun.spawn(opts.command, { cwd: opts.cwd, stdout: 'pipe', stderr: 'pipe' });
  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { ok: status === 0, output: `${stderr}\n${stdout}` };
};

/** The line a reader needs: the first one naming what could not be found or loaded. */
const firstErrorLine = (opts: { output: string }): string => {
  const lines = opts.output.split('\n').map((line) => line.trim());
  const found = lines.find((line) =>
    /Cannot find|Could not resolve|not found|Error|error:/.test(line),
  );
  return (found ?? lines.find((line) => line.length > 0) ?? '').slice(0, 200);
};

export class CleanInstallChecks {
  /**
   * Node and Bun resolve a bare specifier from every ANCESTOR `node_modules`, and Node's `require` also
   * from `NODE_PATH` and `~/.node_modules` / `~/.node_libraries`. Any of them sitting above the gate
   * root would satisfy a missing peer and pass a leak - so each one found is a reason not to start.
   */
  static findStrayModuleRoots(opts: { root: string; home?: string; nodePath?: string }): string[] {
    const found: string[] = [];

    let directory = dirname(opts.root);
    while (true) {
      const candidate = join(directory, 'node_modules');
      if (existsSync(candidate)) {
        found.push(candidate);
      }

      const parent = dirname(directory);
      if (parent === directory) {
        break;
      }
      directory = parent;
    }

    const home = opts.home;
    if (home) {
      const globalFolders = ['.node_modules', '.node_libraries'].map((name) => join(home, name));
      found.push(...globalFolders.filter((folder) => existsSync(folder)));
    }

    const nodePaths = (opts.nodePath ?? '').split(':').filter((path) => path.length > 0);
    found.push(...nodePaths.map((path) => `NODE_PATH=${path}`));

    return found;
  }

  /**
   * Every `@venizia/*` entry of a sandbox's `bun.lock` that does NOT resolve to the tarball packed for
   * it. A registry copy of the same version reads `"name@0.2.0-44", ""`; a packed one reads
   * `"name@/abs/path.tgz"`. The sandboxed package itself must be present, or nothing was checked.
   */
  static findUnpinnedWorkspaceEntries(opts: {
    lock: string;
    tarballs: Map<string, string>;
    package: string;
  }): string[] {
    const parsed = Bun.JSONC.parse(opts.lock);
    const packages =
      typeof parsed === 'object' && parsed !== null && 'packages' in parsed ? parsed.packages : {};
    const problems: string[] = [];
    let sawPackage = false;

    const entries =
      typeof packages === 'object' && packages !== null ? Object.entries(packages) : [];
    for (const [key, value] of entries) {
      const resolution = Array.isArray(value) ? String(value[0]) : '';
      const at = resolution.indexOf('@', 1);
      const name = resolution.slice(0, at);
      if (!name.startsWith(WORKSPACE_SCOPE)) {
        continue;
      }

      sawPackage ||= name === opts.package;
      const spec = resolution.slice(at + 1);
      const tarball = opts.tarballs.get(name);
      if (!tarball || (spec !== tarball && spec !== `file:${tarball}`)) {
        problems.push(`${key} resolves to '${spec}', not the packed tarball`);
      }
    }

    if (!sawPackage) {
      problems.push(`${opts.package} is missing from bun.lock`);
    }

    return problems;
  }

  /**
   * Browser-claimed ESM entries no install row loads. The browser build runs only for an entry some
   * row's `import` target matches, so an unmatched one would be skipped without a word.
   */
  static findUnmatchedBrowserEntries(opts: {
    browserEntries: string[];
    rowEntries: string[];
  }): string[] {
    return opts.browserEntries.filter((entry) => !opts.rowEntries.includes(entry));
  }

  /**
   * True when the build is older than its source. The stamp is the newest file under `dist/`, not one
   * entry file: the build is incremental, so `tsc` re-emits only the files a change reaches.
   */
  static isBuildStale(opts: { newestSourceMs: number; newestDistMs?: number }): boolean {
    return opts.newestDistMs === undefined || opts.newestSourceMs > opts.newestDistMs;
  }
}

const newestFile = (opts: {
  directory: string;
  skip?: string;
}): { path: string; mtimeMs: number } | undefined => {
  if (!existsSync(opts.directory)) {
    return undefined;
  }

  let newest: { path: string; mtimeMs: number } | undefined;
  const files = readdirSync(opts.directory, { recursive: true, withFileTypes: true });
  for (const file of files) {
    if (!file.isFile()) {
      continue;
    }

    // A type-check pass rewrites `.tsbuildinfo` even when the emit after it fails, and it never ships.
    const path = join(file.parentPath, file.name);
    if (path.endsWith('.tsbuildinfo') || (opts.skip && path.includes(`/${opts.skip}/`))) {
      continue;
    }

    const { mtimeMs } = statSync(path);
    if (!newest || mtimeMs > newest.mtimeMs) {
      newest = { path, mtimeMs };
    }
  }

  return newest;
};

/** `make clean-install` does not build: a package whose `src/` moved on since its `dist/` fails here. */
const assertFreshBuild = (opts: { directories: string[] }): void => {
  const stale: string[] = [];

  for (const directory of opts.directories) {
    const packageDirectory = join(REPOSITORY_ROOT, 'packages', directory);
    const source = newestFile({ directory: join(packageDirectory, 'src'), skip: '__tests__' });
    const dist = newestFile({ directory: join(packageDirectory, 'dist') });
    if (
      source &&
      CleanInstallChecks.isBuildStale({
        newestSourceMs: source.mtimeMs,
        newestDistMs: dist?.mtimeMs,
      })
    ) {
      stale.push(`${directory} (${relative(REPOSITORY_ROOT, source.path)} is newer than dist/)`);
    }
  }

  if (stale.length > 0) {
    throw new Error(
      `[clean-install] stale build - run \`make build\` (or \`make <package>\`) first: ${stale.join(', ')}`,
    );
  }
};

const listPackageDirectories = (): string[] =>
  InstallManifest.assertEveryPackageClaimed({
    packages: InstallManifest.listPublished(),
    claims: INSTALL_CLAIMS,
  });

/** The package and every workspace package it reaches through dependencies or peers. */
const workspaceClosure = (opts: { directories: string[] }): string[] => {
  const byName = new Map<string, string>();
  const allDirectories = listPackageDirectories();
  for (const directory of allDirectories) {
    byName.set(InstallManifest.readPackage({ package: directory }).name, directory);
  }

  const reached = new Set<string>();
  const queue = [...opts.directories];
  while (queue.length > 0) {
    const directory = queue.pop()!;
    if (reached.has(directory)) {
      continue;
    }

    reached.add(directory);
    const manifest = InstallManifest.readPackage({ package: directory });
    const names = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
    ];
    for (const name of names) {
      const next = byName.get(name);
      if (next) {
        queue.push(next);
      }
    }
  }

  return [...reached];
};

const pack = async (opts: {
  directories: string[];
  into: string;
}): Promise<Map<string, string>> => {
  const tarballs = new Map<string, string>();

  for (const directory of opts.directories) {
    const packageDirectory = join(REPOSITORY_ROOT, 'packages', directory);
    const destination = join(opts.into, 'tarballs', directory);
    const packed = await run({
      command: ['bun', 'pm', 'pack', '--quiet', '--destination', destination],
      cwd: packageDirectory,
    });
    if (!packed.ok) {
      throw new Error(
        `[clean-install] bun pm pack failed in ${directory}: ${firstErrorLine(packed)}`,
      );
    }

    const produced = readdirSync(destination).filter((file) => file.endsWith('.tgz'));
    if (produced.length !== 1) {
      throw new Error(
        `[clean-install] expected one tarball for ${directory}, found ${produced.length}`,
      );
    }

    tarballs.set(
      InstallManifest.readPackage({ package: directory }).name,
      join(destination, produced[0]),
    );
  }

  return tarballs;
};

/** Entry file (repo-relative) -> the externals the purity gate grants it, for browser-claimed entries. */
const browserClaims = (): Map<string, string[]> =>
  new Map(
    PURITY_MANIFEST.filter((entry) => !entry.expectImpure).map((entry) => [
      entry.entry,
      entry.external ?? [],
    ]),
  );

/** Browser-claimed entries a browser bundler picks: the `import` target of some sub-path. */
const browserEsmEntries = (opts: { packages: string[] }): string[] =>
  PURITY_MANIFEST.filter((entry) => !entry.expectImpure && opts.packages.includes(entry.package))
    .map((entry) => entry.entry)
    .filter((entry) =>
      opts.packages.some((directory) =>
        Object.values(InstallManifest.readPackage({ package: directory }).exports ?? {}).some(
          (target) =>
            typeof target === 'object' &&
            target.default !== undefined &&
            join('packages', directory, target.default) === entry,
        ),
      ),
    );

/** Repository-relative file a row's `import()` loads. */
const rowEntry = (opts: { row: IInstallRow }): string | undefined => {
  const target = InstallManifest.readPackage({ package: opts.row.package }).exports?.[
    opts.row.subpath
  ];
  const file = typeof target === 'string' ? target : target?.default;
  return file ? join('packages', opts.row.package, file) : undefined;
};

const checkRow = async (opts: {
  row: IInstallRow;
  sandbox: string;
  browser: Map<string, string[]>;
}): Promise<ICheckResult[]> => {
  const { row, sandbox, browser } = opts;
  const checks: Array<Promise<ICheckResult>> = [];

  const attempt = async (name: string, command: string[]): Promise<ICheckResult> => {
    const result = await run({ command, cwd: sandbox });
    return { name, ok: result.ok, detail: result.ok ? '' : firstErrorLine(result) };
  };

  checks.push(attempt('bun', ['bun', '-e', `await import('${row.specifier}')`]));

  const entryPath = rowEntry({ row });
  const externals = entryPath ? browser.get(entryPath) : undefined;
  if (externals) {
    const entryFile = join(sandbox, `entry-${row.subpath.replace(/[^a-z0-9]/gi, '_')}.ts`);
    writeFileSync(
      entryFile,
      `import * as loaded from '${row.specifier}';\nconsole.log(Object.keys(loaded).length);\n`,
    );
    const externalFlags = externals.flatMap((name) => ['--external', name]);
    checks.push(
      attempt('browser', [
        'bun',
        'build',
        relative(sandbox, entryFile),
        '--target=browser',
        '--outdir',
        join(sandbox, 'browser-out'),
        ...externalFlags,
      ]),
    );
  }

  return Promise.all(checks);
};

/** The version range a workspace package declares for a peer, so the sandbox installs what a consumer would. */
const findPeerRange = (opts: { name: string; directories: string[] }): string => {
  for (const directory of opts.directories) {
    const range = InstallManifest.readPackage({ package: directory }).peerDependencies?.[opts.name];
    if (range) {
      return range;
    }
  }

  throw new Error(`[clean-install] no workspace package declares '${opts.name}' as a peer`);
};

/**
 * The type phase. One sandbox per package and linker holds the tarballs and the required peers, plus the
 * claim's `peers` and no HTTP layer. Each sub-path is a one-line fixture compiled by `bun check` with
 * `skipLibCheck` false, so its own declarations are read. The control sub-path leaks by design and must
 * fail: a phase whose control passes would pass anything.
 */
const checkTypes = async (opts: {
  claim: IInstallClaim;
  directories: string[];
  root: string;
  tarballs: Map<string, string>;
  overrides: Record<string, string>;
}): Promise<{ checks: number; failures: string[] }> => {
  const { claim, types } = { claim: opts.claim, types: opts.claim.types };
  const failures: string[] = [];
  let checks = 0;
  if (!types) {
    return { checks, failures };
  }

  const manifest = InstallManifest.readPackage({ package: claim.package });
  for (const linker of LINKERS) {
    const sandbox = mkdtempSync(join(opts.root, `${claim.package}-types-${linker}-`));
    const dependencies = {
      [manifest.name]: `file:${opts.tarballs.get(manifest.name)}`,
      ...InstallManifest.getRequiredPeers({ manifest }),
      ...Object.fromEntries(
        types.peers.map((name) => [name, findPeerRange({ name, directories: opts.directories })]),
      ),
      '@types/bun': '^1.4.5',
    };
    writeFileSync(
      join(sandbox, 'package.json'),
      JSON.stringify(
        { name: 'clean-install-types', private: true, dependencies, overrides: opts.overrides },
        null,
        2,
      ),
    );
    writeFileSync(
      join(sandbox, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          target: 'esnext',
          module: 'esnext',
          moduleResolution: 'bundler',
          skipLibCheck: false,
          noEmit: true,
          types: ['bun'],
        },
        include: ['fixture-*.ts'],
      }),
    );

    const installed = await run({
      command: ['bun', 'install', `--linker=${linker}`],
      cwd: sandbox,
    });
    if (!installed.ok) {
      failures.push(`${manifest.name} (${linker}) types install: ${firstErrorLine(installed)}`);
      continue;
    }

    for (const subpath of [...types.subpaths, types.control]) {
      const specifier = subpath === '.' ? manifest.name : `${manifest.name}${subpath.slice(1)}`;
      const fixture = `fixture-${subpath.replace(/[^a-z0-9]/gi, '_')}.ts`;
      writeFileSync(join(sandbox, fixture), `import '${specifier}';\n`);
      const result = await run({ command: ['bun', 'check', '--no-script', fixture], cwd: sandbox });
      const isControl = subpath === types.control;
      checks += 1;
      const ok = result.ok !== isControl;
      console.log(
        `  ${ok ? '✓' : '✗'} ${specifier.padEnd(48)} ${linker.padEnd(8)} types ${isControl ? 'control ' : ''}${result.ok ? 'compiles' : 'fails'}`,
      );
      if (!ok) {
        failures.push(
          isControl
            ? `${specifier} [${linker}] types control: it compiled without the HTTP layer, so the phase cannot see a leak`
            : `${specifier} [${linker}] types: ${firstErrorLine(result)}`,
        );
      }
    }
  }

  return { checks, failures };
};

const main = async (): Promise<number> => {
  const args = process.argv.slice(2);
  const keep = args.includes('--keep');
  const tokens = args.filter((arg) => !arg.startsWith('--'));

  const claims =
    tokens.length > 0
      ? INSTALL_CLAIMS.filter((claim) => tokens.includes(claim.package))
      : INSTALL_CLAIMS;
  if (claims.length === 0) {
    throw new Error(`[clean-install] no claim matches ${tokens.join(', ')}`);
  }

  const rows = InstallManifest.deriveRows({ claims });
  const rowPackages = [...new Set(rows.map((row) => row.package))];
  if (rowPackages.length === 0) {
    console.log('[clean-install] no runtime sub-path to load for this package - nothing to check.');
    return 0;
  }

  const unmatched = CleanInstallChecks.findUnmatchedBrowserEntries({
    browserEntries: browserEsmEntries({ packages: rowPackages }),
    rowEntries: rows.flatMap((row) => rowEntry({ row }) ?? []),
  });
  if (unmatched.length > 0) {
    throw new Error(
      `[clean-install] browser-claimed ESM entries no row loads, so their browser build would be skipped: ${unmatched.join(', ')}`,
    );
  }

  const directories = workspaceClosure({ directories: rowPackages });
  assertFreshBuild({ directories });

  // The one sanctioned use of the system temp: a sandbox below the repository would resolve the
  // repository's node_modules and hide a missing peer. Removed in the finally below; tmp-leak lists it.
  const root = mkdtempSync(join(tmpdir(), 'ignis-clean-install-'));
  const failures: string[] = [];
  let checkCount = 0;

  try {
    const strayRoots = CleanInstallChecks.findStrayModuleRoots({
      root,
      home: process.env.HOME,
      nodePath: process.env.NODE_PATH,
    });
    if (strayRoots.length > 0) {
      throw new Error(
        `[clean-install] module roots outside the sandboxes would satisfy a missing peer - remove them first: ${strayRoots.join(', ')}`,
      );
    }

    const tarballs = await pack({ directories, into: root });
    const overrides = Object.fromEntries(
      [...tarballs].map(([name, file]) => [name, `file:${file}`]),
    );
    const browser = browserClaims();

    // One sandbox per package, linker and set of granted peers: rows that need the same install share it.
    const groups = new Map<string, IInstallRow[]>();
    for (const row of rows) {
      for (const linker of LINKERS) {
        const key = `${row.package}|${linker}|${row.extras.join(',')}`;
        groups.set(key, [...(groups.get(key) ?? []), row]);
      }
    }

    const groupEntries = [...groups];
    for (const [key, groupRows] of groupEntries) {
      const [directory, linker, extrasText] = key.split('|');
      const manifest = InstallManifest.readPackage({ package: directory });
      const extras = extrasText ? extrasText.split(',') : [];
      const peerRanges = manifest.peerDependencies ?? {};

      const sandbox = mkdtempSync(join(root, `${directory}-${linker}-`));
      const dependencies = {
        [manifest.name]: `file:${tarballs.get(manifest.name)}`,
        ...InstallManifest.getRequiredPeers({ manifest }),
        ...Object.fromEntries(extras.map((name) => [name, peerRanges[name]])),
      };
      writeFileSync(
        join(sandbox, 'package.json'),
        JSON.stringify(
          { name: 'clean-install-sandbox', private: true, dependencies, overrides },
          null,
          2,
        ),
      );

      const installed = await run({
        command: ['bun', 'install', `--linker=${linker}`],
        cwd: sandbox,
      });
      if (!installed.ok) {
        failures.push(
          `${manifest.name} (${linker}, +${extras.join(' ') || 'none'}) install: ${firstErrorLine(installed)}`,
        );
        continue;
      }

      // `overrides` is what swaps each registry `@venizia/*` for its tarball; if bun ever stops
      // honouring it, the same version comes from the registry and every check tests the wrong code.
      const unpinned = CleanInstallChecks.findUnpinnedWorkspaceEntries({
        lock: await Bun.file(join(sandbox, 'bun.lock')).text(),
        tarballs,
        package: manifest.name,
      });
      checkCount += 1;
      for (const problem of unpinned) {
        failures.push(`${manifest.name} [${linker}] lock-pin: ${problem}`);
      }

      // A consumer reads `type` and `sideEffects` from the nearest package.json, so the marker file is
      // checked directly.
      const exportsImportIntoEsm = Object.values(manifest.exports ?? {}).some(
        (target) => typeof target === 'object' && target.default?.startsWith('./dist/esm/'),
      );
      if (exportsImportIntoEsm) {
        const markerPath = join(
          sandbox,
          'node_modules',
          manifest.name,
          'dist',
          'esm',
          'package.json',
        );
        const marker: { type?: string } = await Bun.file(markerPath)
          .json()
          .catch(() => ({}));
        checkCount += 1;
        if (marker.type !== 'module') {
          failures.push(
            `${manifest.name} [${linker}] esm-marker: dist/esm/package.json does not declare "type": "module"`,
          );
        }
      }

      for (const row of groupRows) {
        const results = await checkRow({ row, sandbox, browser });
        checkCount += results.length;
        const failed = results.filter((result) => !result.ok);
        const marks = results
          .map((result) => `${result.name} ${result.ok ? 'ok' : 'FAIL'}`)
          .join('  ');
        console.log(
          `  ${failed.length ? '✗' : '✓'} ${row.specifier.padEnd(48)} ${linker.padEnd(8)} ${marks}`,
        );
        for (const result of failed) {
          failures.push(`${row.specifier} [${linker}] ${result.name}: ${result.detail}`);
        }
      }
    }

    for (const claim of claims.filter((entry) => entry.types)) {
      const typed = await checkTypes({ claim, directories, root, tarballs, overrides });
      checkCount += typed.checks;
      failures.push(...typed.failures);
    }
  } finally {
    if (keep) {
      console.log(`\n[clean-install] sandboxes kept at ${root}`);
    } else {
      rmSync(root, { recursive: true, force: true });
    }
  }

  if (failures.length > 0) {
    console.error(`\n[clean-install] ${failures.length} of ${checkCount} checks failed:`);
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    return 1;
  }

  console.log(`\n[clean-install] ${checkCount} checks passed across ${rows.length} sub-paths.`);
  return 0;
};

if (import.meta.main) {
  process.exit(await main());
}
