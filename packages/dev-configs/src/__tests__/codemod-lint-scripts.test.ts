import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { LintScriptsCommand } from '../cli/codemod/lint-scripts';
import { CLIOutput } from '../common/cli-output';
import { GitFixture } from './git-fixture';

const directory = mkdtempSync(join(tmpdir(), 'lint-scripts-'));

const put = (opts: { file: string; text: string }) => {
  const path = join(directory, opts.file);

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, opts.text);
};

const manifest = (scripts: Record<string, string>) => {
  return `${JSON.stringify({ name: 'x', scripts }, null, 2)}\n`;
};

const read = (file: string) => {
  return readFileSync(join(directory, file), 'utf8');
};

const scriptsOf = (file: string) => {
  return JSON.parse(read(file)).scripts;
};

const run = async (args: string[]) => {
  const logs: string[] = [];
  const log = spyOn(CLIOutput, 'log').mockImplementation((text: string) => {
    logs.push(text);
  });
  const code = await LintScriptsCommand.run({ root: directory, args });

  log.mockRestore();

  return { code, logs };
};

const LINT = 'devz lint';

const FIX = 'devz lint --fix';

const BUN = 'bun --config=.configs/linters/lint.toml lint --no-script';

/** `devz lint` denied warnings, so the `lint` script keeps doing it; `lint:fix` does not. */
const BUN_LINT = `${BUN} --max-warnings=0`;

/** The fix run leaves `arrow-body-style` out: Bun's fixer for it drops `as X` and `satisfies X`. */
const BUN_FIX = `${BUN} --fix --rule=arrow-body-style:off`;

const CUSTOM =
  'its old .configs/lints files hold more than the plain preset: move those rules to lint.toml, or to create() in oxlint.config.ts when they are a list or a plugin with options';

const withLintToml = (folder: string) => {
  put({ file: `${folder}/.configs/linters/lint.toml`, text: '[lint]\n' });
};

describe('devz codemod lint-scripts', () => {
  beforeAll(() => {
    GitFixture.init({ root: directory });
    withLintToml('.');
    put({ file: '.configs/formatters/fmt.toml', text: '[fmt]\n' });
    put({
      file: 'package.json',
      text: manifest({ lint: LINT, 'lint:fix': FIX, test: 'bun test' }),
    });
    // two levels deep, something before devz lint, the root's fmt.toml shared
    withLintToml('packages/a');
    put({
      file: 'packages/a/package.json',
      text: manifest({ lint: `bun run check:artifacts && ${LINT}`, 'lint:fix': FIX }),
    });
    // three levels deep, its own fmt.toml, lint:fix before lint, runners before devz lint
    withLintToml('apps/web/ui');
    put({ file: 'apps/web/ui/.configs/formatters/fmt.toml', text: '[fmt]\n' });
    put({
      file: 'apps/web/ui/package.json',
      text: manifest({ 'lint:fix': `bunx ${FIX}`, lint: `bun node_modules/.bin/${LINT}` }),
    });
    // no lint.toml: a react config that is only the preset, three levels deep
    put({
      file: 'apps/web/site/.configs/lints/oxlint.config.mts',
      text: "import { defineConfig } from 'oxlint';\nimport { ReactOxlintConfigs } from '@venizia/dev-configs/linters/oxlint';\nexport default defineConfig(ReactOxlintConfigs.create());\n",
    });
    put({ file: 'apps/web/site/package.json', text: manifest({ lint: LINT }) });
    // no lint.toml and a config with a rule of its own
    put({
      file: 'packages/b/.configs/lints/oxlint.config.mts',
      text: "import { defineConfig } from 'oxlint';\nimport { oxlintConfigs } from '@venizia/dev-configs/linters/oxlint';\nexport default defineConfig({ ...oxlintConfigs, rules: { 'no-console': 'off' } });\n",
    });
    put({ file: 'packages/b/package.json', text: manifest({ lint: LINT, 'lint:fix': FIX }) });
    // no lint.toml, but an oxlint.config.ts of its own
    put({ file: 'packages/f/.configs/linters/oxlint.config.ts', text: '// mine\n' });
    put({ file: 'packages/f/package.json', text: manifest({ lint: LINT }) });
    // no lint.toml and only an eslint config that names the react house rules
    put({
      file: 'packages/g/.configs/lints/eslint.config.mjs',
      text: "import { reactHouseConfigs } from '@venizia/dev-configs/linters';\nexport default reactHouseConfigs;\n",
    });
    put({ file: 'packages/g/package.json', text: manifest({ lint: LINT }) });
    // its own fmt script is kept without a note; other scripts that hold devz lint are listed
    withLintToml('packages/c');
    put({
      file: 'packages/c/package.json',
      text: manifest({
        lint: LINT,
        fmt: 'oxfmt',
        'lint:ci': `${LINT} --max-warnings 0`,
        check: `${LINT} && bun test`,
        other: 'echo devz lintel',
      }),
    });
    // a CRLF file with four-space indentation keeps both
    withLintToml('packages/d');
    put({
      file: 'packages/d/package.json',
      text: manifest({ lint: LINT }).replaceAll('  ', '    ').replaceAll('\n', '\r\n'),
    });
    // a manifest with no scripts, and a node_modules copy, are not touched
    put({ file: 'packages/e/package.json', text: '{"name":"e"}' });
    put({ file: 'node_modules/p/package.json', text: manifest({ lint: LINT }) });
    execFileSync('git', ['add', '-A'], { cwd: directory });
  });

  afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  test('a dry run writes nothing and --check fails while there is work', async () => {
    const before = read('packages/a/package.json');
    const { code, logs } = await run(['--check']);

    expect(code).toBe(1);
    expect(read('packages/a/package.json')).toBe(before);
    expect(existsSync(join(directory, 'packages/b/.configs/linters/lint.toml'))).toBe(false);
    expect(logs).toContain('would rewrite packages/a/package.json');
    expect(logs).toContain('would create packages/b/.configs/linters/lint.toml');
    expect(logs).toContain('would create packages/b/.configs/linters/oxlint.config.ts');
    expect(logs).toContain('would create packages/f/.configs/linters/lint.toml');
    expect(logs).not.toContain('would create packages/f/.configs/linters/oxlint.config.ts');
  });

  test('--write needs a path or --all', async () => {
    const error = spyOn(CLIOutput, 'error').mockImplementation(() => {});
    const { code } = await run(['--write']);

    error.mockRestore();
    expect(code).toBe(2);
  });

  test('each package gets the paths it can run, whatever runner stood before devz lint', async () => {
    await run(['--write', '--all']);

    expect(scriptsOf('package.json')).toEqual({
      lint: BUN_LINT,
      'lint:fix': BUN_FIX,
      fmt: 'bun --config=.configs/formatters/fmt.toml fmt --no-script',
      test: 'bun test',
    });
    expect(scriptsOf('packages/a/package.json')).toEqual({
      lint: `bun run check:artifacts && ${BUN_LINT}`,
      'lint:fix': BUN_FIX,
      fmt: 'bun --config=../../.configs/formatters/fmt.toml fmt --no-script',
    });
    expect(scriptsOf('apps/web/ui/package.json')).toEqual({
      'lint:fix': BUN_FIX,
      fmt: 'bun --config=.configs/formatters/fmt.toml fmt --no-script',
      lint: BUN_LINT,
    });
  });

  test('a package without lint.toml gets the lint.toml and the three-line config of the preset its old config named', () => {
    expect(read('apps/web/site/.configs/linters/lint.toml')).toBe(
      '[lint]\nconfig = ".configs/linters/oxlint.config.ts"\nignorePatterns = ["**/*.d.ts"]\n',
    );
    expect(read('apps/web/site/.configs/linters/oxlint.config.ts')).toBe(
      "import { ReactLintConfig } from '@venizia/dev-configs/linters';\n\nexport default ReactLintConfig.create();\n",
    );
    expect(scriptsOf('apps/web/site/package.json').lint).toBe(BUN_LINT);
    expect(read('packages/b/.configs/linters/oxlint.config.ts')).toContain(
      'BaseLintConfig.create()',
    );
    expect(read('packages/g/.configs/linters/oxlint.config.ts')).toContain(
      'ReactLintConfig.create()',
    );
  });

  test('a lint.toml or oxlint.config.ts that exists is left alone', () => {
    expect(existsSync(join(directory, 'packages/a/.configs/linters/oxlint.config.ts'))).toBe(false);
    expect(read('packages/a/.configs/linters/lint.toml')).toBe('[lint]\n');
    expect(read('packages/f/.configs/linters/oxlint.config.ts')).toBe('// mine\n');
    expect(read('packages/f/.configs/linters/lint.toml')).toContain(
      'config = ".configs/linters/oxlint.config.ts"',
    );
  });

  test('what the code cannot move is listed by package and script name', async () => {
    const dry = await run(['--check']);

    expect(dry.logs).not.toContain(`apps/web/site/package.json: ${CUSTOM}`);
    expect(dry.logs).toContain(
      'packages/c/package.json: script "lint:ci" still runs devz lint: rewrite it by hand',
    );
    expect(dry.logs).toContain(
      'packages/c/package.json: script "check" still runs devz lint: rewrite it by hand',
    );
    expect(
      dry.logs.some((line) => {
        return line.includes('"other"') || line.includes('script "fmt"');
      }),
    ).toBe(false);
    expect(dry.code).toBe(1);
  });

  test('a config with more than the preset is listed on the run that creates the lint.toml', async () => {
    // packages/b was created by the write run above; run again on a fresh copy of its manifest
    put({ file: 'packages/b/.configs/linters/lint.toml', text: '[lint]\n' });
    rmSync(join(directory, 'packages/b/.configs/linters/lint.toml'));
    put({ file: 'packages/b/package.json', text: manifest({ lint: LINT }) });

    const { logs } = await run(['packages/b']);

    expect(logs).toContain(`packages/b/package.json: ${CUSTOM}`);
  });

  test('a package with its own fmt script keeps it', () => {
    expect(scriptsOf('packages/c/package.json').fmt).toBe('oxfmt');
    expect(scriptsOf('packages/c/package.json').lint).toBe(BUN_LINT);
  });

  test('a file keeps its line ending and indentation; a node_modules copy and a manifest with no scripts are left alone', () => {
    const text = read('packages/d/package.json');

    expect(text).toContain('\r\n    "scripts"');
    expect(text.replaceAll('\r\n', '')).not.toContain('\n');
    expect(read('packages/e/package.json')).toBe('{"name":"e"}');
    expect(read('node_modules/p/package.json')).toBe(manifest({ lint: LINT }));
  });
});
