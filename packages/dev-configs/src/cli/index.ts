#!/usr/bin/env bun
import { CheckCommand } from './check';
import { CleanCommand } from './clean';
import { CodemodCommand } from './codemod';
import { CLIOutput } from '../common/cli-output';

const buildUsage = (): string => {
  return `Usage: devz <command> [options]

Commands:
  check <name> [options]                        a repository check: purity, module-cycles, split-report, catalog, test-weight, test-dead-code, test-mutate, test-controls; devz check --help explains each
  clean                                         remove dist, node_modules/.cache and *.tsbuildinfo
  codemod <name> [paths...]                     rewrite code for a rule or a release (dry run unless --write); the names are listed below

Codemods: ${CodemodCommand.NAMES.join(', ')}

Run \`devz clean --help\`, \`devz codemod --help\` or \`devz codemod <name> --help\` for a command's options.`;
};

const main = async (opts: { argv: string[] }): Promise<number> => {
  const [command, ...args] = opts.argv;

  if (command === undefined || command === '--help' || command === '-h') {
    CLIOutput.log(buildUsage());

    return 0;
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

  CLIOutput.error(`devz: unknown command "${command ?? ''}"\n${buildUsage()}`);

  return 1;
};

main({ argv: process.argv.slice(2) }).then(
  (exitCode) => {
    return process.exit(exitCode);
  },
  (error: unknown) => {
    CLIOutput.error(error);
    process.exit(1);
  },
);
