/**
 * The loop of one release run: the packages of the plan, in dependency order, in two passes.
 *
 * Pass one, for each package: work out what state git and npm are in, then bump, pack, check and publish. Pass two,
 * for each published package in the same order: wait for its tarball, move the dist-tags, then record it in git
 * (release commit, push, tag), so a tag always means installable. A stop in pass one still records what was
 * published, and the same plan dispatched again records the rest without publishing it twice. Everything it touches
 * arrives through `ports`, so the order of the calls, the skip and heal states and every way a run can stop are
 * tested without a network, a registry or a remote.
 *
 *   bun scripts/release/release-run.ts plan                   # validate PLAN, print the matrix for the test jobs
 *   bun scripts/release/release-run.ts run                    # release PLAN with BUILD_MODE (the publish job)
 *   bun scripts/release/release-run.ts registry <manifest>    # every dependency of a packed manifest is served by npm (a test job)
 *
 * A re-dispatch of the same plan is safe: a package already released (its tag on origin) is skipped, one that
 * is on npm without its commit or tag gets them without a second publish, and a stale plan stops the run.
 * Nothing here rebases: a rejected push stops the run, and the next dispatch records what is missing.
 *
 * The mode decides the track: a prerelease releases from `develop` and its release commits go to `develop`, a stable
 * (`patch`, `minor`, `major`) from `main` and to `main`. The dist-tag of a package follows its own version.
 *
 * A stable dates its version folder: the release commit of the last package of the plan (the one the GitHub Release is
 * made on) also carries `released: <date>` in `changelogs/<version>/log.md` (stamp-release.ts), so a folder with that
 * line is frozen. The plan job refuses a stable with no folder, or whose folder already says it is released.
 */
import { appendFileSync } from 'node:fs';
import { GithubReleaseConstants } from './github-release';
import { ReleaseChangelog } from './release-changelog';
import { ReleaseModes, ReleaseOrder, type TReleaseMode } from './release-constants';
import { ReleaseTracks, ReleaseTargets, type TReleaseTrack } from './release-track';
import { type IPlanEntry, ReleasePlanInput } from './release-plan-input';
import { ReleaseRegistry } from './release-registry';
import { ReleaseVersion } from './release-version';
import { ReleaseTarballs } from './release-tarballs';

/** How often moving `highest` is tried before the run reports it and goes on. */
const HIGHEST_ATTEMPTS = 3;

export interface ICommandResult {
  stdout: string;
  exitCode: number;
  /** What the command wrote on stderr: why it failed, for a run that reports it and goes on. */
  stderr?: string;
}

export interface IReleasePorts {
  /** Runs a command. Throws on a non-zero exit unless `allowFailure` is set. */
  run: (opts: {
    command: string[];
    cwd?: string;
    allowFailure?: boolean;
  }) => Promise<ICommandResult>;
  /** `name` and `version` of `packages/<dir>/package.json`, as they are on disk now. */
  readManifest: (opts: { dir: string }) => Promise<{ name: string; version: string }>;
  sha256: (opts: { path: string }) => Promise<string>;
  registry: {
    isPublished: (opts: { packageName: string; version: string }) => Promise<boolean>;
    waitForTarball: (opts: { packageName: string; version: string }) => Promise<void>;
  };
  log: (line: string) => void;
}

export type TReleaseState = 'published' | 'healed' | 'skipped';

export interface IReleaseOutcome {
  /** The folder under `packages/`. */
  name: string;
  packageName: string;
  version: string;
  state: TReleaseState;
}

/** One published package waiting for its git record: the tarball wait, the dist-tags, the release commit, the push and the tag. */
interface IRecordJob {
  dir: string;
  packageName: string;
  version: string;
  mode: TReleaseMode;
  branch: 'develop' | 'main';
  issue?: string;
  published: boolean;
  /** An earlier dispatch published it: this run only records it. */
  healed: boolean;
  /** Set on the package the Release is made on, in a stable: the date its release commit writes into the version folder. */
  stampDate?: string;
}

/** What one package of the plan gave: its outcome, and the record still to make when it is on npm. */
interface IReleaseResult {
  outcome: IReleaseOutcome;
  record?: IRecordJob;
}

/** A version or range that names a prerelease: `0.4.9-1`, `^1.0.0-rc.2`. */
const PRERELEASE_IN_RANGE = /\d+\.\d+\.\d+-[0-9A-Za-z]/;

interface IPackedManifest {
  version?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** The marker `release.ts` reads from the log: `+` published by this run, `=` already released. */
export class ReleaseMarkers {
  static readonly PUBLISHED = '+';
  static readonly RELEASED = '=';
}

export class ReleaseRun {
  /** `highest` follows the newest version ever published, so a stable shipped late never moves it back. */
  static shouldMoveHighest(opts: { current?: string; published: string }): boolean {
    if (!opts.current) {
      return true;
    }

    return Bun.semver.order(opts.published, opts.current) > 0;
  }

  /**
   * What is wrong with a packed manifest, one line each. `siblings` holds every workspace package's version on
   * disk now (npm name -> version): bun writes exactly that into the tarball, so a different pin means the pack
   * did not see this run's bump. `pending` are the plan's packages not released yet: depending on one is an order bug.
   */
  static checkManifest(opts: {
    text: string;
    version: string;
    siblings: ReadonlyMap<string, string>;
    pending: ReadonlySet<string>;
    track: TReleaseTrack;
  }): string[] {
    const { text, version, siblings, pending, track } = opts;
    const problems: string[] = [];

    if (/"(catalog|workspace):/.test(text)) {
      problems.push('an unresolved catalog:/workspace: protocol survives into the packed manifest');
    }

    const manifest = JSON.parse(text) as IPackedManifest;
    if (manifest.version !== version) {
      problems.push(`the tarball is ${manifest.version}, this run releases ${version}`);
    }

    for (const field of [manifest.dependencies, manifest.peerDependencies]) {
      for (const [name, range] of Object.entries(field ?? {})) {
        if (track === ReleaseTracks.STABLE && PRERELEASE_IN_RANGE.test(range)) {
          problems.push(
            `${name} is pinned ${range}: a stable release never ships against a prerelease`,
          );
        }

        const expected = siblings.get(name);
        if (expected === undefined) {
          continue;
        }
        if (pending.has(name)) {
          problems.push(`${name} is released after this package, but this package depends on it`);
        } else if (range !== expected) {
          problems.push(`${name} is pinned ${range}, the workspace has ${expected}`);
        }
      }
    }

    return problems;
  }

  static async execute(opts: {
    entries: ReadonlyArray<IPlanEntry>;
    mode: TReleaseMode;
    /** The branch the release commits go to; it must be the branch of the mode's track. */
    branch: 'develop' | 'main';
    issue?: string;
    tarballs: string;
    /** Today, `YYYY-MM-DD`: what a stable writes as `released:` into the version folder it releases. */
    date: string;
    ports: IReleasePorts;
  }): Promise<IReleaseOutcome[]> {
    const { entries, mode, branch, issue, tarballs, date, ports } = opts;

    const expected = ReleaseTracks.branchOf({ track: ReleaseTracks.ofMode({ mode }) });
    if (branch !== expected) {
      throw new Error(
        `a ${mode} release pushes to ${expected}, not ${branch}: nothing is published`,
      );
    }

    await ports.run({ command: ['rm', '-rf', tarballs] });
    await ports.run({ command: ['mkdir', '-p', tarballs] });

    const directories = await this.listWorkspace({ ports });
    const pending = new Set(entries.map((entry) => entry.name));
    const outcomes: IReleaseOutcome[] = [];
    const toRecord: IRecordJob[] = [];
    /** `name@version` of every package this run published or found already on npm: the registry lists them late, so the pin check trusts this first. */
    const releasedHere = new Set<string>();
    // A stable dates its version folder in the release commit of `core-server`, the package the folders are named for;
    // a stable without it dates nothing.
    const releasePackage =
      ReleaseTracks.ofMode({ mode }) === ReleaseTracks.STABLE &&
      entries.some((entry) => entry.name === GithubReleaseConstants.LEADING_DIR)
        ? GithubReleaseConstants.LEADING_DIR
        : undefined;

    // Phase 1: bump, pack, check and publish every package. Publishing needs no tarball wait: a dependent package only
    // needs its sibling to be on npm, which the pin check takes from `releasedHere` (this run published it) before it asks
    // the registry. Nothing is committed or tagged yet.
    try {
      for (const entry of entries) {
        pending.delete(entry.name);
        const pendingNames = new Set<string>();
        for (const dir of pending) {
          pendingNames.add((await ports.readManifest({ dir })).name);
        }

        const result = await this.releaseOne({
          entry,
          mode,
          branch,
          issue,
          tarballs,
          ports,
          directories,
          pendingNames,
          releasedHere,
        });
        outcomes.push(result.outcome);
        if (result.record) {
          toRecord.push(
            result.record.dir === releasePackage
              ? { ...result.record, stampDate: date }
              : result.record,
          );
        }
      }
    } catch (error) {
      // A stop in phase 1 still records what was published, so git keeps up with npm as far as it can: every package
      // with a release commit is on npm, and the same plan dispatched again records the rest without publishing it.
      try {
        await this.recordAll({ jobs: toRecord, ports });
      } catch (recordError) {
        ports.log(
          `WARNING | the packages published before the stop could not all be recorded: ${recordError instanceof Error ? recordError.message : String(recordError)}`,
        );
      }
      throw error;
    }

    // Phase 2: each published package, in release order, waits once for its tarball (a tag means installable), moves
    // the dist-tags, then gets its release commit, push and tag.
    await this.recordAll({ jobs: toRecord, ports });
    await this.refreshLock({ mode, branch, issue, ports });

    ports.log(`✓ ${outcomes.length} package(s) of the plan are released`);
    return outcomes;
  }

  /**
   * After the last release commit every package.json holds its new version, so one lockfile install writes the
   * workspace versions of `bun.lock`; a lock that changed gets one more commit on the branch. The release commits
   * before it carry no lock: nothing installs them.
   */
  private static async refreshLock(opts: {
    mode: TReleaseMode;
    branch: 'develop' | 'main';
    issue?: string;
    ports: IReleasePorts;
  }): Promise<void> {
    const { mode, issue, ports } = opts;

    await ports.run({ command: ['bun', 'install', '--lockfile-only', '--ignore-scripts'] });
    const { exitCode } = await ports.run({
      command: ['git', 'diff', '--quiet', '--', 'bun.lock'],
      allowFailure: true,
    });
    if (exitCode === 0) {
      return;
    }

    await ports.run({ command: ['git', 'add', '--', 'bun.lock'] });
    await ports.run({
      command: [
        'git',
        'commit',
        '-m',
        `${issue ? `[#${issue}] ` : ''}chore(release): refresh bun.lock [${mode}]`,
      ],
    });
    await ports.run({ command: ['git', 'push', 'origin', `HEAD:${opts.branch}`] });
  }

  /** Records the published packages one after another, in the order they were published: the first failure stops the run. */
  private static async recordAll(opts: {
    jobs: ReadonlyArray<IRecordJob>;
    ports: IReleasePorts;
  }): Promise<void> {
    const { jobs, ports } = opts;

    for (const job of jobs) {
      const { healed, ...jobFields } = job;
      await this.record({ ...jobFields, ports });

      // A package this run published prints its tag; one an earlier dispatch published prints the `=` the driver reads.
      ports.log(
        healed
          ? `${ReleaseMarkers.RELEASED} ${job.packageName}@${job.version}`
          : `    ${job.dir}-v${job.version}`,
      );
    }
  }

  /** The folders of the workspace that exist, in release order. */
  private static async listWorkspace(opts: { ports: IReleasePorts }): Promise<string[]> {
    const found: string[] = [];
    for (const dir of ReleaseOrder.NAMES) {
      try {
        await opts.ports.readManifest({ dir });
        found.push(dir);
      } catch {
        // A folder that is not there is not a sibling.
      }
    }

    return found;
  }

  private static async releaseOne(opts: {
    entry: IPlanEntry;
    mode: TReleaseMode;
    branch: 'develop' | 'main';
    issue?: string;
    tarballs: string;
    ports: IReleasePorts;
    directories: ReadonlyArray<string>;
    pendingNames: ReadonlySet<string>;
    releasedHere: Set<string>;
  }): Promise<IReleaseResult> {
    const { entry, mode, branch, issue, tarballs, ports, directories, pendingNames, releasedHere } =
      opts;
    const dir = entry.name;
    const cwd = `packages/${dir}`;
    const { log } = ports;
    const { name: packageName, version: onDisk } = await ports.readManifest({ dir });
    const outcome = (state: TReleaseState, version: string): IReleaseOutcome => ({
      name: dir,
      packageName,
      version,
      state,
    });

    if (onDisk !== entry.from) {
      return {
        outcome: await this.settle({ entry, mode, dir, packageName, onDisk, ports, outcome }),
      };
    }

    // The bump first: the target version decides whether this package is already on npm.
    await ports.run({
      command: ['npm', 'version', mode, '--no-git-tag-version', '--workspaces-update=false'],
      cwd,
    });
    const { version } = await ports.readManifest({ dir });

    // The plan job computed the target without running npm; what npm gave must be that, or nothing is published.
    const target = ReleaseVersion.next({ from: entry.from, mode });
    if (version !== target) {
      throw new Error(
        `npm version ${mode} gave ${dir} ${version}, the plan expected ${target}: nothing is published`,
      );
    }

    if (await ports.registry.isPublished({ packageName, version })) {
      log(`${packageName}@${version} is already on npm - recording it without publishing`);
      releasedHere.add(`${packageName}@${version}`);
      return {
        outcome: outcome('healed', version),
        record: { dir, packageName, version, mode, branch, issue, published: true, healed: true },
      };
    }

    if (dir === 'core-server') {
      // The preset names the versions this release ships with, so it is written after the bump and after
      // every package of the plan before it.
      await ports.run({ command: ['bun', 'scripts/preset/vulcan-preset.ts'] });
    }

    const tarball = `${tarballs}/${dir}.tgz`;
    await ports.run({
      command: ['bun', 'pm', 'pack', '--quiet', '--filename', tarball],
      cwd,
    });
    const recorded = await ports.sha256({ path: tarball });
    const { stdout: manifestText } = await ports.run({
      command: ['tar', '-xzOf', tarball, 'package/package.json'],
    });

    const siblings = new Map<string, string>();
    for (const sibling of directories) {
      if (sibling !== dir) {
        const manifest = await ports.readManifest({ dir: sibling });
        siblings.set(manifest.name, manifest.version);
      }
    }
    const problems = this.checkManifest({
      text: manifestText,
      version,
      siblings,
      pending: pendingNames,
      track: ReleaseTracks.ofMode({ mode }),
    });

    // Every sibling this package ships against is already on npm: one this run published (npm accepted it; the
    // registry lists it minutes later, so the run's own word counts before the packument) or one outside the plan.
    const manifest = JSON.parse(manifestText) as IPackedManifest;
    for (const [name, pinned] of Object.entries({
      ...manifest.dependencies,
      ...manifest.peerDependencies,
    })) {
      if (
        siblings.has(name) &&
        !pendingNames.has(name) &&
        !releasedHere.has(`${name}@${pinned}`) &&
        !(await ports.registry.isPublished({ packageName: name, version: pinned }))
      ) {
        problems.push(`${name}@${pinned} is not on npm`);
      }
    }

    if (problems.length > 0) {
      throw new Error(`${packageName}@${version} is not published: ${problems.join('; ')}`);
    }

    if ((await ports.sha256({ path: tarball })) !== recorded) {
      throw new Error(
        `the sha256 of ${tarball} changed since it was packed - what is published must be what was packed`,
      );
    }

    // Trusted publishing: no token; npm signs in with the job's identity and writes the provenance.
    // --ignore-scripts: the build already ran, and a package script must not run in the publish job.
    const npmTag = ReleaseTargets.distTagOf({ version });
    try {
      await ports.run({
        command: [
          'npm',
          'publish',
          tarball,
          '--access',
          'public',
          '--tag',
          npmTag,
          '--ignore-scripts',
          '--provenance',
        ],
      });
    } catch (error) {
      log(
        `WARNING | a publish of ${packageName}@${version} was attempted and failed; confirm with: npm view ${packageName} versions`,
      );
      throw error;
    }
    releasedHere.add(`${packageName}@${version}`);
    log(`${ReleaseMarkers.PUBLISHED} ${packageName}@${version}`);
    log(`✓ Published ${packageName}@${version} (${npmTag})`);

    // The git record waits for phase 2: the next package is published without waiting for this tarball.
    return {
      outcome: outcome('published', version),
      record: { dir, packageName, version, mode, branch, issue, published: true, healed: false },
    };
  }

  /**
   * The package is not at the version the plan started from. Either an earlier dispatch of this plan released it
   * (its version is exactly the target `from` gives with the mode, it is on npm, and its tag is on origin: nothing
   * to do; the tag is missing: write it), or the plan is stale and nothing may be published. A higher version that
   * this plan did not produce is stale too.
   */
  private static async settle(opts: {
    entry: IPlanEntry;
    mode: TReleaseMode;
    dir: string;
    packageName: string;
    onDisk: string;
    ports: IReleasePorts;
    outcome: (state: TReleaseState, version: string) => IReleaseOutcome;
  }): Promise<IReleaseOutcome> {
    const { entry, mode, dir, packageName, onDisk, ports, outcome } = opts;

    const target = ReleaseVersion.next({ from: entry.from, mode });
    if (onDisk !== target) {
      throw new Error(
        `${dir} is at ${onDisk}, not the ${entry.from} the plan started from and not the ${target} it would release (${mode}): the plan is stale, nothing is published`,
      );
    }
    if (!(await ports.registry.isPublished({ packageName, version: onDisk }))) {
      throw new Error(
        `${dir} is at ${onDisk} in git, which is not on npm, and the plan started from ${entry.from}: nothing is published`,
      );
    }

    const tag = `${dir}-v${onDisk}`;
    const { stdout } = await ports.run({
      command: ['git', 'ls-remote', '--tags', 'origin', `refs/tags/${tag}`],
    });
    if (stdout.trim() !== '') {
      ports.log(`${ReleaseMarkers.RELEASED} ${packageName}@${onDisk}`);
      return outcome('skipped', onDisk);
    }

    ports.log(`${packageName}@${onDisk} is released but its tag ${tag} is missing - writing it`);
    await ports.registry.waitForTarball({ packageName, version: onDisk });
    const { stdout: sha } = await ports.run({
      command: [
        'git',
        'log',
        '-1',
        '--format=%H',
        '--fixed-strings',
        '--grep',
        `chore(${dir}): release v${onDisk} `,
      ],
    });
    if (sha.trim() === '') {
      throw new Error(
        `no release commit of ${packageName}@${onDisk} in the history: its tag ${tag} cannot be written`,
      );
    }

    await ports.run({
      command: ['git', 'tag', '-a', tag, '-m', `${packageName} v${onDisk}`, sha.trim()],
    });
    await ports.run({ command: ['git', 'push', 'origin', tag] });
    ports.log(`${ReleaseMarkers.RELEASED} ${packageName}@${onDisk}`);
    return outcome('healed', onDisk);
  }

  /**
   * The second pass, for one published package: wait for the tarball, move the dist-tags, then the release commit, the push and the tag.
   * A failure from here on leaves a published package whose git half is missing; it is reported, never repaired
   * (npm cannot un-publish, and chasing a live version with a force push does more damage than the gap).
   */
  private static async record(opts: {
    dir: string;
    packageName: string;
    version: string;
    mode: TReleaseMode;
    branch: 'develop' | 'main';
    issue?: string;
    ports: IReleasePorts;
    published: boolean;
    stampDate?: string;
  }): Promise<void> {
    const { dir, packageName, version, mode, branch, issue, ports, stampDate } = opts;
    const cwd = `packages/${dir}`;
    const tag = `${dir}-v${version}`;
    const npmTag = ReleaseTargets.distTagOf({ version });
    const state = { committed: false, tagged: false };

    try {
      // The packument lists a version minutes before its tarball answers: git records it only once it is installable.
      await ports.registry.waitForTarball({ packageName, version });

      const { stdout: highest, exitCode } = await ports.run({
        command: ['npm', 'view', '--prefer-online', packageName, 'dist-tags.highest'],
        allowFailure: true,
      });
      if (
        this.shouldMoveHighest({
          current: exitCode === 0 ? highest.trim() || undefined : undefined,
          published: version,
        })
      ) {
        // npm retries a failing request on its own and the registry sometimes still refuses (run 45025444605: two of six
        // packages, ~75 s each, with no reason in the log), so the move is tried again before it is given up on.
        const moveHighest = () =>
          ports.run({
            command: ['npm', 'dist-tag', 'add', `${packageName}@${version}`, 'highest'],
            allowFailure: true,
          });
        let moved = await moveHighest();
        for (let attempt = 1; attempt < HIGHEST_ATTEMPTS && moved.exitCode !== 0; attempt++) {
          moved = await moveHighest();
        }
        if (moved.exitCode !== 0) {
          ports.log(
            `WARNING | could not set the 'highest' dist-tag of ${packageName} after ${HIGHEST_ATTEMPTS} attempts (non-fatal) | ${moved.stderr?.slice(-400) || `exit ${moved.exitCode}, nothing on stderr`}`,
          );
        }
      }

      const synced = await ports.run({
        command: [
          'bun',
          'scripts/release/sync-next-tag.ts',
          '--published',
          `${packageName}@${version}`,
          '--tag',
          npmTag,
        ],
        allowFailure: true,
      });
      if (synced.exitCode !== 0) {
        ports.log(
          `WARNING | could not keep 'next' at or above 'latest' for ${packageName} (non-fatal) | ${synced.stderr?.slice(-400) || `exit ${synced.exitCode}, nothing on stderr`}`,
        );
      }

      const subject = `${issue ? `[#${issue}] ` : ''}chore(${dir}): release v${version} [${mode}]`;
      await ports.run({ command: ['git', 'add', 'package.json'], cwd });

      if (stampDate !== undefined) {
        // It prints the path of the log it dated, and nothing when the project keeps no folder for the version.
        const { stdout: stamped } = await ports.run({
          command: [
            'bun',
            'scripts/release/stamp-release.ts',
            '--version',
            version,
            '--date',
            stampDate,
          ],
        });

        if (stamped !== '') {
          await ports.run({ command: ['git', 'add', '--', stamped] });
        }
      }

      await ports.run({ command: ['git', 'commit', '-m', subject], cwd });
      await ports.run({ command: ['git', 'push', 'origin', `HEAD:${branch}`] });
      state.committed = true;

      await ports.run({ command: ['git', 'tag', '-a', tag, '-m', `${packageName} v${version}`] });
      await ports.run({ command: ['git', 'push', 'origin', tag] });
      state.tagged = true;
    } catch (error) {
      const missing = [
        state.committed ? undefined : `its release commit (${branch} does not record the version)`,
        state.tagged ? undefined : `its tag ${tag}`,
      ].filter(Boolean);
      ports.log(
        `WARNING | ${packageName}@${version} is published, but ${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} missing - dispatch the same plan again: the run records it without publishing`,
      );
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The command line: what the workflow runs.
// ---------------------------------------------------------------------------------------------

const spawnRun: IReleasePorts['run'] = async (opts) => {
  const proc = Bun.spawn(opts.command, {
    cwd: opts.cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (exitCode !== 0 && !opts.allowFailure) {
    throw new Error(`[${opts.command.join(' ')}] exited ${exitCode}\n${stderr || stdout}`);
  }

  return { stdout: stdout.trim(), exitCode, stderr: stderr.trim() };
};

const realPorts = (): IReleasePorts => ({
  run: spawnRun,
  readManifest: async ({ dir }) => {
    const manifest = (await Bun.file(`packages/${dir}/package.json`).json()) as {
      name: string;
      version: string;
    };
    return { name: manifest.name, version: manifest.version };
  },
  sha256: async ({ path }) =>
    new Bun.CryptoHasher('sha256').update(await Bun.file(path).arrayBuffer()).digest('hex'),
  registry: {
    isPublished: (opts) => ReleaseRegistry.isPublished(opts),
    waitForTarball: (opts) => ReleaseTarballs.waitFor(opts),
  },
  log: (line) => {
    console.log(line);
  },
});

const main = async (): Promise<void> => {
  const [command, manifestPath] = Bun.argv.slice(2);

  if (command === 'registry') {
    if (!manifestPath) {
      throw new Error('usage: release-run.ts registry <packed package.json>');
    }
    const manifest = (await Bun.file(manifestPath).json()) as {
      dependencies?: Record<string, string>;
    };
    const dependencies = manifest.dependencies ?? {};
    const missing = await ReleaseRegistry.findMissing({ dependencies });
    if (missing.length > 0) {
      console.error('ERROR: the packed manifest depends on something the registry cannot serve:');
      for (const entry of missing) {
        console.error(`  - ${entry}`);
      }
      process.exit(1);
    }

    console.log(
      `    ✓ all ${Object.keys(dependencies).length} runtime dependencies resolve on the registry`,
    );
    return;
  }

  const entries = ReleasePlanInput.parse({ text: process.env.PLAN ?? '' });

  const mode = process.env.BUILD_MODE ?? '';
  if (!ReleaseModes.isValid(mode)) {
    throw new Error(
      `BUILD_MODE must be one of ${[...ReleaseModes.SCHEME_SET].join(', ')}, got: ${mode}`,
    );
  }

  if (command === 'plan') {
    const versions = new Map<string, string>();
    const { readManifest } = realPorts();
    for (const dir of ReleaseOrder.NAMES) {
      const found = await readManifest({ dir }).catch(() => undefined);
      if (found) {
        versions.set(dir, found.version);
      }
    }

    const plan = ReleaseTargets.plan({ entries, mode, ref: process.env.GITHUB_REF, versions });

    // A stable of a project with version folders needs its folder, not yet released; the gates measure the history from
    // the previous stable tag.
    const changelog = ReleaseChangelog.ofPlan({
      cwd: process.cwd(),
      plan,
      versions,
      date: new Date().toISOString().slice(0, 10),
    });
    if (changelog.problems.length > 0) {
      throw new Error(`the plan is refused:\n  - ${changelog.problems.join('\n  - ')}`);
    }

    // The issue goes into the run title and into every release commit subject: only digits, or nothing.
    const issue = process.env.RELEASE_ISSUE ?? '';
    if (!/^\d*$/.test(issue)) {
      throw new Error(
        `the issue must be a number or empty, got: ${ReleaseTargets.quote({ value: issue })}`,
      );
    }

    // The run title the dispatcher chose (an optional `label`, empty for a dispatch by hand) must be the plan's own.
    const labelProblems = ReleaseTargets.labelProblems({
      label: process.env.RELEASE_LABEL,
      expected: ReleaseTargets.labelOf({
        track: plan.track,
        targets: plan.targets,
        issue,
        sha: process.env.GITHUB_SHA,
      }),
    });
    if (labelProblems.length > 0) {
      throw new Error(`the run title is refused:\n  - ${labelProblems.join('\n  - ')}`);
    }

    const outputs = [
      `matrix=${JSON.stringify({ package: entries.map((entry) => entry.name) })}`,
      `plan=${ReleasePlanInput.format({ entries })}`,
      `track=${plan.track}`,
      `branch=${plan.branch}`,
      `headline=${plan.headline}`,
      `targets=${plan.targets.map((entry) => `${entry.name}=${entry.target}`).join(',')}`,
      // The previous stable tag of a stable (empty for a prerelease, or with none): the history check measures from it.
      `changelog_base=${changelog.base}`,
    ];
    for (const line of outputs) {
      console.log(line);
    }
    console.log(['', ...plan.summary].join('\n'));
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`);
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `### ${plan.track} release: ${plan.headline}\n\n${plan.summary.join('\n')}\n`,
      );
    }
    return;
  }

  if (command === 'run') {
    const branch = process.env.TARGET_BRANCH;
    if (branch !== 'develop' && branch !== 'main') {
      throw new Error(`TARGET_BRANCH must be develop or main, got: ${branch ?? 'nothing'}`);
    }
    const tarballs = process.env.TARBALLS;
    if (!tarballs) {
      throw new Error('TARBALLS must name the folder the tarballs are packed into');
    }

    await ReleaseRun.execute({
      entries,
      mode,
      branch,
      issue: process.env.RELEASE_ISSUE || undefined,
      tarballs,
      date: new Date().toISOString().slice(0, 10),
      ports: realPorts(),
    });
    return;
  }

  throw new Error(`usage: release-run.ts plan | run | registry (got: ${command ?? 'nothing'})`);
};

if (import.meta.main) {
  await main();
}
