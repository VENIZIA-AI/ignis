/**
 * Starts the Release workflow ONCE for the whole plan and waits for it. The run itself loops the packages
 * in dependency order (scripts/release/release-run.ts): this script plans, dispatches, watches and reads back.
 *
 *   bun scripts/release/release.ts                      # every changed package and every package that depends on one, in order
 *   bun scripts/release/release.ts kernel connectors    # these and everything after the first of them, still ordered
 *   bun scripts/release/release.ts --dry-run            # print the plan, dispatch nothing
 *   bun scripts/release/release.ts --mode patch         # default is prerelease; patch, minor, major release from main
 *   bun scripts/release/release.ts --yes                # skip the confirmation prompt
 *   bun scripts/release/release.ts --issue 80           # prefix every release commit with [#80]
 *   bun scripts/release/release.ts --plan <plan> --yes  # send a plan as printed, to continue a run that stopped
 *
 * A run that stopped is continued by sending the same plan again: the packages it already released are skipped,
 * one that is on npm without its commit or tag gets them, the rest are released. The plan is printed on every
 * run as a ready `--plan` value, because planning again from git would drop a package that only cascaded from a
 * sibling the first run released.
 *
 * The mode decides the track. A prerelease (`prerelease`, `prepatch`, `preminor`, `premajor`) releases from `develop`
 * and plans what changed. A stable (`patch`, `minor`, `major`) releases from `main` and plans the scope the mode
 * defines (a patch promotes every prerelease, a minor or a major moves all nine); no package is named for it.
 */

import { ReleaseArgs } from './release-args';
import { ReleaseModes, ReleaseOrder } from './release-constants';
import { ReleaseDispatch } from './release-dispatch';
import { ReleasePlan } from './release-plan';
import { type IPlanEntry, ReleasePlanInput } from './release-plan-input';
import { ReleaseSource } from './release-source';
import { type IPublishedPackage, ReleaseTarballs } from './release-tarballs';
import { ReleaseTargets, ReleaseTracks } from './release-track';
import { type IRunStatus, ReleaseWatch } from './release-watch';

interface IPackageState {
  name: string;
  packageName: string;
  localVersion: string;
  publishedVersion: string | null;
  changedFiles: number;
  /** The workspace packages this one ships as dependencies or peer dependencies, or bakes into its presets (npm names). */
  dependsOn: string[];
}

const run = async (opts: {
  command: string[];
  allowFailure?: boolean;
}): Promise<{ stdout: string; exitCode: number }> => {
  const proc = Bun.spawn(opts.command, { stdout: 'pipe', stderr: 'pipe' });
  const stdoutResponse = new Response(proc.stdout);
  const stderrResponse = new Response(proc.stderr);
  const stdout = await stdoutResponse.text();
  const stderr = await stderrResponse.text();
  const exitCode = await proc.exited;

  if (exitCode !== 0 && !opts.allowFailure) {
    throw new Error(`[${opts.command.join(' ')}] exited ${exitCode}\n${stderr || stdout}`);
  }

  return { stdout: stdout.trim(), exitCode };
};

/**
 * The version `distTag` points at, or null when the package has never been released under it.
 *
 * `--prefer-online` is not decoration: `npm view` serves a cached metadata document by default, so
 * a poll that repeats every five seconds can re-read the same stale answer for its whole window and
 * report a live publish as missing.
 */
const resolvePublishedVersion = async (opts: {
  packageName: string;
  distTag: string;
}): Promise<string | null> => {
  const { stdout, exitCode } = await run({
    command: ['npm', 'view', '--prefer-online', `${opts.packageName}@${opts.distTag}`, 'version'],
    allowFailure: true,
  });

  return exitCode === 0 && stdout ? stdout : null;
};

const collectState = async (opts: {
  names: readonly string[];
  distTag: string;
  ref: string;
}): Promise<IPackageState[]> => {
  const { ref } = opts;
  const cwd = '.';
  const presets = ReleaseSource.readPresetTemplates({ ref, cwd });
  const states: IPackageState[] = [];

  for (const name of opts.names) {
    const manifest = ReleaseSource.readManifest({
      ref,
      path: `packages/${name}/package.json`,
      cwd,
    });
    if (!manifest) {
      continue;
    }

    states.push({
      name,
      packageName: manifest.name,
      localVersion: manifest.version,
      publishedVersion: await resolvePublishedVersion({
        packageName: manifest.name,
        distTag: opts.distTag,
      }),
      changedFiles: ReleaseSource.countChangedSinceRelease({ ref, name, cwd }),
      // What is published counts: `dependencies` and `peerDependencies`, and the workspace packages the preset
      // templates of a package that ships presets name (their versions are baked in at release); `ReleasePlan.dependsOn`.
      dependsOn: ReleasePlan.dependsOn({ manifest, presets }),
    });
  }

  return states;
};

/** The most recent run id for this workflow, so a new dispatch can be told apart from it. */
const resolveLatestRunId = async (): Promise<string> => {
  const { stdout } = await run({
    command: [
      'gh',
      'run',
      'list',
      `--workflow=${ReleaseDispatch.WORKFLOW}`,
      '--limit',
      '1',
      '--json',
      'databaseId',
    ],
  });

  const runs = JSON.parse(stdout) as Array<{ databaseId: number }>;
  return runs[0] ? String(runs[0].databaseId) : '';
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls until a run newer than `previousRunId` appears, so we watch OUR dispatch and not an older one. */
const waitForNewRun = async (opts: { previousRunId: string }): Promise<string> => {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await sleep(4_000);

    const latest = await resolveLatestRunId();
    if (latest && latest !== opts.previousRunId) {
      return latest;
    }
  }

  throw new Error('Dispatched, but no new workflow run appeared within two minutes.');
};

/** Watches the run to its end. A run that waits for an approval is waited for, with no deadline, and said so once. */
const waitForCompletion = (opts: { runId: string }): Promise<string> =>
  ReleaseWatch.run({
    view: async () => {
      const { stdout } = await run({
        command: ['gh', 'run', 'view', opts.runId, '--json', 'status,conclusion'],
      });
      return JSON.parse(stdout) as IRunStatus;
    },
    sleep,
    onWaiting: () => {
      console.log(
        `  run ${opts.runId} is waiting for an approval in the Actions page - still watching, no time limit`,
      );
    },
  });

/**
 * A green workflow is not proof of a release: the proof is the run's own log, one line per package of the plan,
 * `+ <name>@<version>` (published by this run) or `= <name>@<version>` (already released: skipped, or recorded
 * without a second publish). It is not the registry, whose metadata shows a new version 3 to 16 minutes late
 * (measured 2026-10-15). A package with neither line is an error, whatever the run's colour.
 */
const readReleased = async (opts: {
  runId: string;
  states: ReadonlyArray<IPackageState>;
}): Promise<IPublishedPackage[]> => {
  const { stdout } = await run({ command: ['gh', 'run', 'view', opts.runId, '--log'] });
  const outcomes = ReleaseDispatch.readOutcomes({
    log: stdout,
    packageNames: opts.states.map((state) => state.packageName),
  });

  const missing = opts.states.filter((state) => !outcomes.has(state.packageName));
  if (missing.length > 0) {
    throw new Error(
      `Run ${opts.runId} is green but its log has no "+" or "=" line for: ${missing.map((state) => state.packageName).join(', ')}. Check the release step before anything else: gh run view ${opts.runId} --log`,
    );
  }

  return opts.states.map((state) => {
    const outcome = outcomes.get(state.packageName)!;
    console.log(
      `  ${outcome.marker === '+' ? 'published' : 'already released'} ${state.packageName}@${outcome.version}`,
    );
    return { packageName: state.packageName, version: outcome.version };
  });
};

const main = async (): Promise<void> => {
  const {
    isDryRun,
    isConfirmed,
    mode,
    plan: planText,
    issue,
    named,
  } = ReleaseArgs.parse({ args: Bun.argv.slice(2) });
  const unknownNames = named.filter((name) => !ReleaseOrder.isKnown(name));
  if (unknownNames.length > 0) {
    throw new Error(
      `Unknown package(s): ${unknownNames.join(', ')}. Known: ${ReleaseOrder.NAMES.join(', ')}`,
    );
  }
  if (planText !== undefined && named.length > 0) {
    throw new Error('--plan carries its own packages: do not name packages next to it');
  }

  const track = ReleaseTracks.ofMode({ mode });
  const branch = ReleaseTracks.branchOf({ track });
  if (track === ReleaseTracks.STABLE && named.length > 0) {
    throw new Error(
      `a ${mode} release has a fixed scope: do not name packages (${named.join(', ')})`,
    );
  }

  // Every version below is read from the fetched branch: the workflow releases that, not this checkout.
  ReleaseSource.fetch({ branch, cwd: '.' });
  const ref = ReleaseSource.refOf({ branch });

  // A name means "from here on": the package and everything after it in the chain, so a consumer
  // never gets a new package beside a stale one that depends on it.
  const start =
    named.length > 0
      ? Math.min(...named.map((name) => ReleaseOrder.NAMES.indexOf(name as never)))
      : -1;
  const requested: Array<string> = start >= 0 ? ReleaseOrder.NAMES.slice(start) : [];
  const candidates: ReadonlyArray<string> = requested.length > 0 ? requested : ReleaseOrder.NAMES;

  const states = await collectState({
    names: candidates,
    distTag: ReleaseModes.toDistTag({ mode }),
    ref,
  });
  const cascadedFrom = new Map<string, string[]>();
  let entries: IPlanEntry[];
  let plan: IPackageState[];

  if (planText !== undefined) {
    // The plan of an earlier dispatch, as printed: sent unchanged.
    entries = ReleasePlanInput.parse({ text: planText });
    const everyState = await collectState({
      names: ReleaseOrder.NAMES,
      distTag: ReleaseModes.toDistTag({ mode }),
      ref,
    });
    plan = entries.map((entry) => everyState.find((state) => state.name === entry.name)!);
  } else if (track === ReleaseTracks.STABLE) {
    // The scope of the mode, read from the versions of origin/main: the workflow works it out again.
    const everyState = await collectState({
      names: ReleaseOrder.NAMES,
      distTag: ReleaseModes.toDistTag({ mode }),
      ref,
    });
    entries = ReleaseTargets.scopeOf({
      mode,
      versions: new Map(everyState.map((state) => [state.name, state.localVersion])),
    });
    plan = entries.map((entry) => everyState.find((state) => state.name === entry.name)!);
  } else {
    // An explicit request is honoured as given. A full sweep releases what changed AND every package
    // that depends on it: the published manifests pin internal dependencies exactly, so a package left
    // behind keeps pointing at the old version and consumers install both copies.
    plan = states;
    if (requested.length === 0) {
      const planned = ReleasePlan.planFullSweep({ packages: states });
      for (const entry of planned) {
        if (entry.cascadedFrom) {
          cascadedFrom.set(entry.name, entry.cascadedFrom);
        }
      }
      plan = states.filter((state) => planned.some((entry) => entry.name === state.name));
    }
    entries = plan.map((state) => ({ name: state.name, from: state.localVersion }));
  }

  if (plan.length === 0) {
    console.log(
      track === ReleaseTracks.STABLE
        ? 'Nothing to release - no package has a prerelease part to promote.'
        : 'Nothing to release - no package has source changes since its last release.',
    );
    return;
  }

  if (track === ReleaseTracks.STABLE) {
    const everyState = await collectState({
      names: ReleaseOrder.NAMES,
      distTag: ReleaseModes.toDistTag({ mode }),
      ref,
    });
    const problems = ReleaseTargets.checkScope({
      mode,
      entries,
      versions: new Map(everyState.map((state) => [state.name, state.localVersion])),
    });
    if (problems.length > 0) {
      throw new Error(`the plan is refused:\n  - ${problems.join('\n  - ')}`);
    }
  }

  console.log(`Release plan (${mode}), in dependency order:\n`);
  for (const state of plan) {
    const changed =
      track === ReleaseTracks.STABLE
        ? ''
        : state.changedFiles === Number.POSITIVE_INFINITY
          ? 'never released'
          : `${state.changedFiles} file(s)`;
    const cascade = cascadedFrom.get(state.name);
    const why = cascade
      ? `  (no source change: depends on ${cascade.join(', ')}, pinned exactly)`
      : '';
    console.log(
      `  ${state.name.padEnd(13)} ${state.localVersion.padEnd(10)} npm:${(state.publishedVersion ?? '-').padEnd(10)} ${changed}${why}`,
    );
  }
  console.log(`\nWhat the run gives each package (${track}, from ${branch}):\n`);
  for (const line of ReleaseTargets.tableOf({ targets: ReleaseTargets.of({ entries, mode }) })) {
    console.log(`  ${line}`);
  }
  console.log(
    `\nOne run for all of it. To continue it after a stop: bun scripts/release/release.ts ${ReleaseDispatch.planFlag({ entries })} --mode ${mode}${issue ? ` --issue ${issue}` : ''} --yes`,
  );

  if (isDryRun) {
    console.log('\n--dry-run: nothing dispatched.');
    return;
  }

  if (!isConfirmed) {
    console.log(`\nThis publishes ${plan.length} package(s) to npm. Re-run with --yes to proceed.`);
    return;
  }

  const previousRunId = await resolveLatestRunId();
  // The run title the workflow shows: the plan job works out the same string and refuses a different one. The commit
  // is the head of the branch the run is dispatched on, fetched above. The workflow that
  // runs is the file on that branch: one that does not declare `label` (main, until the Sync) is sent none, because
  // GitHub refuses an input the file does not declare.
  const { stdout: headSha } = await run({ command: ['git', 'rev-parse', ref] });
  const { stdout: workflowText } = await run({
    command: ['git', 'show', `${ref}:.github/workflows/${ReleaseDispatch.WORKFLOW}`],
  });
  const label = ReleaseDispatch.declaresLabel({ workflowText })
    ? ReleaseTargets.labelOf({
        track,
        targets: ReleaseTargets.of({ entries, mode }),
        issue,
        sha: headSha,
      })
    : undefined;
  if (label === undefined) {
    console.log(`  ${branch} has no run title input yet: the run is titled by its mode`);
  }
  await run({ command: ['gh', ...ReleaseDispatch.buildArgs({ entries, mode, issue, label })] });

  const runId = await waitForNewRun({ previousRunId });
  console.log(`\n  run ${runId} - waiting...`);

  const conclusion = await waitForCompletion({ runId });
  if (conclusion !== 'success') {
    throw new Error(
      `Run ${runId} finished '${conclusion}'. See: gh run view ${runId} --log-failed. Continue it by sending the same plan: ${ReleaseDispatch.planFlag({ entries })}`,
    );
  }

  const released = await readReleased({ runId, states: plan });

  // The workflow is green and the packument lists the versions, but a tarball can answer 404 for
  // minutes after that, and an install of the train fails in that window. Done means installable.
  console.log(`\n  waiting until all ${released.length} tarball(s) answer 200...`);
  await ReleaseTarballs.waitForAll({ packages: released });

  console.log(`\n✓ Released ${plan.length} package(s); every tarball answers 200.`);
};

await main();

export {};
