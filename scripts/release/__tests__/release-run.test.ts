import { describe, expect, test } from 'bun:test';
import type { TReleaseMode } from '../release-constants';
import { ReleaseTracks } from '../release-track';
import type { IPlanEntry } from '../release-plan-input';
import { type IReleasePorts, ReleaseRun } from '../release-run';

const TARBALLS = '/work/release-tarballs';

interface IFakePackage {
  name: string;
  version: string;
  siblings: string[];
  third?: Record<string, string>;
}

/** The workspace, the registry and the remote of a release, in memory. `run` answers the commands the script issues. */
class FakeWorld {
  disk = new Map<string, IFakePackage>();
  origin = new Map<string, string>();
  npm = new Set<string>();
  tags = new Map<string, string>();
  commits: Array<{
    sha: string;
    subject: string;
    dir: string;
    version: string;
    pushed: boolean;
    /** What `git add --` staged from the root before the commit (the dated version folder). */
    staged: string[];
  }> = [];
  /** The versions whose folder `changelogs/<version>/log.md` the project has: the stamp script prints its path. */
  folders = new Set<string>();
  /** The `--date` of every `stamp-release.ts` call. */
  stamped: string[] = [];
  private staged: string[] = [];
  calls: string[] = [];
  logs: string[] = [];
  highest = new Map<string, string>();
  /** How many `npm dist-tag add` calls of a package still fail (with a reason on stderr) before one answers. */
  distTagFailures = new Map<string, number>();
  /** Whether `bun install --lockfile-only` changes bun.lock: `git diff --quiet -- bun.lock` then exits 1. */
  lockChanges = false;
  /** What `sync-next-tag.ts` writes on stderr when it fails (exit 1); empty means it succeeds. */
  syncFailure = '';
  packed = new Map<string, Record<string, unknown>>();
  faults = {
    publish: new Set<string>(),
    pushFor: new Set<string>(),
    tagPushFor: new Set<string>(),
    wait: new Set<string>(),
    protocolLeak: new Set<string>(),
    stalePin: new Set<string>(),
    corruptSha: false,
    wrongBump: new Set<string>(),
  };
  publishes: string[] = [];
  /**
   * The registry lists a version minutes after a publish (measured in this repository): with `packumentLag` on, a version
   * published by the running process is not visible to `isPublished` until `checkout()` (a later dispatch).
   */
  packumentLag = false;
  private visible = new Set<string>();
  /** The branch of every `git push origin HEAD:<branch>`, in order. */
  pushedTo: string[] = [];
  /** The `--tag` of every `npm publish`, by package. */
  distTags = new Map<string, string>();
  private shaReads = 0;

  constructor() {
    this.add({
      dir: 'inversion',
      name: '@venizia/ignis-inversion',
      version: '0.4.4',
      siblings: [],
    });
    this.add({
      dir: 'helpers',
      name: '@venizia/ignis-helpers',
      version: '0.4.5',
      siblings: ['inversion'],
    });
    this.add({
      dir: 'kernel',
      name: '@venizia/ignis-kernel',
      version: '0.4.5',
      siblings: ['helpers'],
    });
    this.add({
      dir: 'connectors',
      name: '@venizia/ignis-connectors',
      version: '0.4.5',
      siblings: ['kernel', 'helpers'],
      third: { zod: '^4.0.0' },
    });
    this.add({
      dir: 'core-server',
      name: '@venizia/ignis',
      version: '0.4.5',
      siblings: ['connectors', 'kernel'],
    });
    for (const [dir, pkg] of this.disk) {
      this.origin.set(dir, pkg.version);
      this.npm.add(`${pkg.name}@${pkg.version}`);
      this.visible.add(`${pkg.name}@${pkg.version}`);
    }
  }

  private add(opts: { dir: string } & IFakePackage): void {
    const { dir, ...pkg } = opts;
    this.disk.set(dir, pkg);
  }

  /** What a fresh runner sees: the files of the remote, no local commits. */
  checkout(): void {
    for (const [dir, pkg] of this.disk) {
      pkg.version = this.origin.get(dir) ?? pkg.version;
    }
    this.commits = this.commits.filter((commit) => commit.pushed);
    this.visible = new Set(this.npm);
  }

  dirOf(name: string): string {
    return [...this.disk].find(([, pkg]) => pkg.name === name)?.[0] ?? '';
  }

  static bump(opts: { version: string; mode: string }): string {
    const [core, pre] = opts.version.split('-');
    const [major, minor, patch] = core.split('.').map(Number);
    if (opts.mode === 'prerelease') {
      return pre === undefined ? `${major}.${minor}.${patch + 1}-0` : `${core}-${Number(pre) + 1}`;
    }
    if (opts.mode === 'patch') {
      return pre === undefined ? `${major}.${minor}.${patch + 1}` : core;
    }
    if (opts.mode === 'minor') {
      return `${major}.${minor + 1}.0`;
    }
    return `${major + 1}.0.0`;
  }

  ports(): IReleasePorts {
    return {
      run: async (opts) => this.run(opts),
      readManifest: async ({ dir }) => {
        const pkg = this.disk.get(dir);
        if (!pkg) {
          throw new Error(`no package ${dir}`);
        }
        return { name: pkg.name, version: pkg.version };
      },
      sha256: async ({ path }) => {
        this.shaReads += 1;
        return this.faults.corruptSha && this.shaReads > 1 ? `other-${path}` : `sha-${path}`;
      },
      registry: {
        isPublished: async ({ packageName, version }) =>
          (this.packumentLag ? this.visible : this.npm).has(`${packageName}@${version}`),
        waitForTarball: async ({ packageName, version }) => {
          this.calls.push(`wait ${packageName}@${version}`);
          if (this.faults.wait.has(`${packageName}@${version}`)) {
            throw new Error(`${packageName}@${version} never answered 200`);
          }
        },
      },
      log: (line) => {
        this.logs.push(line);
      },
    };
  }

  private async run(opts: {
    command: string[];
    cwd?: string;
    allowFailure?: boolean;
  }): Promise<{ stdout: string; exitCode: number; stderr?: string }> {
    const { command, cwd } = opts;
    const dir = cwd?.replace(/^packages\//, '') ?? '';
    this.calls.push(`${cwd ? `[${dir}] ` : ''}${command.join(' ')}`);
    const ok = (stdout = '') => ({ stdout, exitCode: 0 });
    const fail = (message: string) => {
      if (opts.allowFailure) {
        return { stdout: '', exitCode: 1 };
      }
      throw new Error(message);
    };
    const [tool, verb] = command;
    const pkg = this.disk.get(dir);

    if (tool === 'npm' && verb === 'version' && pkg) {
      pkg.version = this.faults.wrongBump.has(dir)
        ? '9.9.9'
        : FakeWorld.bump({ version: pkg.version, mode: command[2] });
      return ok(pkg.version);
    }
    if (tool === 'bun' && verb === 'pm' && pkg) {
      const file = command[command.indexOf('--filename') + 1];
      const dependencies: Record<string, string> = { ...pkg.third };
      for (const sibling of pkg.siblings) {
        const target = this.disk.get(sibling);
        const stale = this.faults.stalePin.has(`${dir}:${sibling}`);
        dependencies[target?.name ?? sibling] = this.faults.protocolLeak.has(dir)
          ? 'workspace:*'
          : stale
            ? '0.0.0'
            : (target?.version ?? '');
      }
      this.packed.set(file, { name: pkg.name, version: pkg.version, dependencies });
      return ok();
    }
    if (tool === 'tar') {
      return ok(JSON.stringify(this.packed.get(command[2])));
    }
    if (tool === 'npm' && verb === 'publish') {
      const file = command[2];
      const manifest = this.packed.get(file) as { name: string; version: string };
      const key = `${manifest.name}@${manifest.version}`;
      if (this.faults.publish.has(key)) {
        return fail(`publish of ${key} rejected`);
      }
      this.npm.add(key);
      this.publishes.push(key);
      this.distTags.set(key, command[command.indexOf('--tag') + 1]);
      return ok(`+ ${key}`);
    }
    if (tool === 'npm' && verb === 'view') {
      const current = this.highest.get(command[3]);
      return current ? ok(current) : fail('no highest');
    }
    if (tool === 'npm' && verb === 'dist-tag') {
      const [name, version] = command[3].split(/@(?=[^@]*$)/);
      const remaining = this.distTagFailures.get(name) ?? 0;
      if (remaining > 0) {
        this.distTagFailures.set(name, remaining - 1);
        return { stdout: '', exitCode: 1, stderr: 'npm error code E429 too many requests' };
      }
      this.highest.set(name, version);
      return ok();
    }
    if (tool === 'bun' && verb === 'scripts/release/sync-next-tag.ts' && this.syncFailure) {
      return { stdout: '', exitCode: 1, stderr: this.syncFailure };
    }
    if (tool === 'bun' && verb === 'scripts/release/stamp-release.ts') {
      const version = command[command.indexOf('--version') + 1];
      this.stamped.push(command[command.indexOf('--date') + 1]);
      return ok(this.folders.has(version) ? `/work/docs/changelogs/${version}/log.md` : '');
    }
    if (tool === 'git' && verb === 'diff' && command.at(-1) === 'bun.lock') {
      return this.lockChanges ? { stdout: '', exitCode: 1 } : ok();
    }
    if (tool === 'git' && verb === 'add' && command[2] === '--') {
      this.staged.push(command[3]);
      return ok();
    }
    if (tool === 'git' && verb === 'commit' && pkg) {
      this.commits.push({
        sha: `sha${this.commits.length + 1}`,
        subject: command[3],
        dir,
        version: pkg.version,
        pushed: false,
        staged: this.staged,
      });
      this.staged = [];
      return ok();
    }
    if (tool === 'git' && verb === 'push' && command[3]?.startsWith('HEAD')) {
      this.pushedTo.push(command[3].replace('HEAD:', ''));
      const last = [...this.commits].reverse().find((commit) => !commit.pushed);
      if (last && this.faults.pushFor.has(last.dir)) {
        return fail('push rejected: develop moved');
      }
      for (const commit of this.commits) {
        if (!commit.pushed) {
          commit.pushed = true;
          this.origin.set(commit.dir, commit.version);
        }
      }
      return ok();
    }
    if (tool === 'git' && verb === 'tag') {
      return ok();
    }
    if (tool === 'git' && verb === 'push') {
      const tag = command[3];
      if ([...this.faults.tagPushFor].some((entry) => tag.startsWith(`${entry}-v`))) {
        return fail('tag push rejected');
      }
      this.tags.set(tag, tag);
      return ok();
    }
    if (tool === 'git' && verb === 'ls-remote') {
      const tag = command[4].replace('refs/tags/', '');
      return ok(this.tags.has(tag) ? `abc\t${command[4]}` : '');
    }
    if (tool === 'git' && verb === 'log') {
      const needle = command[command.indexOf('--grep') + 1];
      const hit = [...this.commits].reverse().find((commit) => commit.subject.includes(needle));
      return ok(hit?.sha ?? '');
    }

    return ok();
  }

  /** How many times a publish of this package (by folder) succeeded, across every run on this world. */
  publishedCount(dir: string): number {
    const name = this.disk.get(dir)?.name;
    return this.publishes.filter((key) => key.startsWith(`${name}@`)).length;
  }
}

const entries = (...names: string[]): IPlanEntry[] =>
  names.map((name) => ({
    name,
    from:
      name === 'helpers' || name === 'kernel' || name === 'connectors' || name === 'core-server'
        ? '0.4.5'
        : '0.4.4',
  }));

const DATE = '2026-11-20';

const execute = (opts: {
  world: FakeWorld;
  plan?: IPlanEntry[];
  mode?: TReleaseMode;
  branch?: 'develop' | 'main';
  issue?: string;
}) =>
  ReleaseRun.execute({
    entries: opts.plan ?? entries('helpers', 'kernel', 'connectors'),
    mode: opts.mode ?? 'patch',
    branch:
      opts.branch ??
      ReleaseTracks.branchOf({ track: ReleaseTracks.ofMode({ mode: opts.mode ?? 'patch' }) }),
    issue: opts.issue ?? '638',
    tarballs: TARBALLS,
    date: DATE,
    ports: opts.world.ports(),
  });

const indexOfCall = (world: FakeWorld, text: string): number =>
  world.calls.findIndex((call) => call.includes(text));

describe('ReleaseRun.execute: a clean run', () => {
  test('releases every package of the plan, one commit and one tag each, on the registry', async () => {
    const world = new FakeWorld();
    const outcomes = await execute({ world });

    expect(
      outcomes.map((outcome) => `${outcome.name}:${outcome.state}:${outcome.version}`),
    ).toEqual(['helpers:published:0.4.6', 'kernel:published:0.4.6', 'connectors:published:0.4.6']);
    expect(world.commits.map((commit) => commit.subject)).toEqual([
      '[#638] chore(helpers): release v0.4.6 [patch]',
      '[#638] chore(kernel): release v0.4.6 [patch]',
      '[#638] chore(connectors): release v0.4.6 [patch]',
    ]);
    expect([...world.tags.keys()]).toEqual([
      'helpers-v0.4.6',
      'kernel-v0.4.6',
      'connectors-v0.4.6',
    ]);
    expect(world.npm.has('@venizia/ignis-kernel@0.4.6')).toBe(true);
    expect(world.npm.has('@venizia/ignis-inversion@0.4.6')).toBe(false);
  });

  test("moving 'highest' is tried again: a refusal or two does not leave it behind", async () => {
    const world = new FakeWorld();
    world.distTagFailures.set('@venizia/ignis-kernel', 2);
    await execute({ world });

    const attempts = world.calls.filter((call) =>
      call.includes('dist-tag add @venizia/ignis-kernel@0.4.6 highest'),
    );

    expect(attempts).toHaveLength(3);
    expect(world.highest.get('@venizia/ignis-kernel')).toBe('0.4.6');
    expect(world.logs.some((line) => line.includes("could not set the 'highest'"))).toBe(false);
  });

  test("a 'highest' that never moves is reported with the reason npm gave, and the run goes on", async () => {
    const world = new FakeWorld();
    world.distTagFailures.set('@venizia/ignis-kernel', 99);
    const outcomes = await execute({ world });

    const warning = world.logs.find((line) => line.includes("could not set the 'highest'"));

    const attempts = world.calls.filter((call) =>
      call.includes('dist-tag add @venizia/ignis-kernel@0.4.6 highest'),
    );

    expect(attempts).toHaveLength(3);
    expect(warning).toContain('@venizia/ignis-kernel after 3 attempts');
    expect(warning).toContain('E429 too many requests');
    expect(outcomes.map((outcome) => outcome.state)).toEqual([
      'published',
      'published',
      'published',
    ]);
  });

  test("a failed 'next' move is logged with the reason, and the run goes on", async () => {
    const world = new FakeWorld();
    world.syncFailure = 'WARNING: next is NOT at or above latest | npm error code E429';
    const outcomes = await execute({ world });

    const warning = world.logs.find((line) => line.includes("could not keep 'next'"));

    expect(warning).toContain('E429');
    expect(outcomes).toHaveLength(3);
  });

  test('prints the + line the driver reads, once per published package', async () => {
    const world = new FakeWorld();
    await execute({ world });

    expect(world.logs.filter((line) => line.startsWith('+ '))).toEqual([
      '+ @venizia/ignis-helpers@0.4.6',
      '+ @venizia/ignis-kernel@0.4.6',
      '+ @venizia/ignis-connectors@0.4.6',
    ]);
  });

  test('omits the issue prefix when no issue is given', async () => {
    const world = new FakeWorld();
    await ReleaseRun.execute({
      entries: entries('helpers'),
      mode: 'patch',
      branch: 'main',
      tarballs: TARBALLS,
      date: DATE,
      ports: world.ports(),
    });

    expect(world.commits[0].subject).toBe('chore(helpers): release v0.4.6 [patch]');
  });

  test('publishes the packed file with exactly these flags, under latest for a stable', async () => {
    const world = new FakeWorld();
    await execute({ world, plan: entries('kernel') });

    expect(world.calls).toContain(
      `npm publish ${TARBALLS}/kernel.tgz --access public --tag latest --ignore-scripts --provenance`,
    );
    expect(world.calls.filter((call) => call.startsWith('bun publish'))).toEqual([]);
  });

  test('publishes under next for a prerelease', async () => {
    const world = new FakeWorld();
    await execute({ world, plan: entries('kernel'), mode: 'prerelease' });

    expect(world.calls).toContain(
      `npm publish ${TARBALLS}/kernel.tgz --access public --tag next --ignore-scripts --provenance`,
    );
    expect(world.npm.has('@venizia/ignis-kernel@0.4.6-0')).toBe(true);
  });

  test('per package, the order is bump, pack, publish, wait, highest, next, commit, push, tag, push tag', async () => {
    const world = new FakeWorld();
    await execute({ world, plan: entries('kernel') });

    const order = [
      '[kernel] npm version patch',
      '[kernel] bun pm pack',
      'npm publish',
      'wait @venizia/ignis-kernel@0.4.6',
      'npm dist-tag add @venizia/ignis-kernel@0.4.6 highest',
      'sync-next-tag.ts --published @venizia/ignis-kernel@0.4.6 --tag latest',
      '[kernel] git commit',
      'git push origin HEAD:main',
      'git tag -a kernel-v0.4.6',
      'git push origin kernel-v0.4.6',
    ].map((text) => indexOfCall(world, text));

    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test('every package is published before any is committed, tagged or waited for', async () => {
    const world = new FakeWorld();
    await execute({ world });

    const lastPublish = world.calls.map((call) => call.startsWith('npm publish')).lastIndexOf(true);
    for (const text of [
      'wait @venizia/ignis-helpers@0.4.6',
      'dist-tag add',
      'sync-next-tag.ts',
      '[helpers] git commit',
      'git push origin HEAD:main',
      'git tag -a helpers-v0.4.6',
    ]) {
      expect(indexOfCall(world, text)).toBeGreaterThan(lastPublish);
    }
  });

  test('a sibling this run just published counts as on npm while the packument still lags', async () => {
    const world = new FakeWorld();
    world.packumentLag = true;

    const outcomes = await execute({ world });

    expect(outcomes.map((outcome) => `${outcome.name}:${outcome.state}`)).toEqual([
      'helpers:published',
      'kernel:published',
      'connectors:published',
    ]);
    expect([...world.tags.keys()]).toEqual([
      'helpers-v0.4.6',
      'kernel-v0.4.6',
      'connectors-v0.4.6',
    ]);
  });

  test('the next package is published without waiting for the tarball of the previous one', async () => {
    const world = new FakeWorld();
    await execute({ world });

    expect(indexOfCall(world, '[kernel] npm version')).toBeLessThan(
      indexOfCall(world, 'wait @venizia/ignis-helpers@0.4.6'),
    );
    expect(indexOfCall(world, '[connectors] npm version')).toBeLessThan(
      indexOfCall(world, 'wait @venizia/ignis-helpers@0.4.6'),
    );
  });

  test('then each package, in release order, is waited for, recorded and tagged before the next', async () => {
    const world = new FakeWorld();
    await execute({ world });

    expect(indexOfCall(world, 'git push origin helpers-v0.4.6')).toBeLessThan(
      indexOfCall(world, 'wait @venizia/ignis-kernel@0.4.6'),
    );
    expect(indexOfCall(world, 'git push origin kernel-v0.4.6')).toBeLessThan(
      indexOfCall(world, 'wait @venizia/ignis-connectors@0.4.6'),
    );
  });

  test('a later tarball pins the version this run gave its sibling', async () => {
    const world = new FakeWorld();
    await execute({ world });

    const connectors = world.packed.get(`${TARBALLS}/connectors.tgz`) as {
      dependencies: Record<string, string>;
    };
    expect(connectors.dependencies['@venizia/ignis-kernel']).toBe('0.4.6');
    expect(connectors.dependencies['@venizia/ignis-helpers']).toBe('0.4.6');
  });

  test('writes the VULCAN preset for core-server only, after its bump and before its pack', async () => {
    const world = new FakeWorld();
    await execute({ world, plan: entries('kernel', 'connectors', 'core-server') });

    const presets = world.calls.filter((call) => call.includes('vulcan-preset.ts'));
    expect(presets).toHaveLength(1);
    expect(indexOfCall(world, '[core-server] npm version')).toBeLessThan(
      indexOfCall(world, 'vulcan-preset.ts'),
    );
    expect(indexOfCall(world, 'vulcan-preset.ts')).toBeLessThan(
      indexOfCall(world, '[core-server] bun pm pack'),
    );
  });
});

describe('ReleaseRun.execute: what stops a package before it publishes', () => {
  test('an unresolved workspace protocol in the packed manifest', async () => {
    const world = new FakeWorld();
    world.faults.protocolLeak.add('kernel');

    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow(/workspace:/);
    expect(world.calls.some((call) => call.startsWith('npm publish'))).toBe(false);
  });

  test('a sibling pinned at a version other than the one this run gave it', async () => {
    const world = new FakeWorld();
    world.faults.stalePin.add('connectors:kernel');

    await expect(execute({ world })).rejects.toThrow(/ignis-kernel/);
    expect(world.npm.has('@venizia/ignis-connectors@0.4.6')).toBe(false);
  });

  test('a sibling outside the plan that is not on npm', async () => {
    const world = new FakeWorld();
    world.npm.delete('@venizia/ignis-inversion@0.4.4');

    await expect(execute({ world, plan: entries('helpers') })).rejects.toThrow(/ignis-inversion/);
    expect(world.calls.some((call) => call.startsWith('npm publish'))).toBe(false);
  });

  test('a tarball whose checksum changed between packing and publishing', async () => {
    const world = new FakeWorld();
    world.faults.corruptSha = true;

    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow(/sha256/);
    expect(world.calls.some((call) => call.startsWith('npm publish'))).toBe(false);
  });

  test('a package whose version in git is below the plan', async () => {
    const world = new FakeWorld();
    world.disk.get('kernel')!.version = '0.4.4';

    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow(/stale/);
    expect(world.calls.some((call) => call.startsWith('npm publish'))).toBe(false);
  });

  test('a package at a published, tagged version that is not the target of this plan', async () => {
    const world = new FakeWorld();
    world.disk.get('kernel')!.version = '0.4.9';
    world.origin.set('kernel', '0.4.9');
    world.npm.add('@venizia/ignis-kernel@0.4.9');
    world.tags.set('kernel-v0.4.9', 'kernel-v0.4.9');

    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow(
      /0\.4\.6.*stale|stale.*0\.4\.6/,
    );
    expect(world.calls.some((call) => call.startsWith('npm publish'))).toBe(false);
    expect(world.logs.filter((line) => line.startsWith('= '))).toEqual([]);
  });

  test('the same package at the target of the plan is skipped', async () => {
    const world = new FakeWorld();
    world.disk.get('kernel')!.version = '0.4.6';
    world.origin.set('kernel', '0.4.6');
    world.npm.add('@venizia/ignis-kernel@0.4.6');
    world.tags.set('kernel-v0.4.6', 'kernel-v0.4.6');

    const outcomes = await execute({ world, plan: entries('kernel') });

    expect(outcomes.map((outcome) => outcome.state)).toEqual(['skipped']);
  });

  test('the target depends on the mode: 0.4.6 is not the target of a minor', async () => {
    const world = new FakeWorld();
    world.disk.get('kernel')!.version = '0.4.6';
    world.origin.set('kernel', '0.4.6');
    world.npm.add('@venizia/ignis-kernel@0.4.6');
    world.tags.set('kernel-v0.4.6', 'kernel-v0.4.6');

    await expect(execute({ world, plan: entries('kernel'), mode: 'minor' })).rejects.toThrow(
      /0\.5\.0/,
    );
  });

  test('a package whose version in git is above the plan but not on npm', async () => {
    const world = new FakeWorld();
    world.disk.get('kernel')!.version = '0.4.6';

    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow(/not on npm/);
    expect(world.calls.some((call) => call.startsWith('npm publish'))).toBe(false);
  });
});

describe('ReleaseRun.execute: a run that stops', () => {
  test('a publish that fails at package k+1 leaves k commits, k tags and exactly those on npm', async () => {
    const world = new FakeWorld();
    world.faults.publish.add('@venizia/ignis-connectors@0.4.6');

    await expect(execute({ world })).rejects.toThrow(/connectors/);

    expect(world.commits.map((commit) => commit.dir)).toEqual(['helpers', 'kernel']);
    expect([...world.tags.keys()]).toEqual(['helpers-v0.4.6', 'kernel-v0.4.6']);
    expect(world.npm.has('@venizia/ignis-kernel@0.4.6')).toBe(true);
    expect(world.npm.has('@venizia/ignis-connectors@0.4.6')).toBe(false);
  });

  test('every package with a release commit is on npm', async () => {
    const world = new FakeWorld();
    world.faults.publish.add('@venizia/ignis-connectors@0.4.6');
    await expect(execute({ world })).rejects.toThrow();

    for (const commit of world.commits) {
      expect(world.npm.has(`${world.disk.get(commit.dir)!.name}@${commit.version}`)).toBe(true);
    }
  });

  test('a rejected push stops the run, never rebases, and names what is missing', async () => {
    const world = new FakeWorld();
    world.faults.pushFor.add('kernel');

    await expect(execute({ world })).rejects.toThrow(/push/);

    expect(world.calls.some((call) => /git (pull|rebase|fetch)/.test(call))).toBe(false);
    expect(world.npm.has('@venizia/ignis-kernel@0.4.6')).toBe(true);
    // Every package was published before the first record; the record stops at kernel, after helpers.
    expect(world.npm.has('@venizia/ignis-connectors@0.4.6')).toBe(true);
    expect(world.tags.has('helpers-v0.4.6')).toBe(true);
    expect(world.tags.has('kernel-v0.4.6')).toBe(false);
    expect(world.tags.has('connectors-v0.4.6')).toBe(false);
    expect(world.logs.join('\n')).toMatch(
      /@venizia\/ignis-kernel@0.4.6 is published.*release commit/,
    );
  });

  test('a tarball that never answers 200 stops before the commit and says so', async () => {
    const world = new FakeWorld();
    world.faults.wait.add('@venizia/ignis-kernel@0.4.6');

    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow(/never answered/);

    expect(world.commits).toEqual([]);
    expect(world.tags.size).toBe(0);
    expect(world.logs.join('\n')).toMatch(/published.*release commit.*tag/s);
  });

  test('a tag push that fails says the tag is missing and the commit is there', async () => {
    const world = new FakeWorld();
    world.faults.tagPushFor.add('kernel');

    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow(/tag push/);

    expect(world.commits).toHaveLength(1);
    expect(world.logs.join('\n')).toMatch(/kernel-v0.4.6/);
  });
});

describe('ReleaseRun.execute: dispatching the same plan again', () => {
  test('after a failure at package k+1, every package ends up released exactly once', async () => {
    const world = new FakeWorld();
    world.faults.publish.add('@venizia/ignis-connectors@0.4.6');
    await expect(execute({ world })).rejects.toThrow();

    world.faults.publish.clear();
    world.checkout();
    const outcomes = await execute({ world });

    expect(outcomes.map((outcome) => `${outcome.name}:${outcome.state}`)).toEqual([
      'helpers:skipped',
      'kernel:skipped',
      'connectors:published',
    ]);
    for (const dir of ['helpers', 'kernel', 'connectors']) {
      expect(world.publishedCount(dir)).toBe(1);
    }
    expect([...world.tags.keys()]).toEqual([
      'helpers-v0.4.6',
      'kernel-v0.4.6',
      'connectors-v0.4.6',
    ]);
    expect(world.logs.filter((line) => line.startsWith('= '))).toEqual([
      '= @venizia/ignis-helpers@0.4.6',
      '= @venizia/ignis-kernel@0.4.6',
    ]);
  });

  test('a publish that landed and a push that failed is recorded without publishing again', async () => {
    const world = new FakeWorld();
    world.faults.pushFor.add('kernel');
    await expect(execute({ world })).rejects.toThrow();

    world.faults.pushFor.clear();
    world.checkout();
    const outcomes = await execute({ world });

    // The first run had published all three before its record stopped at kernel: nothing is published twice.
    expect(outcomes.map((outcome) => `${outcome.name}:${outcome.state}`)).toEqual([
      'helpers:skipped',
      'kernel:healed',
      'connectors:healed',
    ]);
    expect(world.publishedCount('kernel')).toBe(1);
    expect(world.publishedCount('connectors')).toBe(1);
    expect(world.tags.has('kernel-v0.4.6')).toBe(true);
    expect(world.tags.has('connectors-v0.4.6')).toBe(true);
    expect(world.commits.filter((commit) => commit.dir === 'kernel' && commit.pushed)).toHaveLength(
      1,
    );
  });

  test('a commit that is pushed with its tag missing gets the tag on that commit, and nothing is published', async () => {
    const world = new FakeWorld();
    world.faults.tagPushFor.add('kernel');
    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow();

    world.faults.tagPushFor.clear();
    world.checkout();
    const outcomes = await execute({ world, plan: entries('kernel') });

    expect(outcomes.map((outcome) => outcome.state)).toEqual(['healed']);
    expect(world.publishedCount('kernel')).toBe(1);
    expect(world.tags.has('kernel-v0.4.6')).toBe(true);
    expect(world.calls.some((call) => /git tag -a kernel-v0.4.6 .* sha\d+/.test(call))).toBe(true);
  });

  test('a registry whose packument is stale still counts the version as published (the port answers true)', async () => {
    const world = new FakeWorld();
    await execute({ world, plan: entries('kernel') });
    world.checkout();

    const outcomes = await execute({ world, plan: entries('kernel') });

    expect(outcomes.map((outcome) => outcome.state)).toEqual(['skipped']);
    expect(world.publishedCount('kernel')).toBe(1);
  });
});

describe('ReleaseRun.execute: a stable and a prerelease', () => {
  /** The three packages as `main` has them right after a Sync: prereleases of 0.4.6. */
  const WITH_CORE = ['helpers', 'kernel', 'core-server'];
  const prereleased = (
    world: FakeWorld,
    version = '0.4.6-1',
    dirs = ['helpers', 'kernel', 'connectors'],
  ): IPlanEntry[] => {
    for (const dir of dirs) {
      world.disk.get(dir)!.version = version;
      world.origin.set(dir, version);
      world.npm.add(`${world.disk.get(dir)!.name}@${version}`);
    }

    return dirs.map((name) => ({ name, from: version }));
  };

  test('a stable promotes each prerelease, pushes every release commit to main and publishes under latest', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world);

    const outcomes = await execute({ world, plan, mode: 'patch' });

    expect(outcomes.map((outcome) => `${outcome.name}:${outcome.version}`)).toEqual([
      'helpers:0.4.6',
      'kernel:0.4.6',
      'connectors:0.4.6',
    ]);
    expect(world.pushedTo.filter((branch) => branch !== 'develop')).toEqual([
      'main',
      'main',
      'main',
    ]);
    expect(world.pushedTo).not.toContain('develop');
    expect([...world.distTags.values()]).toEqual(['latest', 'latest', 'latest']);
    expect([...world.tags.keys()]).toEqual([
      'helpers-v0.4.6',
      'kernel-v0.4.6',
      'connectors-v0.4.6',
    ]);
  });

  test('a prerelease pushes to develop and publishes under next', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world, '0.4.6-0');

    await execute({ world, plan, mode: 'prerelease' });

    expect(world.pushedTo).toEqual(['develop', 'develop', 'develop']);
    expect([...world.distTags.values()]).toEqual(['next', 'next', 'next']);
    expect(world.npm.has('@venizia/ignis-kernel@0.4.6-1')).toBe(true);
  });

  test('the dist-tag follows the version of the package: a minor and a prepatch', async () => {
    const minor = new FakeWorld();
    await execute({ world: minor, plan: entries('kernel'), mode: 'minor' });
    expect(minor.distTags.get('@venizia/ignis-kernel@0.5.0')).toBe('latest');
  });

  test('a stable asks to keep next at or above latest, with the stable it published', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world);

    await execute({ world, plan, mode: 'patch' });

    expect(world.calls).toContain(
      'bun scripts/release/sync-next-tag.ts --published @venizia/ignis-kernel@0.4.6 --tag latest',
    );
  });

  test('after the last release commit, a lock the install changed gets one refresh commit, pushed to the branch', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world);

    world.lockChanges = true;
    await execute({ world, plan, mode: 'patch' });

    const lastRelease = world.calls.indexOf(
      '[connectors] git commit -m [#638] chore(connectors): release v0.4.6 [patch]',
    );
    const install = world.calls.indexOf('bun install --lockfile-only --ignore-scripts');
    const refresh = world.calls.indexOf(
      'git commit -m [#638] chore(release): refresh bun.lock [patch]',
    );

    expect(lastRelease).toBeGreaterThan(-1);
    expect(install).toBeGreaterThan(lastRelease);
    expect(world.calls.slice(install + 1, refresh)).toEqual([
      'git diff --quiet -- bun.lock',
      'git add -- bun.lock',
    ]);
    expect(world.calls[refresh + 1]).toBe('git push origin HEAD:main');
  });

  test('a lock the install leaves unchanged gets no refresh commit', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world);

    await execute({ world, plan, mode: 'patch' });

    expect(world.calls).toContain('bun install --lockfile-only --ignore-scripts');
    expect(world.calls.some((call) => call.includes('refresh bun.lock'))).toBe(false);
    expect(world.calls).not.toContain('git add -- bun.lock');
  });

  test('a stable dates its version folder in the release commit of core-server, and in no other', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world, '0.4.6-1', WITH_CORE);

    world.folders.add('0.4.6');
    await execute({ world, plan, mode: 'patch' });

    expect(world.stamped).toEqual([DATE]);
    expect(world.commits.map((commit) => [commit.dir, commit.staged])).toEqual([
      ['helpers', []],
      ['kernel', []],
      ['core-server', ['/work/docs/changelogs/0.4.6/log.md']],
    ]);
  });

  test('the folder is stamped and added after the package.json and before its commit, with the version of that package', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world, '0.4.6-1', WITH_CORE);

    world.folders.add('0.4.6');
    await execute({ world, plan, mode: 'patch' });

    const stamp = indexOfCall(world, 'stamp-release.ts --version 0.4.6 --date 2026-11-20');
    const add = world.calls.indexOf('git add -- /work/docs/changelogs/0.4.6/log.md');
    const commit = world.calls.indexOf(
      '[core-server] git commit -m [#638] chore(core-server): release v0.4.6 [patch]',
    );

    expect(world.calls.filter((call) => call.includes('stamp-release.ts'))).toHaveLength(1);
    expect(stamp).toBeGreaterThan(world.calls.indexOf('[core-server] git add package.json'));
    expect(add).toBeGreaterThan(stamp);
    expect(commit).toBeGreaterThan(add);
  });

  test('a stable without core-server dates nothing, even when a folder of its version exists', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world);

    world.folders.add('0.4.6');
    await execute({ world, plan, mode: 'patch' });

    expect(world.calls.some((call) => call.includes('stamp-release.ts'))).toBe(false);
    expect(world.commits.every((commit) => commit.staged.length === 0)).toBe(true);
  });

  test('a project with no folder for the version adds nothing: the stamp prints no path', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world, '0.4.6-1', WITH_CORE);

    await execute({ world, plan, mode: 'patch' });

    expect(world.calls.some((call) => call.startsWith('git add --'))).toBe(false);
    expect(world.commits.every((commit) => commit.staged.length === 0)).toBe(true);
  });

  test('a prerelease dates nothing', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world, '0.4.6-0');

    world.folders.add('0.4.6-1');
    await execute({ world, plan, mode: 'prerelease' });

    expect(world.calls.some((call) => call.includes('stamp-release.ts'))).toBe(false);
  });

  test('the folder is dated once: a dispatch of the same plan, whose core-server is already released, stamps nothing', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world, '0.4.6-1', WITH_CORE);

    world.folders.add('0.4.6');
    await execute({ world, plan, mode: 'patch' });
    world.checkout();
    world.stamped = [];
    world.calls = [];
    await execute({ world, plan, mode: 'patch' });

    expect(world.stamped).toEqual([]);
    expect(world.calls.some((call) => call.includes('stamp-release.ts'))).toBe(false);
  });

  test('a run that published core-server but lost its commit dates the folder when it records it', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world, '0.4.6-1', WITH_CORE);

    world.folders.add('0.4.6');
    world.faults.pushFor.add('core-server');
    await expect(execute({ world, plan, mode: 'patch' })).rejects.toThrow(/push/);
    expect(world.commits.filter((commit) => commit.pushed).map((commit) => commit.dir)).toEqual([
      'helpers',
      'kernel',
    ]);

    world.faults.pushFor.clear();
    world.checkout();
    world.stamped = [];
    await execute({ world, plan, mode: 'patch' });

    expect(world.stamped).toEqual([DATE]);
    expect(world.commits.find((commit) => commit.dir === 'core-server')?.staged).toEqual([
      '/work/docs/changelogs/0.4.6/log.md',
    ]);
  });

  test('refuses a branch that is not the branch of the mode, before anything is touched', async () => {
    const world = new FakeWorld();

    await expect(execute({ world, mode: 'patch', branch: 'develop' })).rejects.toThrow(
      /pushes to main/,
    );
    await expect(execute({ world, mode: 'prerelease', branch: 'main' })).rejects.toThrow(
      /pushes to develop/,
    );
    expect(world.calls).toEqual([]);
  });

  test('stops before publishing when npm gives another version than the plan expects', async () => {
    const world = new FakeWorld();
    world.faults.wrongBump.add('kernel');

    await expect(execute({ world, plan: entries('kernel') })).rejects.toThrow(/9\.9\.9.*0\.4\.6/);
    expect(world.calls.some((call) => call.startsWith('npm publish'))).toBe(false);
  });

  test('a push rejected on main stops the run and never rebases', async () => {
    const world = new FakeWorld();
    const plan = prereleased(world);
    world.faults.pushFor.add('kernel');

    await expect(execute({ world, plan, mode: 'patch' })).rejects.toThrow(/push/);

    expect(world.calls.some((call) => /git (pull|rebase|fetch)/.test(call))).toBe(false);
    expect(world.logs.join('\n')).toMatch(/main does not record the version/);
  });
});

describe('ReleaseRun.checkManifest', () => {
  const siblings = new Map([
    ['@venizia/ignis-kernel', '0.4.6'],
    ['@venizia/ignis-helpers', '0.4.6'],
  ]);
  const check = (
    manifest: Record<string, unknown>,
    pending: string[] = [],
    track: 'prerelease' | 'stable' = 'prerelease',
  ) =>
    ReleaseRun.checkManifest({
      text: JSON.stringify(manifest),
      version: '0.4.6',
      siblings,
      pending: new Set(pending),
      track,
    });

  test('is empty for a manifest that pins its siblings to the workspace and carries the target version', () => {
    expect(
      check({
        version: '0.4.6',
        dependencies: { '@venizia/ignis-kernel': '0.4.6', zod: '^4.0.0' },
        peerDependencies: { '@venizia/ignis-helpers': '0.4.6' },
      }),
    ).toEqual([]);
  });

  test('a stable refuses any dependency or peer dependency that names a prerelease', () => {
    const stable = (manifest: Record<string, unknown>) => check(manifest, [], 'stable');

    expect(
      stable({ version: '0.4.6', dependencies: { '@venizia/ignis-kernel': '0.4.6-1' } }),
    ).toHaveLength(2);
    expect(stable({ version: '0.4.6', dependencies: { zod: '^4.0.0-beta.1' } })).toHaveLength(1);
    expect(stable({ version: '0.4.6', peerDependencies: { react: '19.0.0-rc.1' } })[0]).toContain(
      'never ships against a prerelease',
    );
  });

  test('a prerelease may pin a prerelease, and a stable may pin stable versions', () => {
    expect(check({ version: '0.4.6', dependencies: { zod: '^4.0.0-beta.1' } })).toEqual([]);
    expect(
      check(
        { version: '0.4.6', dependencies: { '@venizia/ignis-kernel': '0.4.6', zod: '^4.0.0' } },
        [],
        'stable',
      ),
    ).toEqual([]);
  });

  test('names an unresolved protocol on a third-party dependency, not only on a sibling', () => {
    const problems = check({ version: '0.4.6', dependencies: { zod: 'catalog:' } });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('catalog:/workspace:');
  });

  test('names a tarball that carries another version than the run releases', () => {
    expect(check({ version: '0.4.5' })[0]).toContain('0.4.5');
  });

  test('names a sibling pinned at another version, in dependencies and in peerDependencies', () => {
    const problems = check({
      version: '0.4.6',
      dependencies: { '@venizia/ignis-kernel': '0.4.5' },
      peerDependencies: { '@venizia/ignis-helpers': '0.4.5' },
    });

    expect(problems).toHaveLength(2);
  });

  test('names a dependency on a package this run releases later', () => {
    const problems = check(
      { version: '0.4.6', dependencies: { '@venizia/ignis-kernel': '0.4.6' } },
      ['@venizia/ignis-kernel'],
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('released after');
  });
});

describe('ReleaseRun.shouldMoveHighest', () => {
  test.each([
    ['nothing there yet', undefined, '0.4.6', true],
    ['a lower stable', '0.4.5', '0.4.6', true],
    ['a prerelease of the same version', '0.4.6-1', '0.4.6', true],
    ['a newer prerelease (a stable never moves it back)', '0.4.10-0', '0.4.9', false],
    ['the same version', '0.4.6', '0.4.6', false],
  ])('%s', (_label, current, published, expected) => {
    expect(ReleaseRun.shouldMoveHighest({ current, published })).toBe(expected);
  });

  test('the run leaves a higher highest alone and moves a lower one', async () => {
    const world = new FakeWorld();
    world.highest.set('@venizia/ignis-kernel', '0.4.10-0');
    world.highest.set('@venizia/ignis-helpers', '0.4.5');
    await execute({ world, plan: entries('helpers', 'kernel') });

    expect(world.highest.get('@venizia/ignis-kernel')).toBe('0.4.10-0');
    expect(world.highest.get('@venizia/ignis-helpers')).toBe('0.4.6');
  });
});
