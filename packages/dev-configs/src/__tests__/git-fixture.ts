import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';

/** A throwaway git repository for a test. A failed `git init`, or a git variable inherited from a hook, would leave git on the checkout that holds the folder, and a later `git add` or `git commit` would write there. */
export class GitFixture {
  /** Variables that point every later git call, in this process and its children, at another repository. */
  private static readonly INHERITED = [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
  ];

  static init(opts: { root: string }): void {
    for (const name of GitFixture.INHERITED) {
      if (process.env[name] !== undefined) {
        throw new Error(
          `[GitFixture] ${name} is set | git would work on that repository, not on ${opts.root}`,
        );
      }
    }

    execFileSync('git', ['init', '-q'], { cwd: opts.root });

    const gitDir = execFileSync('git', ['rev-parse', '--absolute-git-dir'], {
      cwd: opts.root,
      encoding: 'utf8',
    }).trim();

    if (realpathSync(gitDir) !== realpathSync(join(opts.root, '.git'))) {
      throw new Error(
        `[GitFixture] git init did not make ${opts.root} a repository of its own | its git directory is ${gitDir}`,
      );
    }
  }
}
