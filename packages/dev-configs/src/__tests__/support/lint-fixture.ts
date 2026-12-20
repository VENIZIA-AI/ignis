import { setDefaultTimeout } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/** One finding of `bun lint`: where it is, which rule, and its text. */
export interface ILintFinding {
  line: number;
  column: number;
  severity: string;
  /** The rule as the house config spells it: `@venizia/no-new-error`, `max-depth`, `typescript/no-explicit-any`. */
  rule: string;
  message: string;
}

/** What `LintFixture.run` answers, by file path relative to the project. */
export interface ILintResult {
  /** What `bun lint` reports on the files as written. */
  findings: Record<string, ILintFinding[]>;
  /** What it still reports after `--fix`; the same as `findings` when `fix` is off. */
  remaining: Record<string, ILintFinding[]>;
  /** The text of each file after `--fix`, repeated until it stops changing; the input when `fix` is off. */
  fixed: Record<string, string>;
}

/** A test that runs `bun lint` starts processes: a loaded CI machine needs more than the 5 s a test gets by default. */
setDefaultTimeout(30_000);

/** The built lint entry, which is what a project loads. */
const LINTERS_ENTRY = resolve(__dirname, '..', '..', '..', 'dist', 'linters', 'index.js');

/** A line of `--format=unix`: `path:line:column: message [Severity/plugin(rule)]`; a file that does not parse has no rule. */
const FINDING = /^(.+?):(\d+):(\d+): (.*) \[(Error|Warning)(?:\/([^(\]]*)\(([^)]*)\))?\]$/;

/** A line that names a place, whatever follows: one `FINDING` cannot read is an output the fixture does not know. */
const PATH_LINE = /^.+?:\d+:\d+: /;

const MAX_FIX_PASSES = 10;

/** The exit codes of `bun lint`: clean, findings, and a crash or a bad config (anything else). */
const EXIT_CLEAN = 0;

const EXIT_FINDINGS = 1;

/**
 * Runs `bun lint` the way a user does, on files written to a temporary project: the built `BaseLintConfig` with the
 * given `rules`, one process for every file. Needs `make build` of dev-configs first. A crash, a config that does not
 * load, or findings that do not parse throw, so a broken run never reads as "no findings".
 */
export class LintFixture {
  static run(opts: {
    /** Files by path relative to the project, for example `src/subject.ts`. */
    files: Record<string, string>;
    /** Rule settings of the user, applied last, like `rules` of `BaseLintConfig.create`. */
    rules?: Record<string, unknown>;
    /** Other files of the project, for example `package.json` or `tsconfig.json`; `null` takes a file the fixture writes away. */
    project?: Record<string, string | null>;
    fix?: boolean;
    /** Run only the rules in `rules`, not the house preset: for a test that compares the exact text a fixer writes. */
    isolated?: boolean;
    /** The preset a project extends. @default 'base' */
    preset?: 'base' | 'react';
  }): ILintResult {
    const root = mkdtempSync(join(tmpdir(), 'lint-fixture-'));

    try {
      const write = (path: string, text: string) => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      };

      write('package.json', JSON.stringify({ name: 'fixture' }));

      const projectFiles = Object.entries(opts.project ?? {});

      for (const [path, text] of projectFiles) {
        if (text === null) {
          rmSync(join(root, path), { force: true });
        } else {
          write(path, text);
        }
      }

      const entry = JSON.stringify(LINTERS_ENTRY);
      const preset = opts.preset === 'react' ? 'ReactLintConfig' : 'BaseLintConfig';
      const rules = JSON.stringify(opts.rules ?? {});

      write(
        'oxlint.config.ts',
        opts.isolated
          ? `import { ${preset} } from ${entry};\n\nconst { plugins, jsPlugins, categories } = ${preset}.create();\n\nexport default { plugins, jsPlugins, categories, rules: ${rules} };\n`
          : `import { ${preset} } from ${entry};\n\nexport default ${preset}.create({ rules: ${rules} });\n`,
      );
      write('lint.toml', '[lint]\nconfig = "oxlint.config.ts"\n');

      const paths = Object.keys(opts.files);

      for (const path of paths) {
        write(path, opts.files[path] ?? '');
      }

      const findings = LintFixture.lintOnce({ root, paths, fix: false });
      let remaining = findings;
      const passes = opts.fix ? MAX_FIX_PASSES : 0;

      for (let pass = 0; pass < passes; pass += 1) {
        const before = LintFixture.read({ root, paths });

        LintFixture.lintOnce({ root, paths, fix: true });

        if (JSON.stringify(LintFixture.read({ root, paths })) === JSON.stringify(before)) {
          break;
        }
      }

      if (opts.fix) {
        remaining = LintFixture.lintOnce({ root, paths, fix: false });
      }

      return { findings, remaining, fixed: LintFixture.read({ root, paths }) };
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  /** One `run` for many snippets: the findings and the fixed text of each, in the order of `codes`. */
  static batch(opts: {
    codes: string[];
    rules?: Record<string, unknown>;
    project?: Record<string, string | null>;
    fix?: boolean;
    isolated?: boolean;
    /** The preset a project extends. @default 'base' */
    preset?: 'base' | 'react';
    /** The folder of the snippet files, for a rule that reads the path. @default 'src' */
    directory?: string;
    /** The extension of the files, for `.tsx`. @default 'ts' */
    extension?: string;
  }): { findings: ILintFinding[]; remaining: ILintFinding[]; fixed: string }[] {
    const extension = opts.extension ?? 'ts';
    const paths = opts.codes.map((_code, index) => {
      return `${opts.directory ?? 'src'}/case-${index}.${extension}`;
    });
    const result = LintFixture.run({
      files: Object.fromEntries(
        paths.map((path, index) => {
          return [path, opts.codes[index] ?? ''];
        }),
      ),
      rules: opts.rules,
      project: opts.project,
      fix: opts.fix,
      isolated: opts.isolated,
      preset: opts.preset,
    });

    return paths.map((path) => {
      return {
        findings: result.findings[path] ?? [],
        remaining: result.remaining[path] ?? [],
        fixed: result.fixed[path] ?? '',
      };
    });
  }

  /** `batch` for snippets with names: the answer of one snippet by its name; an unknown name throws. */
  static named(opts: {
    codes: Record<string, string>;
    rules?: Record<string, unknown>;
    project?: Record<string, string | null>;
    fix?: boolean;
    isolated?: boolean;
    /** The preset a project extends. @default 'base' */
    preset?: 'base' | 'react';
    /** The folder of the snippet files, for a rule that reads the path. @default 'src' */
    directory?: string;
    extension?: string;
  }): (name: string) => { findings: ILintFinding[]; remaining: ILintFinding[]; fixed: string } {
    const entries = Object.entries<string>(opts.codes);
    const codes = entries.map(([, code]) => {
      return code;
    });
    const results = LintFixture.batch({ ...opts, codes });
    const byName = new Map(
      entries.map(([name], index) => {
        return [name, results[index]];
      }),
    );

    return (name) => {
      const found = byName.get(name);

      if (!found) {
        throw new Error(`no snippet named ${name}`);
      }

      return found;
    };
  }

  /** The rule as the house config spells it: `eslint` plugin rules have no prefix, `typescript-eslint` is `typescript`. */
  private static ruleName(opts: { plugin: string; name: string }): string {
    if (opts.plugin === 'eslint') {
      return opts.name;
    }

    return `${opts.plugin === 'typescript-eslint' ? 'typescript' : opts.plugin}/${opts.name}`;
  }

  private static read(opts: { root: string; paths: string[] }): Record<string, string> {
    return Object.fromEntries(
      opts.paths.map((path) => {
        return [path, readFileSync(join(opts.root, path), 'utf8')];
      }),
    );
  }

  private static lintOnce(opts: {
    root: string;
    paths: string[];
    fix: boolean;
  }): Record<string, ILintFinding[]> {
    const child = Bun.spawnSync({
      cmd: [
        process.execPath,
        '--config=lint.toml',
        'lint',
        '--no-script',
        // One fixed form, whatever the environment: without it a CI run prints another one.
        '--format=unix',
        ...(opts.fix ? ['--fix'] : []),
        ...opts.paths,
      ],
      cwd: opts.root,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const output = `${child.stdout.toString()}\n${child.stderr.toString()}`;

    if (child.exitCode !== EXIT_CLEAN && child.exitCode !== EXIT_FINDINGS) {
      throw new Error(`bun lint failed (exit ${child.exitCode}): ${output}`);
    }

    const found: Record<string, ILintFinding[]> = {};

    for (const path of opts.paths) {
      found[path] = [];
    }

    const lines = output.split('\n');

    for (const text of lines) {
      const match = FINDING.exec(text);
      const path = match?.[1]?.replace(`${opts.root}/`, '');

      if (match && path !== undefined && path in found && match[6] !== undefined) {
        found[path]?.push({
          line: Number(match[2]),
          column: Number(match[3]),
          severity: (match[5] ?? '').toLowerCase(),
          rule: LintFixture.ruleName({ plugin: match[6], name: match[7] ?? '' }),
          message: match[4] ?? '',
        });
      }
    }

    for (const text of lines) {
      const match = FINDING.exec(text);

      if (PATH_LINE.test(text) && (match === null || match[6] === undefined)) {
        throw new Error(
          `bun lint reported a line with no rule, a file that does not parse, or in a form the fixture cannot read: ${text}`,
        );
      }
    }

    const reported = Object.values(found).flat().length;

    if (child.exitCode === EXIT_FINDINGS && reported === 0 && !opts.fix) {
      throw new Error(`bun lint exited 1 with findings the fixture cannot read: ${output}`);
    }

    return found;
  }
}
