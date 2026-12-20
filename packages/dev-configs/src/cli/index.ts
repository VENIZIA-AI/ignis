#!/usr/bin/env bun
import { CLIOutput } from '../common/cli-output';
import { CheckCommand } from './check';
import { CleanCommand } from './clean';

const CODEMODS_REMOVED =
  'devz codemod: removed in 0.5.2; run the codemods from @venizia/dev-configs 0.5.1.';

const buildUsage = (): string => {
  return `Usage: devz <command> [options]

Commands:
  check <name> [options]                        a repository check: ${CheckCommand.NAMES.join(', ')}; devz check --help explains each
  clean                                         remove dist, node_modules/.cache and *.tsbuildinfo

Run \`devz clean --help\` for a command's options.`;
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
    CLIOutput.error(CODEMODS_REMOVED);

    return 1;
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
