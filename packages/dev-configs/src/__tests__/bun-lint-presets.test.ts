import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { GitFixture } from './git-fixture';

/**
 * The shipped presets, run by `bun lint` the way a project runs them: a `lint.toml` whose `config` is the file under
 * `node_modules/@venizia/dev-configs/linters/`. One real run per case, so a rule that moved, lost its options or never
 * loaded fails here. Needs a build: the preset files import the package by its name, which resolves to `dist`.
 */

// Each case starts `bun lint` as a real process.
setDefaultTimeout(60_000);

const PACKAGE_DIR = resolve(__dirname, '..', '..');

const TS_CONFIG = JSON.stringify({
  compilerOptions: {
    strict: true,
    target: 'es2022',
    module: 'esnext',
    moduleResolution: 'bundler',
    noEmit: true,
    types: [],
  },
  include: ['src'],
});

const roots: string[] = [];

afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

interface IProject {
  files: Record<string, string>;
  /** The `lint.toml` body after `config`; the file's own `config` line is written from `config`. */
  config?: string;
  toml?: string;
}

/** A project folder of its own (its own git root, so no parent .gitignore applies) with the package linked in. */
const project = (opts: IProject) => {
  const root = mkdtempSync(join(tmpdir(), 'bun-lint-presets-'));
  roots.push(root);
  GitFixture.init({ root });
  mkdirSync(join(root, 'node_modules', '@venizia'), { recursive: true });
  symlinkSync(PACKAGE_DIR, join(root, 'node_modules', '@venizia', 'dev-configs'));
  mkdirSync(join(root, '.configs', 'linters'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"name":"fixture","private":true}\n');
  writeFileSync(join(root, 'tsconfig.json'), TS_CONFIG);
  writeFileSync(
    join(root, '.configs', 'linters', 'lint.toml'),
    `[lint]\nconfig = "${opts.config ?? 'node_modules/@venizia/dev-configs/linters/base/oxlint.config.ts'}"\n${opts.toml ?? ''}`,
  );

  const entries = Object.entries(opts.files);

  for (const [name, text] of entries) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }

  return root;
};

interface IReport {
  diagnostics: { code: string; filename: string; message: string }[];
}

/** The rule ids `bun lint` reports per file, as `file: rule`. */
const reported = (opts: { root: string; files: string[] }): string[] => {
  const run = Bun.spawnSync({
    cmd: [
      'bun',
      '--config=.configs/linters/lint.toml',
      'lint',
      '--no-script',
      '--format',
      'json',
      ...opts.files,
    ],
    cwd: opts.root,
  });
  const output = run.stdout.toString();
  const report: IReport = JSON.parse(output.slice(output.indexOf('{')));

  return report.diagnostics.map((diagnostic) => {
    return `${diagnostic.filename}: ${diagnostic.code}`;
  });
};

const has = (opts: { found: string[]; file: string; code: string }): boolean => {
  return opts.found.includes(`${opts.file}: ${opts.code}`);
};

describe('the base preset, run by bun lint', () => {
  const SOURCE = `export function pick(value: string) {\n  switch (value) {\n    case 'a': {\n      console.log(value);\n      break;\n    }\n  }\n}\n`;

  test('a native rule reports in source and not in a test', () => {
    const root = project({
      files: { 'src/subject.ts': SOURCE, 'src/__tests__/subject.ts': SOURCE },
    });
    const found = reported({ root, files: ['src'] });

    for (const code of ['eslint(func-style)', 'eslint(no-console)', 'eslint(default-case)']) {
      expect(has({ found, file: 'src/subject.ts', code })).toBe(true);
      expect(has({ found, file: 'src/__tests__/subject.ts', code })).toBe(false);
    }
  });

  test('overloads with TSDoc of their own pass and undocumented twins are reported', () => {
    const root = project({
      files: {
        'src/documented.ts':
          'export interface IReader {\n  /** Reads text. */\n  read(key: string): void;\n  /** Reads a number. */\n  read(key: number): void;\n}\n',
        'src/twins.ts':
          'export interface IWriter {\n  write(key: string): void;\n  write(key: number): void;\n}\n',
      },
    });
    const found = reported({ root, files: ['src'] });
    const code = 'typescript(unified-signatures)';

    expect(has({ found, file: 'src/twins.ts', code })).toBe(true);
    expect(has({ found, file: 'src/documented.ts', code })).toBe(false);
  });

  test('a house rule and a padding rule report', () => {
    const root = project({
      files: {
        'src/a.ts':
          'export const a = 1;\nexport const b = 2;\nexport function f() {\n  const x = 1;\n  return x;\n}\n',
      },
    });
    const found = reported({ root, files: ['src'] });

    expect(
      has({ found, file: 'src/a.ts', code: '@venizia(blank-line-between-declarations)' }),
    ).toBe(true);
    expect(
      has({ found, file: 'src/a.ts', code: '@venizia(padding-line-between-statements)' }),
    ).toBe(true);
  });

  test('the type-aware rules report without a flag', () => {
    const root = project({
      files: {
        'src/a.ts': [
          'const load = async (): Promise<number> => {',
          '  return 1;',
          '};',
          '',
          'export const run = async (): Promise<number> => {',
          '  load();',
          '',
          '  return await 5;',
          '};',
          '',
          'export const count = (value: number | undefined): number => {',
          '  return value || 0;',
          '};',
          '',
        ].join('\n'),
      },
    });
    const found = reported({ root, files: ['src'] });
    const codes = found.map((entry) => {
      return entry.split(': ')[1];
    });

    expect(codes).toContain('typescript(no-floating-promises)');
    expect(codes).toContain('typescript(await-thenable)');
    expect(codes).toContain('typescript(prefer-nullish-coalescing)');
  });
});

describe('create({ jsPlugins, rules, overrides })', () => {
  test('a project plugin and rule add to the house rules, and an override narrows them', () => {
    const root = project({
      config: '.configs/linters/oxlint.config.ts',
      files: {
        '.configs/linters/oxlint.config.ts': [
          "import { BaseLintConfig } from '@venizia/dev-configs/linters';",
          '',
          'export default BaseLintConfig.create({',
          "  jsPlugins: ['./acme-plugin.mjs'],",
          "  rules: { 'acme/no-foo': 'error' },",
          "  overrides: [{ files: ['**/src/legacy/**'], rules: { 'acme/no-foo': 'off' } }],",
          '});',
          '',
        ].join('\n'),
        '.configs/linters/acme-plugin.mjs': [
          'export default {',
          "  meta: { name: 'acme' },",
          '  rules: {',
          "    'no-foo': {",
          '      create(context) {',
          '        return {',
          '          Identifier(node) {',
          "            if (node.name === 'foo') {",
          "              context.report({ node, message: 'no foo' });",
          '            }',
          '          },',
          '        };',
          '      },',
          '    },',
          '  },',
          '};',
          '',
        ].join('\n'),
        'src/a.ts': 'export const foo = 1;\n',
        'src/legacy/b.ts': 'export const foo = 1;\n',
      },
    });
    const found = reported({ root, files: ['src'] });

    expect(has({ found, file: 'src/a.ts', code: 'acme(no-foo)' })).toBe(true);
    expect(has({ found, file: 'src/legacy/b.ts', code: 'acme(no-foo)' })).toBe(false);
    expect(
      has({ found, file: 'src/a.ts', code: '@venizia(padding-line-between-statements)' }),
    ).toBe(false);
  });
});

describe('the toml spelling of what a rule option and the ignore list need', () => {
  const NULLABLE = 'export let a: string | null | undefined;\n';

  test('source = false switches the autofix import off, as null does in code', () => {
    const root = project({
      files: { 'src/a.ts': NULLABLE },
      toml: '\n[lint.rules]\n"@venizia/prefer-tnullable" = ["error", { source = false }]\n',
    });
    const found = reported({ root, files: ['src'] });

    expect(has({ found, file: 'src/a.ts', code: '@venizia(prefer-tnullable)' })).toBe(true);
  });

  test('declaration files are linted unless lint.toml ignores them: a preset file has no ignore list of its own', () => {
    const files = {
      'src/globals.d.ts': 'declare let x: string | null | undefined;\n',
      'src/a.ts': 'export {};\n',
    };
    const without = reported({ root: project({ files }), files: ['src'] });
    const withLine = reported({
      root: project({ files, toml: 'ignorePatterns = ["**/*.d.ts"]\n' }),
      files: ['src'],
    });

    expect(
      has({ found: without, file: 'src/globals.d.ts', code: '@venizia(prefer-tnullable)' }),
    ).toBe(true);
    expect(
      withLine.some((entry) => {
        return entry.startsWith('src/globals.d.ts');
      }),
    ).toBe(false);
  });
});
