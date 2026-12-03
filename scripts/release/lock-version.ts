/**
 * The release commit of a package carries `bun.lock` with that package's new version, so `develop` and `main` never
 * hold a lock whose workspace `version` fields lag the package.json files. Only the `version` line of the
 * `packages/<dir>` workspace changes: a whole `bun install --lockfile-only` would also write the versions of the
 * packages the run has bumped but not committed yet.
 *
 *   bun scripts/release/lock-version.ts --dir <packages/ folder> --version <version>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReleaseMergeBack } from './merge-back';

export class LockVersion {
  static readonly FILE = 'bun.lock';
  static readonly USAGE = 'lock-version: --dir <packages/ folder> --version <version>';

  /** `text` with `version` in the `packages/<dir>` workspace block; throws when the block or its version line is missing. */
  static withVersion(opts: { text: string; dir: string; version: string }): string {
    const { text, dir, version } = opts;
    const header = `\n    "packages/${dir}": {\n`;
    const start = text.indexOf(header);

    if (start === -1 || text.indexOf(header, start + 1) !== -1) {
      throw new Error(
        `${LockVersion.FILE} does not list the workspace packages/${dir} exactly once`,
      );
    }

    const bodyStart = start + header.length;
    const bodyEnd = text.indexOf('\n    },', bodyStart);
    const body = text.slice(bodyStart, bodyEnd);
    const line = /^ {6}"version": "[^"]*",$/m;

    if (bodyEnd === -1 || !line.test(body)) {
      throw new Error(`${LockVersion.FILE} has no version line for the workspace packages/${dir}`);
    }

    return (
      text.slice(0, bodyStart) +
      body.replace(line, `      "version": "${version}",`) +
      text.slice(bodyEnd)
    );
  }

  static main(opts: { args: string[]; cwd?: string }): number {
    const dir = ReleaseMergeBack.flagValue({ args: opts.args, flag: '--dir' });
    const version = ReleaseMergeBack.flagValue({ args: opts.args, flag: '--version' });

    if (dir === undefined || version === undefined) {
      console.error(LockVersion.USAGE);

      return 2;
    }

    try {
      const file = join(opts.cwd ?? process.cwd(), LockVersion.FILE);

      writeFileSync(
        file,
        LockVersion.withVersion({ text: readFileSync(file, 'utf8'), dir, version }),
      );

      return 0;
    } catch (error) {
      console.error(
        `ERROR | lock-version: ${error instanceof Error ? error.message : String(error)}`,
      );

      return 1;
    }
  }
}

if (import.meta.main) {
  process.exit(LockVersion.main({ args: process.argv.slice(2) }));
}
