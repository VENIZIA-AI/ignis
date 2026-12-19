import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModuleCyclesCheck, ModuleGraph } from '../../checks/module-cycles';

const tmpDirs: string[] = [];

const makeFixture = (opts: { files: Record<string, string> }): string => {
  const dir = mkdtempSync(join(tmpdir(), 'ignis-module-cycles-'));
  tmpDirs.push(dir);
  const filesEntries = Object.entries(opts.files);

  for (const [name, content] of filesEntries) {
    writeFileSync(join(dir, name), content);
  }

  return dir;
};

afterAll(() => {
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('ModuleGraph.cycles', () => {
  test('reports a two-file cycle by relative path in a three-file graph', () => {
    const dir = makeFixture({
      files: {
        'a.js': "import './b.js';\nexport const a = 1;\n",
        'b.js': "import './a.js';\nexport const b = 1;\n",
        'c.js': "import './a.js';\nexport const c = 1;\n",
      },
    });

    const cycles = ModuleGraph.fromDirectory({ dir }).cycles();

    expect(cycles).toEqual([['a.js', 'b.js']]);
  });

  test('reports zero cycles once the back-edge is removed', () => {
    const dir = makeFixture({
      files: {
        'a.js': "import './b.js';\nexport const a = 1;\n",
        'b.js': 'export const b = 1;\n',
        'c.js': "import './a.js';\nexport const c = 1;\n",
      },
    });

    const cycles = ModuleGraph.fromDirectory({ dir }).cycles();

    expect(cycles).toEqual([]);
  });

  test('treats an export-star re-export as a graph edge', () => {
    const dir = makeFixture({
      files: {
        'p.js': "export * from './q.js';\n",
        'q.js': "import './p.js';\nexport const q = 1;\n",
      },
    });

    const cycles = ModuleGraph.fromDirectory({ dir }).cycles();

    expect(cycles).toEqual([['p.js', 'q.js']]);
  });

  test('does not treat a commented-out import line as an edge', () => {
    const dir = makeFixture({
      files: {
        'p2.js': "// import './q2.js';\nexport const p2 = 1;\n",
        'q2.js': "import './p2.js';\nexport const q2 = 1;\n",
      },
    });

    const cycles = ModuleGraph.fromDirectory({ dir }).cycles();

    expect(cycles).toEqual([]);
  });
});

describe('ModuleCyclesCheck.run', () => {
  const runCheck = (args: string[]) => {
    const printed: string[] = [];
    const errors: string[] = [];
    const exitCode = ModuleCyclesCheck.run({
      args,
      print: (line) => {
        printed.push(line);
      },
      printError: (line) => {
        errors.push(line);
      },
    });

    return { exitCode, printed, errors };
  };

  test('an unknown option prints one error line and the usage, and returns 2 without throwing', () => {
    const result = runCheck(['--bogus']);

    expect(result.exitCode).toBe(2);
    expect(result.printed).toEqual([]);
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]).toContain('--bogus');
    expect(result.errors[1]).toContain('usage: devz check module-cycles');
  });

  test('--max without its value returns 2 with the usage', () => {
    const result = runCheck(['somewhere', '--max']);

    expect(result.exitCode).toBe(2);
    expect(result.errors.at(-1)).toContain('usage: devz check module-cycles');
  });
});
