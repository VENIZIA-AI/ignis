import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import { BlankLineBetweenDeclarationsRule, houseEslintPlugin } from '../linters/house';
import { namingConventionConfigs } from './support/flat-configs';

const CONFIGS: Linter.Config[] = [
  ...namingConventionConfigs,
  {
    files: ['**/*.ts'],
    plugins: { '@venizia': houseEslintPlugin },
    rules: { [BlankLineBetweenDeclarationsRule.NAME]: BlankLineBetweenDeclarationsRule.build() },
  },
];

const findings = (code: string) => {
  return new Linter().verify(code, CONFIGS, { filename: 'src/subject.ts' }).filter((message) => {
    return message.ruleId === BlankLineBetweenDeclarationsRule.NAME;
  });
};

const fixed = (code: string) => {
  return new Linter().verifyAndFix(code, CONFIGS, { filename: 'src/subject.ts' }).output;
};

describe('@venizia/blank-line-between-declarations', () => {
  test('two exported types one under the other are reported and padded', () => {
    const code = `export type A = 1;\nexport type B = 2;\n`;

    expect(findings(code)).toHaveLength(1);
    expect(fixed(code)).toBe(`export type A = 1;\n\nexport type B = 2;\n`);
  });

  test('a doc comment between two declarations does not count as a blank line', () => {
    expect(fixed(`const a = 1;\n/** B. */\nconst b = 2;\n`)).toBe(
      `const a = 1;\n\n/** B. */\nconst b = 2;\n`,
    );
  });

  test('a comment at the end of the first line stays on that line', () => {
    expect(fixed(`const a = 1; // one\nconst b = 2;\n`)).toBe(
      `const a = 1; // one\n\nconst b = 2;\n`,
    );
  });

  test('imports, re-exports and function overloads stay together', () => {
    expect(findings(`import a from 'a';\nimport b from 'b';\n`)).toHaveLength(0);
    expect(findings(`export * from './a';\nexport { b } from './b';\n`)).toHaveLength(0);
    expect(
      findings(
        `function f(a: string): string;\nfunction f(a: number): number;\nfunction f(a: unknown) {\n  return a;\n}\n`,
      ),
    ).toHaveLength(0);
  });

  test('a blank line, and statements inside a block, are left alone', () => {
    expect(findings(`const a = 1;\n\nconst b = 2;\n`)).toHaveLength(0);
    expect(
      findings(`function f() {\n  const a = 1;\n  const b = 2;\n  return a + b;\n}\n`),
    ).toHaveLength(0);
  });
});
