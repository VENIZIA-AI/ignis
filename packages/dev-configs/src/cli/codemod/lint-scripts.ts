import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { CLIOutput } from '../../common/cli-output';
import { CodemodFile } from './files';

const USAGE = `Usage: devz codemod lint-scripts [paths...] [--write [--all] | --check]

\`devz lint\` is gone: a package runs \`bun lint\` and \`bun fmt\` with the config files named in its scripts. In every
package.json it rewrites "lint": "devz lint" (anything before \`devz lint\` stays, and so does a runner such as
\`bunx\` or \`bun node_modules/.bin/\`, which is dropped) to "bun --config=<lint.toml> lint --no-script --max-warnings=0" (\`devz lint\` failed on a warning, and so does this), and
"lint:fix": "devz lint --fix" to the same with --fix --rule=arrow-body-style:off and without the warning flag, and adds "fmt": "bun --config=<fmt.toml> fmt --no-script"
when the package has no fmt script. Every other script that still holds \`devz lint\` is listed by package and name.

The config paths are relative to the package. A package with no .configs/linters/lint.toml gets one that points at
.configs/linters/oxlint.config.ts, with ignorePatterns for declaration files, and that three-line file when it is missing
too: it exports the preset its old .configs/lints config used (BaseLintConfig, BrowserLintConfig or
ReactLintConfig). A lint.toml or oxlint.config.ts that exists is never touched. The package is listed when its old lint
files held more than the plain preset, so you move those rules by hand. fmt.toml is the package's own (.configs/formatters/fmt.toml) or else the nearest one in a
folder above it, up to the working directory (a monorepo shares the root's file: ../../.configs/formatters/fmt.toml); a
package with none is listed and its fmt script is not added.

  --write    write the changed files (without it, nothing is written); it needs a path, or --all
  --all      with --write and no path: rewrite every package.json under the working directory
  --check    dry run that exits 1 while a file would change or a package is listed (for CI)
  --help     print this text and exit

There is no --reverse: a downgrade restores the files from git.`;

const RUNNER = '(?:bunx |bun x |bun (?:\\./)?node_modules/\\.bin/|(?:\\./)?node_modules/\\.bin/)?';

const LINT_VALUE = new RegExp(`^(.*?)${RUNNER}devz lint$`);

/** The fix run leaves `arrow-body-style` out: with an `oxlint.config.ts` Bun fixes it with a fixer that drops `as X` and `satisfies X`. `lint` still reports it. */
const FIX_FLAGS = '--fix --rule=arrow-body-style:off';

const FIX_VALUE = new RegExp(`^(.*?)${RUNNER}devz lint --fix$`);

const PRESET_CLASSES = {
  base: 'BaseLintConfig',
  browser: 'BrowserLintConfig',
  react: 'ReactLintConfig',
};

/** What an old lint config holds when it is only the preset. */
const PLAIN_CONFIG =
  /^export default (?:defineConfig\()?(?:(?:Base|Browser|React)?OxlintConfigs?\.create\(\)|oxlintConfigs|houseConfigs|reactHouseConfigs)\)?;?$/;

const OLD_LINT_FILES = ['oxlint.config.mts', 'oxlint.config.ts', 'eslint.config.mjs'];

/** What one package.json becomes, and what the codemod could not do. */
interface IPackageResult {
  text: string;
  notes: string[];
  /** The lint files the package lacks. */
  creates: { file: string; content: string }[];
}

/** Rewrites the lint scripts of package.json files from `devz lint` to `bun lint` and `bun fmt`. */
export class LintScript {
  /** The first `name` (a file or a folder) in `directory` or a folder above it, up to `root`; `undefined` when none. */
  static findUp(opts: { directory: string; root: string; name: string }) {
    const { root, name } = opts;
    let directory = opts.directory;

    for (;;) {
      const candidate = join(directory, name);

      if (existsSync(candidate)) {
        return candidate;
      }

      if (directory === root || dirname(directory) === directory) {
        return undefined;
      }

      directory = dirname(directory);
    }
  }

  /** A path as a script writes it: relative to the package, always with `/`. */
  static relativeTo(opts: { directory: string; file: string }) {
    return relative(opts.directory, opts.file).split(sep).join('/');
  }

  /** The text of an old lint file of the package, or `''`. */
  static readOld(opts: { directory: string; name: string }) {
    const file = join(opts.directory, '.configs/lints', opts.name);

    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  }

  /** The preset the old lint config files of the package used. */
  static presetOf(opts: { directory: string }) {
    const text = OLD_LINT_FILES.map((name) => {
      return LintScript.readOld({ directory: opts.directory, name });
    }).join('\n');

    if (/ReactOxlintConfigs?|reactHouseConfigs/.test(text)) {
      return 'react';
    }

    return /BrowserOxlintConfigs?/.test(text) ? 'browser' : 'base';
  }

  /** Whether the old lint files hold more than the plain preset: rules, overrides, an ignore list. */
  static isCustomised(opts: { directory: string }) {
    const hasIgnore = existsSync(join(opts.directory, '.configs/lints/.ignore'));

    return (
      hasIgnore ||
      OLD_LINT_FILES.some((name) => {
        const text = LintScript.readOld({ directory: opts.directory, name })
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*\/\/.*$/gm, '')
          .replace(/import[^;]*;/g, '')
          .replace(/\s+/g, ' ')
          .trim();

        return text !== '' && !PLAIN_CONFIG.test(text);
      })
    );
  }

  /** The new text of one package.json, and what it could not do. */
  static rewrite(opts: { text: string; directory: string; root: string }): IPackageResult {
    const { text, directory, root } = opts;
    const manifest: { scripts?: Record<string, unknown> } = JSON.parse(text);
    const scripts = manifest.scripts;

    if (typeof scripts !== 'object' || scripts === null) {
      return { text, notes: [], creates: [] };
    }

    const notes: string[] = [];
    const lint = LINT_VALUE.exec(String(scripts.lint));
    const fix = FIX_VALUE.exec(String(scripts['lint:fix']));
    const next = new Map<string, unknown>(Object.entries(scripts));
    const creates: IPackageResult['creates'] = [];

    if (lint !== null || fix !== null) {
      const lintFile = join(directory, '.configs/linters/lint.toml');
      const preset = LintScript.presetOf({ directory });

      if (!existsSync(lintFile)) {
        const configFile = join(directory, '.configs/linters/oxlint.config.ts');
        const className = PRESET_CLASSES[preset];

        creates.push({
          file: lintFile,
          content:
            '[lint]\nconfig = ".configs/linters/oxlint.config.ts"\nignorePatterns = ["**/*.d.ts"]\n',
        });

        if (!existsSync(configFile)) {
          creates.push({
            file: configFile,
            content: `import { ${className} } from '@venizia/dev-configs/linters';\n\nexport default ${className}.create();\n`,
          });
        }

        if (LintScript.isCustomised({ directory })) {
          notes.push(
            'its old .configs/lints files hold more than the plain preset: move those rules to lint.toml, or to create() in oxlint.config.ts when they are a list or a plugin with options',
          );
        }
      }

      const lintPath = LintScript.relativeTo({ directory, file: lintFile });
      const command = `bun --config=${lintPath} lint --no-script`;

      if (lint !== null) {
        next.set('lint', `${lint[1]}${command} --max-warnings=0`);
      }

      if (fix !== null) {
        next.set('lint:fix', `${fix[1]}${command} ${FIX_FLAGS}`);
      }

      const fmtFile = LintScript.findUp({ directory, root, name: '.configs/formatters/fmt.toml' });

      if (!next.has('fmt') && fmtFile === undefined) {
        notes.push('no .configs/formatters/fmt.toml here or above: "fmt" script not added');
      }

      if (!next.has('fmt') && fmtFile !== undefined) {
        const fmtCommand = `bun --config=${LintScript.relativeTo({ directory, file: fmtFile })} fmt --no-script`;
        const after = fix !== null ? 'lint:fix' : 'lint';
        const entries = [...next].flatMap(([name, value]) => {
          return name === after
            ? [
                [name, value],
                ['fmt', fmtCommand],
              ]
            : [[name, value]];
        });

        next.clear();

        for (const [name, value] of entries) {
          next.set(String(name), value);
        }
      }
    }

    for (const [name, value] of next) {
      if (typeof value === 'string' && /\bdevz lint\b/.test(value)) {
        notes.push(`script "${name}" still runs devz lint: rewrite it by hand`);
      }
    }

    const isChanged = JSON.stringify([...next]) !== JSON.stringify(Object.entries(scripts));

    if (!isChanged) {
      return { text, notes, creates };
    }

    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? '  ';
    const json = JSON.stringify({ ...manifest, scripts: Object.fromEntries(next) }, null, indent);

    return {
      text: `${json.replaceAll('\n', eol)}${/\n$/.test(text) ? eol : ''}`,
      notes,
      creates,
    };
  }
}

/** `devz codemod lint-scripts`: reads the package.json files, prints what changes, writes with `--write`. */
export class LintScriptsCommand {
  static readonly USAGE = USAGE;

  static run(opts: { root: string; args: string[] }): Promise<number> {
    const { args } = opts;

    if (args.includes('--help') || args.includes('-h')) {
      CLIOutput.log(USAGE);

      return Promise.resolve(0);
    }

    const isWrite = args.includes('--write');
    const isAll = args.includes('--all');
    const isCheck = args.includes('--check');
    const paths = args.filter((arg) => {
      return !arg.startsWith('--');
    });
    const refusal = CodemodFile.refusal({ command: 'lint-scripts', isWrite, isAll, paths });

    if (refusal !== undefined) {
      CLIOutput.error(refusal);

      return Promise.resolve(2);
    }

    const root = resolve(opts.root);
    const targets =
      paths.length > 0
        ? paths.map((path) => {
            return resolve(root, path);
          })
        : [root];
    const files = targets.flatMap((target) => {
      return CodemodFile.collect({ target, pattern: /(?:^|\/)package\.json$/ });
    });
    let changed = 0;
    let listed = 0;

    for (const file of [...new Set(files)]) {
      const absolute = resolve(root, file);
      const directory = dirname(absolute);
      const text = readFileSync(absolute, 'utf8');
      const result = LintScript.rewrite({ text, directory, root });
      const name = relative(root, absolute) || 'package.json';

      if (result.text !== text) {
        changed += 1;
        CLIOutput.log(`${isWrite ? 'rewrote' : 'would rewrite'} ${name}`);

        if (isWrite) {
          writeFileSync(absolute, result.text);
        }
      }

      for (const create of result.creates) {
        changed += 1;
        CLIOutput.log(`${isWrite ? 'created' : 'would create'} ${relative(root, create.file)}`);

        if (isWrite) {
          mkdirSync(dirname(create.file), { recursive: true });
          writeFileSync(create.file, create.content);
        }
      }

      for (const note of result.notes) {
        listed += 1;
        CLIOutput.log(`${name}: ${note}`);
      }
    }

    CLIOutput.log(
      `devz codemod lint-scripts: ${changed} file(s) ${isWrite ? 'changed' : 'would change'}, ${listed} package(s) listed for you`,
    );

    return Promise.resolve(isCheck && (changed > 0 || listed > 0) ? 1 : 0);
  }
}
