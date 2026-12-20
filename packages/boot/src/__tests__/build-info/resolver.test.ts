import { BuildInfoEnvironmentKeys, BuildInfoResolver } from '#src/build-info/index';
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Every key the resolver reads, so a key added later is cleaned up here without a second list. */
const ENV_KEYS = [
  ...BuildInfoEnvironmentKeys.VERSION,
  ...BuildInfoEnvironmentKeys.COMMIT,
  ...BuildInfoEnvironmentKeys.BRANCH,
  ...BuildInfoEnvironmentKeys.BUILT_AT,
];

/** `symbolic-ref` names the branch on every git, where `init --initial-branch` needs 2.28. A git variable from a hook, or a failed init, would leave git on the checkout that holds the folder: both are refused before the first write. */
const initRepository = async (opts: { root: string }): Promise<void> => {
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
  ]) {
    if (process.env[name] !== undefined) {
      throw new Error(`${name} is set | git would work on that repository, not on ${opts.root}`);
    }
  }

  await Bun.$`git init -q .`.cwd(opts.root).quiet();

  const result = await Bun.$`git rev-parse --absolute-git-dir`.cwd(opts.root).quiet().text();
  const gitDir = result.trim();

  if (realpathSync(gitDir) !== realpathSync(join(opts.root, '.git'))) {
    throw new Error(
      `git init did not make ${opts.root} a repository of its own | its git directory is ${gitDir}`,
    );
  }

  await Bun.$`git symbolic-ref HEAD refs/heads/stamped`.cwd(opts.root).quiet();
};

/** Every directory a test makes, removed once the file is done. */
const roots: string[] = [];

const makeRoot = (opts: { prefix: string }): string => {
  const root = mkdtempSync(join(tmpdir(), opts.prefix));
  roots.push(root);

  return root;
};

const manifestRoot = (opts: { name: string; version: string }): string => {
  const root = makeRoot({ prefix: 'ignis-build-info-' });
  writeFileSync(join(root, 'package.json'), JSON.stringify(opts));

  return root;
};

/**
 * A CI runner exports `GITHUB_SHA`, `CI_COMMIT_SHA` and friends for real, and the resolver would
 * read them - so every key is cleared BEFORE each test, not only after, and the runner's own
 * values are put back once the file is done.
 */
const inherited = new Map(
  ENV_KEYS.map((key) => {
    return [key, process.env[key]];
  }),
);

beforeEach(() => {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
});

afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }

  for (const [key, value] of inherited) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

describe('BuildInfoResolver.resolve', () => {
  test('the manifest supplies service and version when no CI variable does', async () => {
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const info = await BuildInfoResolver.getInstance().resolve({ root });

    expect(info.service).toBe('@nx/sale');
    expect(info.version).toBe('1.4.2');
  });

  /** CI knows the release tag; the manifest inside the image does not. */
  test('APP_BUILD_VERSION wins over the manifest version', async () => {
    process.env.APP_BUILD_VERSION = 'v9.9.9';
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const result = await BuildInfoResolver.getInstance().resolve({ root });
    expect(result.version).toBe('v9.9.9');
  });

  test('a provider-specific commit variable is read and shortened', async () => {
    process.env.CI_COMMIT_SHA = '0123456789abcdef0123456789abcdef01234567';
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const result = await BuildInfoResolver.getInstance().resolve({ root });
    expect(result.commit).toBe('0123456789ab');
  });

  test('APP_BUILD_COMMIT wins over a provider variable', async () => {
    process.env.CI_COMMIT_SHA = 'aaaaaaaaaaaa';
    process.env.APP_BUILD_COMMIT = 'bbbbbbbbbbbb';
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const result = await BuildInfoResolver.getInstance().resolve({ root });
    expect(result.commit).toBe('bbbbbbbbbbbb');
  });

  /** The `APP_ENV_` prefix is what a consumer's own pipeline already exports; it must outrank the rest. */
  test('APP_ENV_BUILD_VERSION outranks every other version variable', async () => {
    process.env.CI_COMMIT_TAG = 'from-ci';
    process.env.APP_BUILD_VERSION = 'from-app-build';
    process.env.APP_ENV_BUILD_VERSION = 'from-app-env';
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const result = await BuildInfoResolver.getInstance().resolve({ root });
    expect(result.version).toBe('from-app-env');
  });

  test('APP_ENV_BUILD_COMMIT_TAG outranks every other commit variable, and is shortened', async () => {
    process.env.CI_COMMIT_SHA = 'aaaaaaaaaaaa';
    process.env.APP_BUILD_COMMIT = 'bbbbbbbbbbbb';
    process.env.APP_ENV_BUILD_COMMIT_TAG = '0123456789abcdef';
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const result = await BuildInfoResolver.getInstance().resolve({ root });
    expect(result.commit).toBe('0123456789ab');
  });

  test('APP_ENV_BUILD_DATE outranks APP_BUILD_DATE', async () => {
    process.env.APP_BUILD_DATE = '2026-01-01T00:00:00.000Z';
    process.env.APP_ENV_BUILD_DATE = '2026-03-03T00:00:00.000Z';
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const result = await BuildInfoResolver.getInstance().resolve({ root });
    expect(result.builtAt).toBe('2026-03-03T00:00:00.000Z');
  });

  /** A directory with no manifest and no git is exactly a Distroless image; it must not throw. */
  test('nothing to read anywhere: every unknown field reads "unspecified"', async () => {
    const root = makeRoot({ prefix: 'ignis-build-info-bare-' });

    const info = await BuildInfoResolver.getInstance().resolve({ root });

    expect(info.service).toBe('unspecified');
    expect(info.version).toBe('unspecified');
    // `builtAt` is always knowable - it is the moment the resolver ran.
    expect(info.builtAt).not.toBe('unspecified');
  });

  /** `JSON.parse` types nothing: a manifest with a numeric `name` must not put a number in the stamp. */
  test('a manifest whose fields are the wrong type is ignored field by field', async () => {
    const root = makeRoot({ prefix: 'ignis-build-info-typed-' });
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 42, version: '1.4.2' }));

    const info = await BuildInfoResolver.getInstance().resolve({ root });

    expect(info.service).toBe('unspecified');
    expect(info.version).toBe('1.4.2');
  });

  /**
   * `git` must be read from `root`, never from the process cwd - a monorepo build runs the CLI from
   * the workspace root while the stamp belongs to the package. A real repository is built here so
   * the assertion does not depend on this checkout having a `.git`.
   */
  test('the commit and branch come from a repository at root, not from the cwd', async () => {
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });
    await initRepository({ root });
    // `-c` overrides keep this independent of the machine's identity and signing configuration.
    await Bun.$`git -c user.email=a@b -c user.name=t -c commit.gpgsign=false commit -q --allow-empty -m seed`
      .cwd(root)
      .quiet();

    const info = await BuildInfoResolver.getInstance().resolve({ root });

    expect(info.commit).toMatch(/^[0-9a-f]{12}$/);
    expect(info.branch).toBe('stamped');
  });

  /**
   * A repository with no commit is the load-bearing case for reading `exitCode`: `git rev-parse
   * --abbrev-ref HEAD` prints the literal `HEAD` on stdout AND exits 128, so a resolver that only
   * looked at stdout would stamp the branch as `HEAD`.
   */
  test('a repository with no commit yet leaves both fields unspecified', async () => {
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });
    await initRepository({ root });

    const info = await BuildInfoResolver.getInstance().resolve({ root });

    expect(info.commit).toBe('unspecified');
    expect(info.branch).toBe('unspecified');
  });

  test('APP_BUILD_DATE pins builtAt, so a reproducible build stays reproducible', async () => {
    process.env.APP_BUILD_DATE = '2026-01-01T00:00:00.000Z';
    const root = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const result = await BuildInfoResolver.getInstance().resolve({ root });
    expect(result.builtAt).toBe('2026-01-01T00:00:00.000Z');
  });
});

/** Writes `<dir>/node_modules/<name>/package.json`; `content` is written as it is when it is a string. */
const install = (opts: { dir: string; name: string; content: unknown }) => {
  const folder = join(opts.dir, 'node_modules', opts.name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, 'package.json'),
    typeof opts.content === 'string' ? opts.content : JSON.stringify(opts.content),
  );
};

describe('BuildInfoResolver.resolve: frameworks', () => {
  test('lists the installed version of each @venizia/* dependency and devDependency, in name order', async () => {
    const root = makeRoot({ prefix: 'ignis-build-info-' });
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({
        name: '@nx/sale',
        dependencies: { '@venizia/ignis': '^0.5.0', hono: '^5.0.1' },
        devDependencies: { '@venizia/dev-configs': '^0.5.0' },
      }),
    );
    install({ dir: root, name: '@venizia/ignis', content: { version: '0.5.0-29' } });
    install({ dir: root, name: '@venizia/dev-configs', content: { version: '0.5.0-17' } });
    install({ dir: root, name: 'hono', content: { version: '5.0.1' } });

    const info = await BuildInfoResolver.getInstance().resolve({ root });

    expect(info.frameworks).toEqual({
      '@venizia/dev-configs': '0.5.0-17',
      '@venizia/ignis': '0.5.0-29',
    });
    expect(Object.keys(info.frameworks)).toEqual(['@venizia/dev-configs', '@venizia/ignis']);
  });

  test('finds a package a parent directory hoisted', async () => {
    const parent = makeRoot({ prefix: 'ignis-build-info-' });
    const root = join(parent, 'apps', 'sale');
    mkdirSync(root, { recursive: true });
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: '@nx/sale', dependencies: { '@venizia/ignis-boot': '^0.5.0' } }),
    );
    install({ dir: parent, name: '@venizia/ignis-boot', content: { version: '0.5.0-21' } });

    const info = await BuildInfoResolver.getInstance().resolve({ root });

    expect(info.frameworks).toEqual({ '@venizia/ignis-boot': '0.5.0-21' });
  });

  test('leaves out a package that is not installed or has no readable version, and never throws', async () => {
    const root = makeRoot({ prefix: 'ignis-build-info-' });
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({
        dependencies: {
          '@venizia/missing': '^1.0.0',
          '@venizia/broken': '^1.0.0',
          '@venizia/numeric': '^1.0.0',
          '@venizia/fine': '^1.0.0',
        },
      }),
    );
    install({ dir: root, name: '@venizia/broken', content: '{ not json' });
    install({ dir: root, name: '@venizia/numeric', content: { version: 3 } });
    install({ dir: root, name: '@venizia/fine', content: { version: '1.0.0' } });

    const info = await BuildInfoResolver.getInstance().resolve({ root });

    expect(info.frameworks).toEqual({ '@venizia/fine': '1.0.0' });
  });

  test('is empty without a manifest, or with a manifest that names no @venizia/ package', async () => {
    const empty = makeRoot({ prefix: 'ignis-build-info-' });
    const plain = manifestRoot({ name: '@nx/sale', version: '1.4.2' });

    const withoutManifest = await BuildInfoResolver.getInstance().resolve({ root: empty });
    const withoutFrameworks = await BuildInfoResolver.getInstance().resolve({ root: plain });

    expect(withoutManifest.frameworks).toEqual({});
    expect(withoutFrameworks.frameworks).toEqual({});
  });
});
