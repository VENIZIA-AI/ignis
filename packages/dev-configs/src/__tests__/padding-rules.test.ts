import { describe, expect, test } from 'bun:test';
import { LinesBetweenClassMembersRule, PaddingLineBetweenStatementsRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

/** The two padding rules alone, as the house preset sets them: a finding or a fix is theirs and no other rule's. */
const RULES = {
  [PaddingLineBetweenStatementsRule.NAME]: PaddingLineBetweenStatementsRule.build(),
  [LinesBetweenClassMembersRule.NAME]: LinesBetweenClassMembersRule.build(),
};

/** The text `bun lint --fix` leaves, and what it still reports: a fix that does not settle is a rule fight. */
const settle = (code: string) => {
  const [result] = LintFixture.batch({ codes: [code], rules: RULES, isolated: true, fix: true });

  return result ?? { findings: [], remaining: [], fixed: '' };
};

/** Runs the padding rules on `code` with `--fix` and returns the fixed source. */
const fixed = (code: string): string => {
  return settle(code).fixed;
};

/** The findings the padding rules leave after the fix. */
const leftover = (code: string): string[] => {
  return settle(code).remaining.map((finding) => {
    return `${finding.rule}: ${finding.message}`;
  });
};

describe('a blank line after the import block', () => {
  test('is added between the last import and the first statement', () => {
    expect(fixed(`import a from 'a';\nimport b from 'b';\nconst x = a + b;\n`)).toBe(
      `import a from 'a';\nimport b from 'b';\n\nconst x = a + b;\n`,
    );
  });

  test('is not added between two imports', () => {
    const code = `import a from 'a';\nimport b from 'b';\n\nexport const x = a + b;\n`;

    expect(fixed(code)).toBe(code);
  });
});

describe('a blank line before a return that follows other statements', () => {
  test('is added after a statement', () => {
    expect(fixed(`function f() {\n  const x = 1;\n  return x;\n}\n`)).toBe(
      `function f() {\n  const x = 1;\n\n  return x;\n}\n`,
    );
  });

  test('is not added when the return is the only statement', () => {
    const code = `function f() {\n  return 1;\n}\n`;

    expect(fixed(code)).toBe(code);
  });
});

describe('a blank line between class members', () => {
  test('is added between methods', () => {
    expect(fixed(`class A {\n  a() {\n    return 1;\n  }\n  b() {\n    return 2;\n  }\n}\n`)).toBe(
      `class A {\n  a() {\n    return 1;\n  }\n\n  b() {\n    return 2;\n  }\n}\n`,
    );
  });

  test('may be left out after a one-line member', () => {
    const code = `class A {\n  x = 1;\n  y = 2;\n\n  a() {\n    return this.x;\n  }\n}\n`;

    expect(fixed(code)).toBe(code);
  });

  test('overload signatures stay together', () => {
    const code = `class A {\n  f(a: string): void;\n  f(a: number): void;\n  f(a: unknown): void {\n    void a;\n  }\n}\n`;

    expect(fixed(code)).toBe(code);
  });
});

describe('a blank line around a block-like statement', () => {
  test('is added after one that another statement follows', () => {
    expect(fixed(`function f(a: boolean) {\n  if (a) {\n    g();\n  }\n  h();\n}\n`)).toBe(
      `function f(a: boolean) {\n  if (a) {\n    g();\n  }\n\n  h();\n}\n`,
    );
  });

  test('is added before one that follows other statements', () => {
    expect(fixed(`function f(a: boolean) {\n  h();\n  if (a) {\n    g();\n  }\n}\n`)).toBe(
      `function f(a: boolean) {\n  h();\n\n  if (a) {\n    g();\n  }\n}\n`,
    );
  });

  test('covers for, while, do, switch, try and a bare block', () => {
    const before = [
      'function f(xs: number[]) {',
      '  a();',
      '  for (const x of xs) {',
      '    b(x);',
      '  }',
      '  while (c()) {',
      '    d();',
      '  }',
      '  do {',
      '    e();',
      '  } while (c());',
      '  switch (xs.length) {',
      '    case 0: {',
      '      break;',
      '    }',
      '  }',
      '  try {',
      '    g();',
      '  } catch {',
      '    h();',
      '  }',
      '  {',
      '    i();',
      '  }',
      '  j();',
      '}',
      '',
    ].join('\n');
    const output = fixed(before);

    expect(
      output.split('\n').filter((line) => {
        return line === '';
      }),
    ).toHaveLength(8);
    expect(leftover(before)).toEqual([]);
  });

  test('stacked case labels stay together, and cases may be separated or not', () => {
    const code = [
      'function f(a: string) {',
      '  switch (a) {',
      "    case 'A':",
      "    case 'a': {",
      '      return 1;',
      '    }',
      "    case 'B':",
      "    case 'b': {",
      '      return 2;',
      '    }',
      '',
      '    default: {',
      '      return 3;',
      '    }',
      '  }',
      '}',
      '',
    ].join('\n');

    expect(fixed(code)).toBe(code);
  });

  test('an else or catch chain is one statement and is not split', () => {
    const code = [
      'function f(a: boolean) {',
      '  if (a) {',
      '    g();',
      '  } else {',
      '    h();',
      '  }',
      '',
      '  try {',
      '    g();',
      '  } catch {',
      '    h();',
      '  } finally {',
      '    i();',
      '  }',
      '}',
      '',
    ].join('\n');

    expect(fixed(code)).toBe(code);
  });

  test('a labelled loop is padded from its label, whatever stands between the label and the loop', () => {
    const before =
      'function f(xs: number[]) {\n  a();\n  outer:\n\n  for (const x of xs) {\n    b(x);\n  }\n}\n';

    expect(fixed(before)).toBe(
      'function f(xs: number[]) {\n  a();\n\n  outer:\n\n  for (const x of xs) {\n    b(x);\n  }\n}\n',
    );
  });

  test('no blank line is needed at the start or the end of a block', () => {
    const code = `function f(a: boolean) {\n  if (a) {\n    g();\n  }\n}\n`;

    expect(fixed(code)).toBe(code);
  });

  test('a one-line statement before another one-line statement is untouched', () => {
    const code = `function f() {\n  a();\n  b();\n  c();\n}\n`;

    expect(fixed(code)).toBe(code);
  });

  test('a declaration whose value ends in a block counts as block-like', () => {
    expect(fixed(`const a = 1;\nconst f = () => {\n  return a;\n};\nconst b = 2;\n`)).toBe(
      `const a = 1;\n\nconst f = () => {\n  return a;\n};\n\nconst b = 2;\n`,
    );
  });
});

describe('the rules do not fight each other', () => {
  test('one pass settles a mixed file', () => {
    const code = [
      "import a from 'a';",
      'export class A {',
      '  x = 1;',
      '  m(b: boolean) {',
      '    const y = a;',
      '    if (b) {',
      '      return y;',
      '    }',
      '    return this.x;',
      '  }',
      '  n() {',
      '    return 1;',
      '  }',
      '}',
      '',
    ].join('\n');

    expect(leftover(code)).toEqual([]);
  });
});

describe('where the rules are wired', () => {
  const ruleNames = [PaddingLineBetweenStatementsRule.NAME, LinesBetweenClassMembersRule.NAME];

  test.each(['base', 'react'] as const)('the %s preset turns both rules on as errors', (preset) => {
    const file = 'src/a.ts';
    const code =
      "import a from 'a';\nexport class A {\n  m() {\n    return a;\n  }\n  n() {\n    return 1;\n  }\n}\n";
    const result = LintFixture.run({ files: { [file]: code }, preset });

    for (const ruleName of ruleNames) {
      const severities = (result.findings[file] ?? [])
        .filter((finding) => {
          return finding.rule === ruleName;
        })
        .map((finding) => {
          return finding.severity;
        });

      expect(severities, ruleName).toContain('error');
      expect(
        severities.filter((severity) => {
          return severity !== 'error';
        }),
        ruleName,
      ).toEqual([]);
    }
  });

  test('the rule names are the house ones', () => {
    expect(ruleNames).toEqual([
      '@venizia/padding-line-between-statements',
      '@venizia/lines-between-class-members',
    ]);
  });
});
