import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** One finding of `bun lint`: where it is, which rule, and its text. */
export interface ILintFinding {
  line: number;
  column: number;
  severity: string;
  rule: string;
  message: string;
}

/** The built lint entry, which is what a project loads. */
const LINTERS_ENTRY = resolve(__dirname, '..', '..', '..', 'dist', 'linters', 'index.js');

const FINDING = /^(.+?):(\d+):(\d+): (error|warning) ([^:]+): (.*)$/;

/**
 * Runs `bun lint` the way a user does, on files written to a temporary project: the built `BaseLintConfig` with the
 * given `rules`, one process for every file. Needs `make build` of dev-configs first.
 */
export class LintFixture {
  /** Findings by file name; a file with none has an empty list. */
  static run(opts: {
    files: Record<string, string>;
    rules?: Record<string, unknown>;
    fix?: boolean;
  }): Record<string, ILintFinding[]> {
    const root = mkdtempSync(join(tmpdir(), 'lint-fixture-'));

    try {
      mkdirSync(join(root, 'src'), { recursive: true });
      writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'fixture' }));
      writeFileSync(
        join(root, 'oxlint.config.ts'),
        `import { BaseLintConfig } from ${JSON.stringify(LINTERS_ENTRY)};\n\nexport default BaseLintConfig.create({ rules: ${JSON.stringify(opts.rules ?? {})} });\n`,
      );
      writeFileSync(join(root, 'lint.toml'), '[lint]\nconfig = "oxlint.config.ts"\n');

      const names = Object.keys(opts.files);

      for (const name of names) {
        writeFileSync(join(root, 'src', `${name}.ts`), opts.files[name] ?? '');
      }

      const paths = names.map((name) => {
        return join('src', `${name}.ts`);
      });
      const child = Bun.spawnSync({
        cmd: [
          process.execPath,
          '--config=lint.toml',
          'lint',
          '--no-script',
          ...(opts.fix ? ['--fix'] : []),
          ...paths,
        ],
        cwd: root,
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const output = `${child.stdout.toString()}\n${child.stderr.toString()}`;
      const found: Record<string, ILintFinding[]> = {};

      for (const name of names) {
        found[name] = [];
      }

      const lines = output.split('\n');

      for (const text of lines) {
        const match = FINDING.exec(text);
        const file = match?.[1]?.replace(/^src\//, '').replace(/\.ts$/, '');

        if (match && file !== undefined && file in found) {
          found[file]?.push({
            line: Number(match[2]),
            column: Number(match[3]),
            severity: match[4] ?? '',
            rule: match[5] ?? '',
            message: match[6] ?? '',
          });
        }
      }

      return found;
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
}
