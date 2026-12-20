import { describe, expect, test } from 'bun:test';
import { BlankLineBetweenDeclarationsRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const result = LintFixture.named({
  codes: {
    twoTypes: 'export type A = 1;\nexport type B = 2;\n',
    docComment: 'const a = 1;\n/** B. */\nconst b = 2;\n',
    trailingComment: 'const a = 1; // one\nconst b = 2;\n',
    imports: "import a from 'a';\nimport b from 'b';\n",
    reexports: "export * from './a';\nexport { b } from './b';\n",
    overloads:
      'function f(a: string): string;\nfunction f(a: number): number;\nfunction f(a: unknown) {\n  return a;\n}\n',
    blankLine: 'const a = 1;\n\nconst b = 2;\n',
    insideBlock: 'function f() {\n  const a = 1;\n  const b = 2;\n  return a + b;\n}\n',
  },
  rules: { [BlankLineBetweenDeclarationsRule.NAME]: BlankLineBetweenDeclarationsRule.build() },
  isolated: true,
  fix: true,
});

const reported = (name: string) => {
  return result(name).findings.filter((finding) => {
    return finding.rule === BlankLineBetweenDeclarationsRule.NAME;
  });
};

describe('@venizia/blank-line-between-declarations', () => {
  test('two exported types one under the other are reported and padded', () => {
    expect(reported('twoTypes')).toHaveLength(1);
    expect(result('twoTypes').fixed).toBe('export type A = 1;\n\nexport type B = 2;\n');
  });

  test('a doc comment between two declarations does not count as a blank line', () => {
    expect(result('docComment').fixed).toBe('const a = 1;\n\n/** B. */\nconst b = 2;\n');
  });

  test('a comment at the end of the first line stays on that line', () => {
    expect(result('trailingComment').fixed).toBe('const a = 1; // one\n\nconst b = 2;\n');
  });

  test('imports, re-exports and function overloads stay together', () => {
    for (const name of ['imports', 'reexports', 'overloads']) {
      expect(reported(name), name).toHaveLength(0);
    }
  });

  test('a blank line, and statements inside a block, are left alone', () => {
    expect(reported('blankLine')).toHaveLength(0);
    expect(reported('insideBlock')).toHaveLength(0);
  });
});
