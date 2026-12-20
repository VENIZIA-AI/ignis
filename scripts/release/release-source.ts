import type { IPlanManifest } from './release-plan';

/** The slice of a package manifest a release reads. */
export interface IReleaseManifest extends IPlanManifest {
  name: string;
  version: string;
}

/**
 * What `release.ts` reads about the packages, from a git ref and never from the working tree: the workflow releases
 * the branch on the remote, so the checkout the script is started in may be on any branch, behind, or dirty.
 */
export class ReleaseSource {
  private static git(opts: { args: string[]; cwd: string }): { stdout: string; exitCode: number } {
    const result = Bun.spawnSync(['git', ...opts.args], { cwd: opts.cwd });

    return { stdout: result.stdout.toString().trim(), exitCode: result.exitCode ?? 1 };
  }

  private static require(opts: { args: string[]; cwd: string }): string {
    const { stdout, exitCode } = this.git(opts);
    if (exitCode !== 0) {
      throw new Error(`[git ${opts.args.join(' ')}] exited ${exitCode}`);
    }

    return stdout;
  }

  /** The remote-tracking ref of a branch, named in full: a same-named branch under a folder cannot shadow it. */
  static refOf(opts: { branch: string }): string {
    return `refs/remotes/origin/${opts.branch}`;
  }

  static fetch(opts: { branch: string; cwd: string }): void {
    const { branch, cwd } = opts;
    this.require({
      args: ['fetch', '--quiet', 'origin', `+refs/heads/${branch}:${this.refOf({ branch })}`],
      cwd,
    });
  }

  /** The manifest at `path` in `ref`, or null when the ref has no such file. */
  static readManifest(opts: { ref: string; path: string; cwd: string }): IReleaseManifest | null {
    const { stdout, exitCode } = this.git({
      args: ['show', `${opts.ref}:${opts.path}`],
      cwd: opts.cwd,
    });

    return exitCode === 0 ? JSON.parse(stdout) : null;
  }

  /** The parsed `presets/<type>/preset.json` templates (`scripts/preset/vulcan-preset.ts` builds the shipped presets from them). */
  static readPresetTemplates(opts: { ref: string; cwd: string }): unknown[] {
    const { ref, cwd } = opts;

    return this.require({ args: ['ls-tree', '-r', '--name-only', ref, '--', 'presets'], cwd })
      .split('\n')
      .filter((path) => /^presets\/[^/]+\/preset\.json$/.test(path))
      .map((path): unknown => JSON.parse(this.require({ args: ['show', `${ref}:${path}`], cwd })));
  }

  /**
   * Source files changed since this package's own last release commit, which is what decides whether it needs
   * releasing. `Infinity` when it never had one.
   */
  static countChangedSinceRelease(opts: { ref: string; name: string; cwd: string }): number {
    const { ref, name, cwd } = opts;

    const releaseCommit = this.require({
      args: ['log', '--format=%H %s', ref, '--', `packages/${name}/package.json`],
      cwd,
    })
      .split('\n')
      .find((line) => line.includes('release v'))
      ?.split(' ')[0];

    if (!releaseCommit) {
      return Number.POSITIVE_INFINITY;
    }

    return this.require({
      args: ['diff', '--name-only', `${releaseCommit}..${ref}`, '--', `packages/${name}/src`],
      cwd,
    })
      .split('\n')
      .filter(Boolean).length;
  }
}
