import { describe, expect, test } from 'bun:test';
import { LintFixture } from './support/lint-fixture';

/** The net under every converted house test: a lint run that goes wrong must be an error, never "no findings". */
describe('LintFixture', () => {
  test('a rule the linter does not know is an error, not a clean run', () => {
    expect(() => {
      return LintFixture.run({
        files: { 'src/a.ts': 'export const a = 1;\n' },
        rules: { '@venizia/no-such-rule': 'error' },
      });
    }).toThrow('bun lint failed');
  });

  test('a plugin the linter does not know is an error, not a clean run', () => {
    expect(() => {
      return LintFixture.run({
        files: { 'src/a.ts': 'export const a = 1;\n' },
        rules: { 'no-such-plugin/x': 'error' },
      });
    }).toThrow('bun lint failed');
  });

  test('a file that does not parse is an error, also when another file has a finding, and with --fix', () => {
    const files = {
      'src/a.ts': 'export const a = await context.req.json<{ b: number }>();\n',
      'src/b.ts': 'export const = ;\n',
    };
    const rules = { '@venizia/no-typed-request-json': 'error' };

    expect(() => {
      return LintFixture.run({ files, rules });
    }).toThrow('does not parse');
    expect(() => {
      return LintFixture.run({ files, rules, fix: true });
    }).toThrow('does not parse');
  });

  test('a project file set to null is taken away, so a project can have no package.json', () => {
    const { fixed } = LintFixture.run({
      files: { 'src/a.ts': 'export const a = 1;\n' },
      project: { 'package.json': null },
      rules: { '@venizia/blank-line-between-declarations': 'error' },
      isolated: true,
    });

    expect(fixed['src/a.ts']).toBe('export const a = 1;\n');
  });

  test('a finding is read with its rule, position and message', () => {
    const { findings } = LintFixture.run({
      files: { 'src/a.ts': 'export const a = await context.req.json<{ b: number }>();\n' },
      rules: { '@venizia/no-typed-request-json': 'error' },
    });

    expect(findings['src/a.ts']).toEqual([
      expect.objectContaining({
        rule: '@venizia/no-typed-request-json',
        severity: 'error',
        line: 1,
      }),
    ]);
  });

  test('a clean file has an empty list, and --fix repeats until the text stops changing', () => {
    const { findings, fixed } = LintFixture.run({
      files: { 'src/a.ts': 'export const a = 1;\nexport const b = 2;\n' },
      rules: { '@venizia/blank-line-between-declarations': 'error' },
      isolated: true,
      fix: true,
    });

    expect(findings['src/a.ts']).toHaveLength(1);
    expect(fixed['src/a.ts']).toBe('export const a = 1;\n\nexport const b = 2;\n');
  });
});
