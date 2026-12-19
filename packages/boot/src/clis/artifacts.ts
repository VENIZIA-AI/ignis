#!/usr/bin/env bun
import '../common/install-quiet-logger.ts';
import { relative } from 'node:path';
import { parseArgs } from 'node:util';
import { ArtifactIndexEmitter, ArtifactIndexGenerator } from '../generator/index.ts';
import type { IScannedArtifact } from '../generator/index.ts';
import { writeLine } from './write-line.ts';

const USAGE =
  'ignis-artifacts <generate|check> [--root src] [--out src/generated/artifacts.ts] [--ignore a,b] [--export GeneratedArtifacts] [--source-module <specifier>]... [-h, --help]';

const PARSE_OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  root: { type: 'string', default: 'src' },
  out: { type: 'string', default: 'src/generated/artifacts.ts' },
  ignore: { type: 'string' },
  export: { type: 'string', default: 'GeneratedArtifacts' },
  'source-module': { type: 'string', multiple: true },
} as const;

/** One stderr line per decorated class a user `--ignore` pattern hid; silence when nothing is hidden. */
const warnIgnored = (opts: { ignored: IScannedArtifact[]; root: string }): void => {
  for (const artifact of opts.ignored) {
    writeLine({
      fd: 2,
      line: `warning: ${artifact.className} (${artifact.type}) in ${relative(opts.root, artifact.filePath)} matches --ignore and is left out of the index`,
    });
  }
};

/** Exit code of the command, so the process exits in exactly one place. */
const run = (): number => {
  let parsed;

  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: PARSE_OPTIONS,
    });
  } catch (error) {
    writeLine({ fd: 2, line: `error: ${error instanceof Error ? error.message : String(error)}` });
    writeLine({ fd: 2, line: USAGE });

    return 2;
  }

  const { positionals, values } = parsed;

  if (values.help) {
    writeLine({ fd: 1, line: USAGE });

    return 0;
  }

  const options = {
    root: values.root,
    out: values.out,
    ignore: values.ignore
      ?.split(',')
      .map((pattern) => {
        return pattern.trim();
      })
      .filter(Boolean),
    exportName: values.export,
    sourceModules: values['source-module'],
  };

  switch (positionals[0]) {
    case 'generate': {
      const result = ArtifactIndexGenerator.generate(options);
      writeLine({
        fd: 1,
        line: `${result.written ? 'wrote' : 'up to date'} ${options.out} | ${result.artifacts.length} artifact(s)`,
      });
      warnIgnored({ ignored: result.ignored, root: options.root });

      return 0;
    }
    case 'check': {
      const result = ArtifactIndexGenerator.check(options);
      warnIgnored({ ignored: result.ignored, root: options.root });

      if (result.isFresh) {
        writeLine({ fd: 1, line: `fresh ${options.out}` });

        return 0;
      }

      writeLine({
        fd: 2,
        line: `stale ${options.out} - run: ${ArtifactIndexEmitter.renderCommand(options)}`,
      });

      return 1;
    }
    default: {
      writeLine({ fd: 2, line: USAGE });

      return 2;
    }
  }
};

process.exit(run());
