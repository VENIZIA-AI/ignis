#!/usr/bin/env bun
import { CheckCommand } from './check';
import { CleanCommand } from './clean';
import { CodemodCommand } from './codemod';
import { LintCommand } from './lint';
import { CliOutput } from '../common/cli-output';

const USAGE = `Usage: devz <command> [options]

Commands:
  lint [--fix] [files]                          oxlint, ESLint and the formatter; --fix writes
  check purity --claims <file> [package] [--json]  probe every entry claimed browser-pure (needs a build)
  check module-cycles | split-report | catalog   shared repository gates; devz check --help lists their options
  clean                                         remove dist, node_modules/.cache and *.tsbuildinfo
  codemod drop-redundant-casts [paths...]       remove \`as X\` casts the compiler no longer needs (dry run unless --write)
  codemod const-classes [paths...]              turn a string-literal union into a const class (dry run unless --write)
  codemod async-style [paths...]                apply the async-style lint fixers and list the rest (dry run unless --write)
  codemod namespace-functions [paths...]        move calls of a function that moved into a class to the class form (dry run unless --write)
  codemod connector-imports [paths...]          move @venizia/ignis/<connector sub-path> imports to @venizia/ignis-connectors (dry run unless --write)
  codemod env-get [paths...]                    strip the type arguments of AppEnvs.get() for the string-reading get() (dry run unless --write)
  codemod any-aliases [paths...]                replace the removed AnyType and AnyObject aliases by what they stood for, any (--strict: unknown and Record<string, unknown>; dry run unless --write)
  codemod public-names [paths...]               rename ValueOf, ValueOrPromise, TConstructor and TAbstractConstructor and move the type guard functions to their class (dry run unless --write)
  codemod zod-schema-names [paths...]           rename the zod schema consts and inferred types @venizia/zod-schema-convention reports, with every reference (dry run unless --write)

Run \`devz clean --help\` or \`devz codemod --help\` for a command's options.`;

const main = (opts: { argv: string[] }): Promise<number> => {
  return new Promise<number>((resolve) => {
    const work = () => {
      const [command, ...args] = opts.argv;

      if (command === undefined || command === '--help' || command === '-h') {
        CliOutput.log(USAGE);

        return 0;
      }

      if (command === 'lint') {
        return LintCommand.run({ root: process.cwd(), args });
      }

      if (command === 'check') {
        return CheckCommand.run({ root: process.cwd(), args });
      }

      if (command === 'clean') {
        return CleanCommand.run({ root: process.cwd(), args });
      }

      if (command === 'codemod') {
        return CodemodCommand.run({ root: process.cwd(), args });
      }

      CliOutput.error(`devz: unknown command "${command ?? ''}"\n${USAGE}`);

      return 1;
    };

    resolve(work());
  });
};

main({ argv: process.argv.slice(2) }).then(
  (exitCode) => {
    return process.exit(exitCode);
  },
  (error: unknown) => {
    CliOutput.error(error);
    process.exit(1);
  },
);
