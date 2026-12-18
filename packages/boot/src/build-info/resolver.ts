import { BaseHelper } from '@venizia/ignis-helpers';
import { BuildInfoRegistry } from '@venizia/ignis-helpers/core';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { BuildInfoEnvironmentKeys, type TBuildStamp } from './common/index.ts';

const execFileAsync = promisify(execFile);

/** Length of a short SHA; an env value already shorter is left alone. */
const COMMIT_LENGTH = 12;

/** The scope of the packages `frameworks` lists. */
const FRAMEWORK_SCOPE = '@venizia/';

/**
 * Resolves the stamp: environment first (CI knows the release tag), then `git`, then the
 * manifest. Every miss is logged with its reason and degrades one field to
 * {@link BuildInfoRegistry.UNSPECIFIED} - a Distroless image has no `git` and an exported tarball
 * has no manifest, and a build must not die over a stamp.
 */
export class BuildInfoResolver extends BaseHelper {
  private static instance?: BuildInfoResolver;

  private constructor() {
    super({ scope: BuildInfoResolver.name });
  }

  static getInstance(): BuildInfoResolver {
    return (this.instance ??= new BuildInfoResolver());
  }

  async resolve(opts?: { root?: string }): Promise<TBuildStamp> {
    const root = resolve(opts?.root ?? process.cwd());
    const raw = this.readPackage({ file: resolve(root, 'package.json') });
    const manifest = this.resolveManifest({ raw });

    // Independent processes; sequencing them would double the latency of the common case for nothing.
    const [gitCommit, gitBranch] = await Promise.all([
      this.resolveGitValue({ args: ['rev-parse', `--short=${COMMIT_LENGTH}`, 'HEAD'], root }),
      this.resolveGitValue({ args: ['rev-parse', '--abbrev-ref', 'HEAD'], root }),
    ]);

    const unspecified = BuildInfoRegistry.UNSPECIFIED;

    return {
      service: manifest.name ?? unspecified,
      version:
        this.resolveEnvironmentValue({ keys: BuildInfoEnvironmentKeys.VERSION }) ??
        manifest.version ??
        unspecified,
      commit:
        this.resolveEnvironmentValue({ keys: BuildInfoEnvironmentKeys.COMMIT })?.slice(
          0,
          COMMIT_LENGTH,
        ) ??
        gitCommit ??
        unspecified,
      branch:
        this.resolveEnvironmentValue({ keys: BuildInfoEnvironmentKeys.BRANCH }) ??
        gitBranch ??
        unspecified,
      builtAt:
        this.resolveEnvironmentValue({ keys: BuildInfoEnvironmentKeys.BUILT_AT }) ??
        new Date().toISOString(),
      frameworks: this.resolveFrameworks({ root, raw }),
    };
  }

  private resolveEnvironmentValue(opts: { keys: readonly string[] }): string | undefined {
    for (const key of opts.keys) {
      const value = process.env[key];

      if (value !== undefined && value.trim().length > 0) {
        return value.trim();
      }
    }

    return undefined;
  }

  /**
   * `execFile` runs `git` without a shell, so no argument is ever parsed by one. A nonzero exit and
   * `git` being absent are both a miss, logged and degraded to one field.
   */
  private async resolveGitValue(opts: {
    args: string[];
    root: string;
  }): Promise<string | undefined> {
    const { args, root } = opts;

    try {
      const { stdout } = await execFileAsync('git', args, { cwd: root, windowsHide: true });
      const value = stdout.trim();

      return value.length > 0 ? value : undefined;
    } catch (error) {
      // `rev-parse --abbrev-ref HEAD` in a repository with no commit prints the literal `HEAD` on
      // stdout while exiting 128, so the exit code decides and stdout alone never does: a nonzero
      // exit rejects here whatever it printed.
      if (error instanceof Error && 'code' in error && typeof error.code === 'number') {
        const stderr = 'stderr' in error && typeof error.stderr === 'string' ? error.stderr : '';
        this.logger.debug('git %s | exit: %d | %s', args.join(' '), error.code, stderr.trim());
      } else {
        this.logger.debug('git %s | unavailable: %s', args.join(' '), error);
      }

      return undefined;
    }
  }

  /** `JSON.parse` promises nothing about the shape, so a manifest holding `{ "name": 42 }` must not become a numeric `service`. */
  private resolveManifest(opts: { raw: Record<string, unknown> }): {
    name?: string;
    version?: string;
  } {
    const manifest = opts.raw;

    return {
      name: typeof manifest.name === 'string' ? manifest.name : undefined,
      version: typeof manifest.version === 'string' ? manifest.version : undefined,
    };
  }

  /**
   * The installed version of each `@venizia/*` package the manifest names in `dependencies` or `devDependencies`,
   * read from the `package.json` of the nearest `node_modules/<name>` above `root` (a hoisted install sits in a
   * parent). A package that is not installed, or whose manifest has no version, is left out.
   */
  private resolveFrameworks(opts: {
    root: string;
    raw: Record<string, unknown>;
  }): Record<string, string> {
    const { root, raw: manifest } = opts;
    const names = new Set<string>();

    for (const group of [manifest.dependencies, manifest.devDependencies]) {
      if (typeof group === 'object' && group !== null) {
        Object.keys(group)
          .filter((name) => {
            return name.startsWith(FRAMEWORK_SCOPE);
          })
          .forEach((name) => {
            return names.add(name);
          });
      }
    }

    const frameworks: Record<string, string> = {};

    const sortedNames = [...names].sort();

    for (const name of sortedNames) {
      const version = this.findInstalledVersion({ root, name });

      if (version === undefined) {
        this.logger.debug('%s is not installed above %s', name, root);

        continue;
      }

      frameworks[name] = version;
    }

    return frameworks;
  }

  private findInstalledVersion(opts: { root: string; name: string }): string | undefined {
    for (let dir = opts.root; ; dir = dirname(dir)) {
      const { version } = this.readPackage({
        file: resolve(dir, 'node_modules', opts.name, 'package.json'),
      });

      if (typeof version === 'string') {
        return version;
      }

      if (dirname(dir) === dir) {
        return undefined;
      }
    }
  }

  /** The parsed `package.json` at `file`, or an empty object when it is missing, unreadable or not an object. */
  private readPackage(opts: { file: string }): Record<string, unknown> {
    const { file } = opts;

    if (!existsSync(file)) {
      this.logger.debug('No package.json at %s', file);

      return {};
    }

    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));

      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? Object.fromEntries(Object.entries(parsed))
        : {};
    } catch (error) {
      this.logger.debug('Unreadable package.json at %s | %s', file, error);

      return {};
    }
  }
}
