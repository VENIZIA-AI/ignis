import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';

/** A throwaway git repository for a test. A failed `git init` must stop the test: git would otherwise fall back to the checkout that holds the folder, and a later `git add` or `git commit` would write there. */
export class GitFixture {
  static init(opts: { root: string }): void {
    execFileSync('git', ['init', '-q'], { cwd: opts.root });

    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: opts.root,
      encoding: 'utf8',
    }).trim();

    if (realpathSync(top) !== realpathSync(opts.root)) {
      throw new Error(
        `[GitFixture] git init did not make ${opts.root} a repository of its own | the top level is ${top}`,
      );
    }
  }
}
