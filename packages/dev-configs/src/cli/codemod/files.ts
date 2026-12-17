import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', 'build', '.git']);
const SOURCE_PATTERN = /\.(?:ts|tsx|mts|cts)$/;

/**
 * The source files a codemod may touch. Inside a git repository the list comes from git, so a
 * `.gitignore`d folder (a worktree, a clone, a build output) is never entered. Outside git there is
 * no ignore file to read, so the walk skips every dot-directory as well as `node_modules`, `dist`,
 * `build` and `.git`.
 */
export class CodemodFiles {
  /** Every `.ts`, `.tsx`, `.mts` or `.cts` file (declaration files excluded) the codemod may touch under `target`, or every file `pattern` matches; a file target is returned as it is. */
  static collect(opts: { target: string; pattern?: RegExp }): string[] {
    const { target, pattern } = opts;

    if (statSync(target).isFile()) {
      return [target];
    }

    return CodemodFiles.fromGit({ target, pattern }) ?? CodemodFiles.fromWalk({ target, pattern });
  }

  /**
   * Why a call must be refused, or `undefined` when it may go on. `--write` with no path rewrote every source
   * file under the working directory, which is how one command typed without a path changed 134 clean files: a
   * codemod that rewrites broadly needs a path or an explicit `--all`. A dry run (and `--check`) with no path still
   * lists the whole tree.
   */
  static refusal(opts: {
    command: string;
    isWrite: boolean;
    isAll: boolean;
    paths: ReadonlyArray<string>;
  }): string | undefined {
    const { command, isWrite, isAll, paths } = opts;

    if (isAll && paths.length > 0) {
      return `devz codemod ${command}: --all and a path contradict each other (--all means the whole working tree)`;
    }

    if (isWrite && !isAll && paths.length === 0) {
      return `devz codemod ${command}: --write needs a path, or --all to rewrite every source file under the working directory (nothing was written)`;
    }

    return undefined;
  }

  /** Tracked files plus untracked files git does not ignore; `undefined` outside a repository or without git. */
  static fromGit(opts: { target: string; pattern?: RegExp }): string[] | undefined {
    const { target, pattern } = opts;
    let output: string;

    try {
      output = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
        {
          cwd: target,
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      );
      // eslint-disable-next-line @venizia/no-silent-catch -- not a git repository or no git: the caller falls back to the directory walk; the git error text is lost
    } catch {
      return undefined;
    }

    return output
      .split('\0')
      .filter((path) => {
        return path !== '' && CodemodFiles.isSource({ name: path, pattern });
      })
      .filter((path) => {
        return !path.split('/').some((segment) => {
          return SKIPPED_DIRECTORIES.has(segment);
        });
      })
      .map((path) => {
        return join(target, path);
      })
      .filter((path) => {
        return existsSync(path) && statSync(path).isFile();
      });
  }

  /**
   * The files under `target` that a write could not be undone with git: changed in the working tree since
   * the index (unstaged), or untracked and not ignored. A staged file counts as saved, so one codemod can
   * run on what the one before it wrote once "git add" has staged it. `undefined` outside a repository or
   * without git, where there is nothing to check.
   */
  static dirty(opts: { target: string }): Set<string> | undefined {
    const { target } = opts;
    const cwd = statSync(target).isFile() ? dirname(target) : target;
    const queries = [['ls-files', '--modified', '--others', '--exclude-standard', '-z']];
    const paths = new Set<string>();

    for (const query of queries) {
      let output: string;

      try {
        output = execFileSync('git', query, {
          cwd,
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        // eslint-disable-next-line @venizia/no-silent-catch -- not a git repository or no git: nothing to check, so no dirty set; the git error text is lost
      } catch {
        return undefined;
      }

      const outputPaths = output.split('\0');

      for (const path of outputPaths) {
        if (path !== '') {
          paths.add(join(cwd, path));
        }
      }
    }

    return paths;
  }

  /** The directory walk used outside git: skips dot-directories and the build folders. */
  static fromWalk(opts: { target: string; pattern?: RegExp }): string[] {
    const { target, pattern } = opts;
    const files: string[] = [];

    const directoryEntries = readdirSync(target, { withFileTypes: true });

    for (const entry of directoryEntries) {
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name) && !entry.name.startsWith('.')) {
          files.push(...CodemodFiles.fromWalk({ target: join(target, entry.name), pattern }));
        }

        continue;
      }

      if (CodemodFiles.isSource({ name: entry.name, pattern })) {
        files.push(join(target, entry.name));
      }
    }

    return files;
  }

  /** A TypeScript source, or a name `pattern` matches when a codemod asks for other files. */
  private static isSource(opts: { name: string; pattern?: RegExp }): boolean {
    const { name, pattern = SOURCE_PATTERN } = opts;

    return pattern.test(name) && !name.endsWith('.d.ts');
  }
}
