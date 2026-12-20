import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { CLIOutput } from '../../../common/cli-output';
import { CodemodFile } from '../files';
import { ZodNamePlanner } from './planner';
import type { TTypeScript } from './types';

const USAGE = `Usage: devz codemod zod-schema-names [paths...] [--write [--all] | --check] [--ignore <name>[,<name>]]

Renames what the lint rule @venizia/zod-schema-convention reports by name: a const that holds a zod schema becomes
PascalCase ending in Schema (userSchema to UserSchema, SALE_ORDER to SaleOrderSchema, lateOrderSchema2 to
LateOrder2Schema), and a type inferred from XSchema becomes TX (TXInput for an input type next to an output type), or
XType (XInputType) when something else holds TX. Of two types of one schema that want one name, the one declared first
takes it and the other is listed. TypeScript's language service renames every reference in
the project: the git repository of the working directory, whatever paths are given. The paths choose which declarations
are renamed. Comments and strings are left as they are, a shorthand property keeps its key, and a name that a const and
its type share is split into both new names.

A name is listed with its reason and left alone when nothing can be derived from it, the new name is already visible,
a place reads it by a string, a module that exports a value is read as one (its keys are the export names; a type is
no key), a JavaScript or template file imports it, an
import of it does not resolve to a source file, the package that exports it can be installed by others (not
"private": true and with exports, main, module or types), or the project would not type-check after the rename. The
other checks of the rule (strict objects, z.any, z.coerce, .passthrough) and deprecated zod APIs are not touched.
Test files declare nothing that is renamed, as the rule skips them; their references are renamed.

  --write          write the changed files (without it, nothing is written); it needs a path, or --all
  --all            with --write and no path: rename every reported name of the project
  --check          dry run that exits 1 while a file would change or a name is listed (for CI)
  --ignore <name>  names to leave alone, as the rule's "ignore" option; may be given more than once
  --help           print this text and exit

With no flag it lists what would change and writes nothing. --write refuses, whole, a rename that reaches a file with
local changes (changed since staged, or untracked), so git can undo the codemod. Run your typecheck after.`;

/** A usage error: nothing was read or written. */
const USAGE_ERROR_CODE = 2;

const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

class ZodSchemaNamesFlags {
  static readonly WRITE = '--write';
  static readonly ALL = '--all';
  static readonly CHECK = '--check';
  static readonly IGNORE = '--ignore';
  static readonly HELP = '--help';
  static readonly HELP_SHORT = '-h';

  static readonly SCHEME_SET = new Set<string>([
    this.WRITE,
    this.ALL,
    this.CHECK,
    this.HELP,
    this.HELP_SHORT,
  ]);

  static isValid(value: string): boolean {
    return this.SCHEME_SET.has(value);
  }
}

interface IZodSchemaNamesArguments {
  flags: string[];
  paths: string[];
  ignore: string[];
  error?: string;
}

/**
 * `devz codemod zod-schema-names [paths...] [--write [--all] | --check] [--ignore <name>]`. It is a dry run unless
 * `--write` is given. `--check` is the same dry run, and exits 1 while a file would change or a name is listed.
 */
export class ZodSchemaNamesCommand {
  static readonly USAGE = USAGE;

  static async run(opts: { root: string; args: string[] }): Promise<number> {
    const { args } = opts;
    const { flags, paths, ignore, error } = ZodSchemaNamesCommand.parse({ args });

    if (
      flags.includes(ZodSchemaNamesFlags.HELP) ||
      flags.includes(ZodSchemaNamesFlags.HELP_SHORT)
    ) {
      CLIOutput.log(USAGE);

      return 0;
    }

    const isWrite = flags.includes(ZodSchemaNamesFlags.WRITE);
    const isCheck = flags.includes(ZodSchemaNamesFlags.CHECK);
    const refusal =
      error ??
      (isWrite && isCheck
        ? `devz codemod: ${ZodSchemaNamesFlags.WRITE} and ${ZodSchemaNamesFlags.CHECK} contradict each other`
        : CodemodFile.refusal({
            command: 'zod-schema-names',
            isWrite,
            isAll: flags.includes(ZodSchemaNamesFlags.ALL),
            paths,
          }));

    if (refusal !== undefined) {
      CLIOutput.error(`${refusal}\n${USAGE}`);

      return USAGE_ERROR_CODE;
    }

    let typescript: TTypeScript;

    try {
      const loaded = await import('typescript');
      typescript = loaded.default;
    } catch (cause) {
      CLIOutput.error(
        `devz codemod: the "typescript" package is required to read your sources (${String(cause)})`,
      );

      return 1;
    }

    try {
      await import('eslint');
      await import('typescript-eslint');
    } catch (cause) {
      CLIOutput.error(
        `devz codemod: the "eslint" and "typescript-eslint" packages are required to run the lint rule that finds the names: bun add -d eslint typescript-eslint (${String(cause)})`,
      );

      return 1;
    }

    const cwd = realpathSync(opts.root);
    const root = ZodSchemaNamesCommand.projectRoot({ cwd });

    const shown = (file: string) => {
      return relative(cwd, file).split(sep).join('/') || file;
    };

    const files = CodemodFile.collect({ target: root });
    const known = new Set(files);
    const targets = new Set<string>();

    for (const path of paths.length > 0 ? paths : ['.']) {
      const target = realpathSync(resolve(cwd, path));
      const found = CodemodFile.collect({ target }).filter((file) => {
        return known.has(file);
      });

      if (found.length === 0) {
        CLIOutput.warn(
          `devz codemod: no source files under "${shown(target)}" (git ignores the path, it holds none, or it is outside the project): nothing was read`,
        );
      }

      for (const file of found) {
        targets.add(file);
      }
    }

    const plan = await ZodNamePlanner.plan({
      typescript,
      root,
      files,
      targets: [...targets],
      ignore,
      blocked: (isWrite ? CodemodFile.dirty({ target: root }) : undefined) ?? new Set(),
      shown,
    });

    for (const unit of plan.units) {
      const names = [...new Set([unit.valueName, unit.typeName])].filter((name) => {
        return name !== unit.oldName;
      });
      CLIOutput.log(
        `rename  ${shown(unit.file)}:${unit.line}  ${unit.oldName} -> ${names.join(', ')}`,
      );
    }

    for (const entry of plan.listed) {
      CLIOutput.warn(`listed  ${shown(entry.file)}:${entry.line}  ${entry.name}: ${entry.reason}`);
    }

    for (const [file, change] of plan.changes) {
      CLIOutput.log(
        `${isWrite ? 'changed' : 'would change'}  ${shown(file)}  (${change.places} place(s))`,
      );

      if (isWrite) {
        // The services read the text without its byte order mark: put it back.
        const hasMark = readFileSync(file, 'utf8').startsWith(BYTE_ORDER_MARK);
        writeFileSync(file, `${hasMark ? BYTE_ORDER_MARK : ''}${change.text}`);
      }
    }

    const changed = plan.changes.size;
    CLIOutput.log(
      `devz codemod zod-schema-names: ${changed} file(s) ${isWrite ? 'changed' : 'would change'}, ${plan.units.length} name(s) ${isWrite ? 'renamed' : 'would be renamed'}, ${plan.listed.length} listed`,
    );

    if (!isWrite && changed > 0) {
      CLIOutput.log(
        `Nothing was written. Run again with ${ZodSchemaNamesFlags.WRITE} to apply, then run your typecheck.`,
      );
    }

    if (isWrite && plan.isBlocked) {
      return 1;
    }

    return isCheck && changed + plan.listed.length > 0 ? 1 : 0;
  }

  private static parse(opts: { args: string[] }): IZodSchemaNamesArguments {
    const found: IZodSchemaNamesArguments = { flags: [], paths: [], ignore: [] };
    const rest = [...opts.args];

    while (rest.length > 0) {
      const argument = rest.shift() ?? '';

      if (argument === ZodSchemaNamesFlags.IGNORE) {
        const names = rest.shift();

        if (names === undefined || names.startsWith('-')) {
          found.error = `devz codemod: ${ZodSchemaNamesFlags.IGNORE} needs a name`;
        } else {
          found.ignore.push(...names.split(','));
        }
      } else if (!argument.startsWith('-')) {
        found.paths.push(argument);
      } else if (ZodSchemaNamesFlags.isValid(argument)) {
        found.flags.push(argument);
      } else {
        found.error = `devz codemod: unknown option "${argument}"`;
      }
    }

    return found;
  }

  /** The git repository `cwd` is in, where importers of a name are looked for; `cwd` itself outside git. */
  private static projectRoot(opts: { cwd: string }): string {
    try {
      const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: opts.cwd,
        encoding: 'utf8',
        stdio: 'pipe',
      });

      return realpathSync(top.trim());
    } catch (cause) {
      CLIOutput.warn(
        `devz codemod: no git repository here, so the project is the working directory (${String(cause).split('\n')[0]})`,
      );

      return opts.cwd;
    }
  }
}
