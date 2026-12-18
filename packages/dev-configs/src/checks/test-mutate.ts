import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import type { TConstValue } from '../linters/rules/common';

/** What a ledger line expects of the candidate test under the mutant. */
export class CandidateExpectations {
  static readonly RED = 'red';
  static readonly VACUOUS = 'vacuous';
}

/** One of `CandidateExpectations`. */
export type TCandidateExpectation = TConstValue<typeof CandidateExpectations>;

/**
 * Replays the mutation proof of the trim-tests method. A ledger line says: "this test (the
 * candidate) is redundant because that test (the survivor) already catches the same break". The
 * replay applies the break (the mutant) to a file, runs the survivor and the candidate, and puts the
 * file back. The survivor must go red. The candidate must go red too, unless the line says it is
 * vacuous and a second mutant leaves it green as well.
 *
 * The mutant edits the file the test really loads: the package's own `src` for a test that imports
 * through the `#src/` alias, or the `dist` of the dependency for a test that reaches another package
 * through its `exports`. A rebuild is never needed.
 */
export interface IMutant {
  /** Repository-relative file to edit (a `src` file, or a `dist` file of a dependency). */
  file: string;
  /** Text that must occur exactly once in the file. */
  find: string;
  replace: string;
}

/** One ledger line: a candidate test that the survivor test makes redundant, or one that proves nothing (`vacuous`). */
export interface ILedgerLine {
  id: string;
  /** Repository-relative test file that is deleted. */
  candidate: string;
  /**
   * Run only the cases whose name matches (`bun test -t`).
   *
   * @default the whole file
   */
  candidateName?: string;
  /** Repository-relative test file that stays. */
  survivor: string;
  survivorName?: string;
  /**
   * The break. An array applies every edit together: a survivor in the package that owns the code
   * loads its `src`, a candidate in another package loads that package's `dist`, so one break is two edits.
   */
  mutant: IMutant | IMutant[];
  /** The source line the mutant stands for, `path:line`; recorded, not used by the replay. */
  srcLine?: string;
  /**
   * `red`: the candidate must fail. `vacuous`: it must stay green under `mutant` AND `secondMutant`.
   *
   * @default 'red'
   */
  expectCandidate?: TCandidateExpectation;
  secondMutant?: IMutant | IMutant[];
}

/** The mutation ledger: every line to replay. */
export interface ILedger {
  mutants: ILedgerLine[];
}

/** Result of replaying one ledger line; `ok` is false when the claim does not hold, with the reason in `problem`. */
export interface ILedgerResult {
  id: string;
  survivorRed: boolean;
  candidateRed: boolean;
  /** Only for a `vacuous` line: whether the candidate also stayed green under the second mutant. */
  candidateGreenUnderSecond?: boolean;
  ok: boolean;
  problem?: string;
}

const CANDIDATE_EXPECTATIONS: ReadonlySet<string> = new Set([
  CandidateExpectations.RED,
  CandidateExpectations.VACUOUS,
]);

const TEST_TIMEOUT_MILLISECONDS = 300_000;

/** The one place this tool builds an `Error`: `getError` would make dev-configs depend on inversion, which depends on dev-configs. */
const replayError = (message: string): Error => {
  // eslint-disable-next-line @venizia/no-new-error -- getError would be a dev-configs -> inversion cycle
  return new Error(message);
};

/** The nearest folder at or above the test file that holds a `package.json`: where `bun test` runs. */
const packageDirectoryOf = (opts: { root: string; file: string }): string => {
  let current = dirname(join(opts.root, opts.file));

  for (;;) {
    if (existsSync(join(current, 'package.json'))) {
      return current;
    }

    const parent = dirname(current);

    if (parent === current || parent.length < opts.root.length) {
      return opts.root;
    }

    current = parent;
  }
};

/** Runs one test file (or the cases matching `name`) and reports whether it failed. */
const runIsRed = (opts: { root: string; file: string; name?: string }): boolean => {
  const directory = packageDirectoryOf({ root: opts.root, file: opts.file });
  const target = join(opts.root, opts.file).slice(directory.length + 1);
  const args = ['test', target, '--max-concurrency=6', ...(opts.name ? ['-t', opts.name] : [])];
  const result = spawnSync('bun', args, {
    cwd: directory,
    encoding: 'utf8',
    timeout: TEST_TIMEOUT_MILLISECONDS,
    killSignal: 'SIGKILL',
    env: { ...process.env, NODE_ENV: 'test' },
  });

  if (result.error) {
    throw replayError(`[test-mutate] could not run bun test ${target}: ${result.error.message}`);
  }

  // A name filter that matches nothing runs no case and exits 0: that would read as "green" and could
  // hide a typo as a vacuous test, so a run that executed nothing is an unusable ledger line.
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const passed = Number(/^\s*(\d+) pass/m.exec(output)?.[1] ?? 0);
  const failed = Number(/^\s*(\d+) fail/m.exec(output)?.[1] ?? 0);

  if (passed + failed === 0) {
    throw replayError(
      `[test-mutate] bun test ${target}${opts.name ? ` -t ${opts.name}` : ''} ran no case | check the file and the name`,
    );
  }

  return result.status !== 0 || failed > 0;
};

/** Applies `mutant`, runs `action`, and puts the file back byte for byte, verified byte for byte. */
const withMutant = <T>(opts: {
  root: string;
  mutant: IMutant;
  scratch: string;
  id: string;
  action: () => T;
}): T => {
  const path = join(opts.root, opts.mutant.file);
  const original = readFileSync(path);
  const text = original.toString('utf8');
  const occurrences = text.split(opts.mutant.find).length - 1;

  if (occurrences !== 1) {
    throw replayError(
      `[test-mutate][${opts.id}] \`find\` occurs ${occurrences} times in ${opts.mutant.file}, it must occur exactly once`,
    );
  }

  mkdirSync(opts.scratch, { recursive: true });
  const backup = join(opts.scratch, `test-mutate-${opts.id.replace(/[^\w.-]/g, '_')}.orig`);

  if (existsSync(backup)) {
    throw replayError(
      `[test-mutate][${opts.id}] a backup from an interrupted run exists: ${backup} | restore ${opts.mutant.file} from it, then delete it`,
    );
  }

  writeFileSync(backup, original);

  let outcome: { value: T } | { error: unknown };

  try {
    writeFileSync(
      path,
      text.replace(opts.mutant.find, () => {
        return opts.mutant.replace;
      }),
    );
    outcome = { value: opts.action() };
  } catch (error) {
    outcome = { error };
  }

  // Restored whatever the action did, and checked, before its result or error is passed on.
  writeFileSync(path, original);

  if (!readFileSync(path).equals(original)) {
    throw replayError(
      `[test-mutate][${opts.id}] ${opts.mutant.file} was not restored | the backup is ${backup}`,
    );
  }

  rmSync(backup, { force: true });

  if ('error' in outcome) {
    throw outcome.error;
  }

  return outcome.value;
};

/** Applies every edit of `mutant`, runs `action`, and puts each file back byte for byte, verified byte for byte. */
const withMutants = <T>(opts: {
  root: string;
  mutant: IMutant | IMutant[];
  scratch: string;
  id: string;
  action: () => T;
}): T => {
  const edits = Array.isArray(opts.mutant) ? opts.mutant : [opts.mutant];

  const apply = (index: number): T => {
    return index === edits.length
      ? opts.action()
      : withMutant({
          root: opts.root,
          mutant: edits[index],
          scratch: opts.scratch,
          id: `${opts.id}-${index}`,
          action: () => {
            return apply(index + 1);
          },
        });
  };

  return apply(0);
};

/** Replays the mutation ledger of the trim-tests method: applies each break, runs the survivor and candidate tests, and restores the file. */
export class TestMutateCheck {
  /** Replays every line; never throws for a green survivor (that is a result), only for an unusable ledger. */
  static replayLedger(opts: { root: string; ledger: ILedger; scratch?: string }): ILedgerResult[] {
    const root = resolve(opts.root);
    const scratch = opts.scratch ?? join(root, '.agents/local/tmp');
    const results: ILedgerResult[] = [];

    // Every line first: a typo in the last one must not cost the test runs of the others.
    for (const { id, expectCandidate } of opts.ledger.mutants) {
      if (expectCandidate !== undefined && !CANDIDATE_EXPECTATIONS.has(expectCandidate)) {
        throw replayError(
          `[test-mutate][${id}] unknown expectCandidate '${expectCandidate}' | expected: ${[...CANDIDATE_EXPECTATIONS].join(', ')}`,
        );
      }
    }

    for (const line of opts.ledger.mutants) {
      const { survivorRed, candidateRed } = withMutants({
        root,
        mutant: line.mutant,
        scratch,
        id: line.id,
        action: () => {
          return {
            survivorRed: runIsRed({ root, file: line.survivor, name: line.survivorName }),
            candidateRed: runIsRed({ root, file: line.candidate, name: line.candidateName }),
          };
        },
      });
      const result: ILedgerResult = { id: line.id, survivorRed, candidateRed, ok: true };
      const expectation = line.expectCandidate ?? CandidateExpectations.RED;

      if (!survivorRed) {
        result.ok = false;
        result.problem =
          'the survivor stayed green under the mutant: it does not cover the behaviour';
      } else if (expectation === CandidateExpectations.RED && !candidateRed) {
        result.ok = false;
        result.problem =
          'the candidate stayed green under the mutant: record it as vacuous with a second mutant, or pick a mutant it checks';
      } else if (expectation === CandidateExpectations.VACUOUS) {
        if (!line.secondMutant) {
          result.ok = false;
          result.problem = 'a vacuous line needs a secondMutant';
        } else if (candidateRed) {
          result.ok = false;
          result.problem = 'the candidate went red under the mutant: it is not vacuous';
        } else {
          TestMutateCheck.replaySecondMutant({
            root,
            scratch,
            line,
            secondMutant: line.secondMutant,
            result,
          });
        }
      }

      results.push(result);
    }

    return results;
  }

  private static replaySecondMutant(opts: {
    root: string;
    scratch: string;
    line: ILedgerLine;
    secondMutant: IMutant | IMutant[];
    result: ILedgerResult;
  }): void {
    const { root, scratch, line, secondMutant, result } = opts;
    const greenUnderSecond = !withMutants({
      root,
      mutant: secondMutant,
      scratch,
      id: `${line.id}-second`,
      action: () => {
        return runIsRed({ root, file: line.candidate, name: line.candidateName });
      },
    });
    result.candidateGreenUnderSecond = greenUnderSecond;

    if (!greenUnderSecond) {
      result.ok = false;
      result.problem = 'the candidate went red under the second mutant: it is not vacuous';
    }
  }

  /** The report lines of a replay, one per ledger line and a closing tally. */
  static formatLedgerResults(opts: { results: ILedgerResult[] }): string[] {
    const { results } = opts;
    const lines = results.map((result) => {
      return `${result.ok ? 'ok  ' : 'FAIL'} ${result.id}: survivor ${result.survivorRed ? 'red' : 'GREEN'}, candidate ${result.candidateRed ? 'red' : 'green'}${result.problem ? ` | ${result.problem}` : ''}`;
    });
    const failed = results.filter((result) => {
      return !result.ok;
    }).length;
    lines.push(
      `\n[test-mutate] ${results.length - failed}/${results.length} ledger lines hold${failed ? `, ${failed} do not` : ''}.`,
    );

    return lines;
  }
}
