import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import { LinesBetweenClassMembersRule, PaddingLineBetweenStatementsRule } from '../linters/house';
import { FlatConfigs } from './support/flat-configs';

/**
 * The two padding rules are ports of `@stylistic/padding-line-between-statements` and
 * `@stylistic/lines-between-class-members` with the options of the house preset fixed in. Each row is a source that
 * `@stylistic/eslint-plugin` 6.1.0 was run on with those options: the lines it reported and the text its fixer wrote. The
 * values are written out, so the plugin need not stay installed.
 */
const CASES = [
  {
    name: 'overloadBlank',
    code: 'class S {\n  a() {\n    return 1;\n  }\n  run(x: string): string;\n\n  run(x: string | number): string | number {\n    return x;\n  }\n}\n',
    lines: [],
    fixed:
      'class S {\n  a() {\n    return 1;\n  }\n  run(x: string): string;\n\n  run(x: string | number): string | number {\n    return x;\n  }\n}\n',
  },
  {
    name: 'overloadTight',
    code: 'class S {\n  a() {\n    return 1;\n  }\n  run(x: string): string;\n  run(x: string | number): string | number {\n    return x;\n  }\n}\n',
    lines: [6],
    fixed:
      'class S {\n  a() {\n    return 1;\n  }\n\n  run(x: string): string;\n  run(x: string | number): string | number {\n    return x;\n  }\n}\n',
  },
  {
    name: 'overloadOk',
    code: 'class S {\n  a() {\n    return 1;\n  }\n\n  run(x: string): string;\n  run(x: string | number): string | number {\n    return x;\n  }\n}\n',
    lines: [],
    fixed:
      'class S {\n  a() {\n    return 1;\n  }\n\n  run(x: string): string;\n  run(x: string | number): string | number {\n    return x;\n  }\n}\n',
  },
  {
    name: 'abstractMulti',
    code: 'abstract class S {\n  abstract findOne(opts: {\n    id: string;\n  }): Promise<void>;\n  findMany() {\n    return 1;\n  }\n}\n',
    lines: [],
    fixed:
      'abstract class S {\n  abstract findOne(opts: {\n    id: string;\n  }): Promise<void>;\n  findMany() {\n    return 1;\n  }\n}\n',
  },
  {
    name: 'abstractOne',
    code: 'abstract class S {\n  abstract a(): void;\n  abstract b(): void;\n}\n',
    lines: [],
    fixed: 'abstract class S {\n  abstract a(): void;\n  abstract b(): void;\n}\n',
  },
  {
    name: 'localClass',
    code: 'function build() {\n  const x = 1;\n  class Local {\n    a = x;\n  }\n  return Local;\n}\n',
    lines: [6],
    fixed:
      'function build() {\n  const x = 1;\n  class Local {\n    a = x;\n  }\n\n  return Local;\n}\n',
  },
  {
    name: 'iface',
    code: 'const a = 1;\ninterface I {\n  a: string;\n}\nconst b = 2;\n',
    lines: [],
    fixed: 'const a = 1;\ninterface I {\n  a: string;\n}\nconst b = 2;\n',
  },
  {
    name: 'enumm',
    code: 'const a = 1;\nenum E {\n  A,\n}\nconst b = 2;\n',
    lines: [],
    fixed: 'const a = 1;\nenum E {\n  A,\n}\nconst b = 2;\n',
  },
  {
    name: 'ns',
    code: 'const a = 1;\nnamespace N {\n  export const q = 1;\n}\nconst b = 2;\n',
    lines: [],
    fixed: 'const a = 1;\nnamespace N {\n  export const q = 1;\n}\nconst b = 2;\n',
  },
  {
    name: 'typeLit',
    code: 'const a = 1;\ntype T = {\n  a: string;\n};\nconst b = 2;\n',
    lines: [],
    fixed: 'const a = 1;\ntype T = {\n  a: string;\n};\nconst b = 2;\n',
  },
  {
    name: 'obj',
    code: 'const a = 1;\nconst o = {\n  a: 1,\n};\nconst b = 2;\n',
    lines: [],
    fixed: 'const a = 1;\nconst o = {\n  a: 1,\n};\nconst b = 2;\n',
  },
  {
    name: 'arrow',
    code: 'const a = 1;\nconst f = () => {\n  a;\n};\nconst b = 2;\n',
    lines: [2, 5],
    fixed: 'const a = 1;\n\nconst f = () => {\n  a;\n};\n\nconst b = 2;\n',
  },
  {
    name: 'labeled',
    code: 'const list = [1];\nconst a = 1;\nouter:\n\nfor (const x of list) {\n  break outer;\n}\n',
    lines: [3],
    fixed:
      'const list = [1];\nconst a = 1;\n\nouter:\n\nfor (const x of list) {\n  break outer;\n}\n',
  },
  {
    name: 'labeledTight',
    code: 'const list = [1];\nconst a = 1;\nouter: for (const x of list) {\n  break outer;\n}\n',
    lines: [3],
    fixed: 'const list = [1];\nconst a = 1;\n\nouter: for (const x of list) {\n  break outer;\n}\n',
  },
  {
    name: 'exportDefault',
    code: 'const a = 1;\nexport default a;\nexport const b = 2;\n',
    lines: [],
    fixed: 'const a = 1;\nexport default a;\nexport const b = 2;\n',
  },
  {
    name: 'expClass',
    code: 'const a = 1;\nexport class K {\n  q = 1;\n}\nexport const b = 2;\n',
    lines: [],
    fixed: 'const a = 1;\nexport class K {\n  q = 1;\n}\nexport const b = 2;\n',
  },
  {
    name: 'staticBlock',
    code: 'class S {\n  static {\n    foo();\n  }\n  a = 1;\n}\n',
    lines: [5],
    fixed: 'class S {\n  static {\n    foo();\n  }\n\n  a = 1;\n}\n',
  },
];

const CONFIGS = FlatConfigs.fromOverrides([
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    rules: {
      [PaddingLineBetweenStatementsRule.NAME]: PaddingLineBetweenStatementsRule.build(),
      [LinesBetweenClassMembersRule.NAME]: LinesBetweenClassMembersRule.build(),
    },
  },
]);

describe('the padding rules report and fix as @stylistic does', () => {
  for (const { name, code, lines, fixed } of CASES) {
    test(name, () => {
      const reported = new Linter().verify(code, CONFIGS, { filename: 'a.ts' }).map((message) => {
        return message.line;
      });

      expect(reported).toEqual(lines);
      expect(new Linter().verifyAndFix(code, CONFIGS, { filename: 'a.ts' }).output).toBe(fixed);
    });
  }
});
