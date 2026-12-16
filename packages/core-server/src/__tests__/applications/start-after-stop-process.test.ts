import { describe, expect, test } from 'bun:test';
import path from 'node:path';

const FIXTURE = path.join(import.meta.dir, 'fixtures', 'stopped-start.ts');

/** What the process reported, and its exit code. A process that hangs fails the test at its timeout. */
const run = async (args: string[]) => {
  const child = Bun.spawn([process.execPath, FIXTURE, ...args], {
    cwd: path.join(import.meta.dir, '..', '..', '..'),
    stdout: 'pipe',
    stderr: 'ignore',
  });
  const answer = new Response(child.stdout);
  const output = await answer.text();
  const code = await child.exited;
  const reports = output
    .split('\n')
    .filter((line) => {
      return line.startsWith('REPORT ');
    })
    .map((line) => {
      return line.slice('REPORT '.length);
    });

  return { code, reports };
};

const STOPPED = 'Error: [FixtureApplication] stopped before start() completed';

/** How the caller of `start()` treats its rejection, and what the process then does once everything is closed. */
const CALLERS = [
  { caller: 'uncaught', code: 0, end: ['exit 0'] },
  { caller: 'catch', code: 0, end: [STOPPED, 'exit 0'] },
  { caller: 'catch-exit', code: 1, end: [STOPPED, 'exit 1'] },
];

describe('a process asked to end while its application starts', () => {
  for (const { caller, code, end } of CALLERS) {
    test(`during the boot (${caller}): closes what the boot opened late, then exits ${code}`, async () => {
      const outcome = await run(['boot', caller]);

      expect(outcome).toEqual({ code, reports: ['opened', 'closed', ...end] });
    }, 20_000);

    test(`during a post-start hook (${caller}): the next hook does not run, and it exits ${code}`, async () => {
      const outcome = await run(['post-start', caller]);

      expect(outcome).toEqual({ code, reports: end });
    }, 20_000);
  }
});
