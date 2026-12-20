import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestControlsCheck } from '../../checks/test-controls';
import type { IControlEntry } from '../../checks/test-controls';
import { CheckCommand } from '../../cli/check';
import { CLIOutput } from '../../common/cli-output';

const SCRATCH = join(__dirname, '../../../../../.agents/local/tmp');

mkdirSync(SCRATCH, { recursive: true });

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) {
    rmSync(folder, { recursive: true, force: true });
  }
});

/** A throwaway folder under the repository's scratch, with the given files. */
const makeFolder = (files: Record<string, string>): string => {
  const root = mkdtempSync(join(SCRATCH, 'test-controls-'));
  folders.push(root);

  const fileEntries = Object.entries(files);

  for (const [file, content] of fileEntries) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), content);
  }

  return root;
};

describe('test-controls', () => {
  const SOURCE = `
    describe('gate X', () => {
      test('positive control: a bad entry is refused', () => {});
      it.skip('positive control: skipped is still a title', () => {});
      test.each([1, 2])('rows of %s', () => {});
    });
    test('unrelated', () => {});
  `;

  test('lists the titles of test, it, describe, test.each and the skip forms', async () => {
    const result = await TestControlsCheck.listTitles({ source: SOURCE });
    expect(result).toEqual([
      'gate X',
      'positive control: a bad entry is refused',
      'positive control: skipped is still a title',
      'rows of %s',
      'unrelated',
    ]);
  });

  test('every registered control found: OK', async () => {
    const root = makeFolder({ 'x.test.ts': SOURCE });

    const report = await TestControlsCheck.run({
      root,
      controls: [
        { gate: 'x', file: 'x.test.ts', titlePattern: '^positive control', min: 2 },
        { gate: 'x', file: 'x.test.ts', titlePattern: 'rows of' },
      ],
    });

    expect(report).toEqual({ checked: 2, problems: [] });
  });

  test('positive control: a pattern that no longer matches, a count that fell and a missing file are problems', async () => {
    const root = makeFolder({ 'x.test.ts': SOURCE });

    const report = await TestControlsCheck.run({
      root,
      controls: [
        { gate: 'renamed', file: 'x.test.ts', titlePattern: 'negative control' },
        { gate: 'fewer', file: 'x.test.ts', titlePattern: '^positive control', min: 3 },
        { gate: 'gone', file: 'missing.test.ts', titlePattern: '.' },
      ],
    });

    expect(
      report.problems.map((problem) => {
        return problem.entry.gate;
      }),
    ).toEqual(['renamed', 'fewer', 'gone']);
    expect(report.problems[0].message).toContain("gate 'renamed'");
    expect(report.problems[2].message).toContain('does not exist');
  });

  test('positive control: a negative fixture entry passes while the file exists and fails when it is gone', async () => {
    const root = makeFolder({ 'fixtures/plain.service.ts': 'export class PlainService {}\n' });
    const entries = [{ gate: 'scanner', file: 'fixtures/plain.service.ts', type: 'file' as const }];

    const result = await TestControlsCheck.run({ root, controls: entries });
    expect(result).toEqual({ checked: 1, problems: [] });

    rmSync(join(root, 'fixtures/plain.service.ts'));
    const report = await TestControlsCheck.run({ root, controls: entries });

    expect(report.problems).toHaveLength(1);
    expect(report.problems[0].message).toContain(
      'negative fixture fixtures/plain.service.ts does not exist',
    );
  });

  test('the command: 0 when all are found, 1 when one is gone, 2 without a registry', async () => {
    const good = makeFolder({
      'x.test.ts': SOURCE,
      'controls.json': JSON.stringify({
        controls: [{ gate: 'x', file: 'x.test.ts', titlePattern: 'unrelated' }],
      }),
    });
    const bad = makeFolder({
      'x.test.ts': SOURCE,
      'controls.json': JSON.stringify({
        controls: [{ gate: 'x', file: 'x.test.ts', titlePattern: 'removed' }],
      }),
    });

    const result = await CheckCommand.run({ root: good, args: ['test-controls', 'controls.json'] });
    expect(result).toBe(0);
    const result2 = await CheckCommand.run({ root: bad, args: ['test-controls', 'controls.json'] });
    expect(result2).toBe(1);
    const result3 = await CheckCommand.run({ root: good, args: ['test-controls'] });
    expect(result3).toBe(2);
  });
});

describe('unknown values in the JSON input', () => {
  test('test-controls reports an unknown type with the entry it came from', async () => {
    const root = makeFolder({ 'x.test.ts': "test('unrelated', () => {});" });
    const controls: IControlEntry[] = JSON.parse(
      '[{ "gate": "typo", "file": "x.test.ts", "type": "fil" }]',
    );

    const report = await TestControlsCheck.run({ root, controls });

    expect(report.problems).toHaveLength(1);
    expect(report.problems[0].entry.gate).toBe('typo');
    expect(report.problems[0].message).toContain("unknown type 'fil'");
    expect(report.problems[0].message).toContain('x.test.ts');
  });
});

describe('the check names', () => {
  test('every name CheckCommand lists is a check it runs, not an unknown one', async () => {
    const errors: string[] = [];
    const spy = spyOn(CLIOutput, 'error').mockImplementation((line: string) => {
      errors.push(line);
    });
    const logSpy = spyOn(CLIOutput, 'log').mockImplementation(() => {});

    try {
      for (const name of CheckCommand.NAMES) {
        await CheckCommand.run({ root: makeFolder({}), args: [name, '--help'] });
      }
    } finally {
      spy.mockRestore();
      logSpy.mockRestore();
    }

    expect(
      errors.filter((line) => {
        return line.includes('unknown check');
      }),
    ).toEqual([]);
  });
});
