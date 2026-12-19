import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

const CLI = resolve(process.cwd(), 'src', 'cli', 'index.ts');

const run = (args: string[]) => {
  const result = Bun.spawnSync(['bun', CLI, ...args]);

  return { exitCode: result.exitCode, stdout: result.stdout.toString() };
};

describe('devz --help', () => {
  test('names every codemod that devz codemod --list prints', () => {
    const listed = run(['codemod', '--list']).stdout.split('\n').filter(Boolean);
    const help = run(['--help']).stdout;
    const named = new Set(
      [...help.matchAll(/^ {2}codemod ([a-z-]+)/gm)].map((match) => {
        return match[1];
      }),
    );

    expect(listed.length).toBeGreaterThan(0);
    const missing = listed.filter((name) => {
      return !named.has(name);
    });

    expect(missing).toEqual([]);
  });
});
