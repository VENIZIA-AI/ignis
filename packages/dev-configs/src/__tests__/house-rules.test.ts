import { describe, expect, test } from 'bun:test';
import { ConstClassValuesRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const CONST_CLASS_RULE = '@venizia/const-class-values';

const CAST_RULE = 'typescript/consistent-type-assertions';

const KEY_SETS = [
  `export interface IA extends Pick<IBase, 'a' | 'b'> {}`,
  `export interface IB extends Omit<IBase, 'a' | 'b'> {}`,
  `export class C implements Pick<IBase, 'a' | 'b'> {}`,
];

const PRESET = LintFixture.named({
  codes: {
    union: `export type TMode = 'read' | 'write';`,
    interface: `export interface IOptions { storage?: 'memory' | 'disk' }`,
    function: `export const run = (opts: { shape: 'list' | 'one' }) => opts;`,
    method: `export class Reader { read(opts: { format: 'array' | 'record' }) { return opts; } }`,
    generic: `export type TAlgorithm<T extends 'a' | 'b' = 'a'> = T;`,
    withNull: `export type TMode = 'read' | 'write' | null;`,
    onlyNull: `export type TMode = 'read' | null;`,
    notExported: `type TMode = 'read' | 'write'; export const mode: TMode = 'read';`,
    mixedNumber: `export type TId = 'auto' | number;`,
    mixedString: `export type TId = string | number;`,
    otherGeneric: `export interface ID extends IBase<'a' | 'b'> {}`,
    keySets: [
      `export type TA = Pick<{ a: 1; b: 2; c: 3 }, 'a' | 'b'>;`,
      `export type TB = Omit<{ a: 1; b: 2; c: 3 }, 'a' | 'b'>;`,
      `export type TC = Extract<'a' | 'b' | 'c', 'a' | 'b'>;`,
      `export type TD = Record<'a' | 'b', number>;`,
      `export type TE = { [K in 'a' | 'b']: number };`,
    ].join('\n'),
    ...Object.fromEntries(
      KEY_SETS.map((code, index) => {
        return [`heritage${index}`, code];
      }),
    ),
    castAs: 'const a = value as string;',
    castAny: 'const a = value as any;',
    castUnknown: 'const a = value as unknown as string;',
    castConst: "const a = ['x', 'y'] as const;",
    satisfies: 'const a = { x: 1 } satisfies Record<string, number>;',
  },
});

const flagged = (opts: { name: string; ruleId: string }) => {
  return PRESET(opts.name).findings.filter((finding) => {
    return finding.rule === opts.ruleId;
  });
};

const constClass = (name: string) => {
  return flagged({ name, ruleId: CONST_CLASS_RULE });
};

const cast = (name: string) => {
  return flagged({ name, ruleId: CAST_RULE });
};

/** The files a rule is off in: a test file and a spec file, next to the same code in a source file. */
const inFiles = LintFixture.run({
  files: {
    'src/subject.ts': `export type TMode = 'read' | 'write'; const a = value as string;`,
    'src/__tests__/a.test.ts': `export type TMode = 'read' | 'write'; const a = value as string;`,
    'src/a.spec.ts': 'const a = value as string;',
  },
});

const namePattern = LintFixture.run({
  files: {
    'src/subject.ts': `export type TJobStatus = 'a' | 'b'; export type TShape = 'c' | 'd';`,
  },
  rules: {
    [ConstClassValuesRule.NAME]: ConstClassValuesRule.build({
      severity: 'warn',
      namePattern: '(State|Status)$',
    }),
  },
  isolated: true,
});

describe('@venizia/const-class-values', () => {
  test('warns on an exported type alias that is a union of string literals', () => {
    expect(constClass('union')[0]?.severity).toBe('warning');
  });

  test('warns on a union inside an exported interface, function and class', () => {
    for (const name of ['interface', 'function', 'method', 'generic']) {
      expect(constClass(name), name).toHaveLength(1);
    }
  });

  test('ignores a null or undefined member next to the literals', () => {
    expect(constClass('withNull')).toHaveLength(1);
    expect(constClass('onlyNull')).toHaveLength(0);
  });

  test('ignores a declaration that is not exported', () => {
    expect(constClass('notExported')).toHaveLength(0);
  });

  test('ignores a union that is not made of string literals', () => {
    expect(constClass('mixedNumber')).toHaveLength(0);
    expect(constClass('mixedString')).toHaveLength(0);
  });

  test('ignores a key set in a heritage clause; another generic there still warns', () => {
    expect(
      KEY_SETS.map((_code, index) => {
        return constClass(`heritage${index}`).length;
      }),
    ).toEqual([0, 0, 0]);
    expect(constClass('otherGeneric')).toHaveLength(1);
  });

  test('ignores key sets: Pick, Omit, Extract, Exclude, Record and mapped types', () => {
    expect(constClass('keySets')).toHaveLength(0);
  });

  test('is off in test files', () => {
    const own = (path: string) => {
      return (inFiles.findings[path] ?? []).filter((finding) => {
        return finding.rule === CONST_CLASS_RULE;
      });
    };

    expect(own('src/subject.ts')).toHaveLength(1);
    expect(own('src/__tests__/a.test.ts')).toHaveLength(0);
  });

  test('namePattern narrows the rule to matching exported type aliases', () => {
    const messages = namePattern.findings['src/subject.ts'] ?? [];

    expect(
      messages.map((message) => {
        return message.line;
      }),
    ).toEqual([1]);
    expect(messages).toHaveLength(1);
  });
});

describe('typescript/consistent-type-assertions', () => {
  test('fails on `as X`, `as any` and `as unknown as X`', () => {
    expect(cast('castAs')).toHaveLength(1);
    expect(cast('castAny')).toHaveLength(1);
    expect(cast('castAs')[0]?.severity).toBe('error');
    expect(cast('castUnknown')[0]?.severity).toBe('error');
  });

  test('allows `as const` and `satisfies`', () => {
    expect(cast('castConst')).toHaveLength(0);
    expect(cast('satisfies')).toHaveLength(0);
  });

  test('is off in test files', () => {
    const own = (path: string) => {
      return (inFiles.findings[path] ?? []).filter((finding) => {
        return finding.rule === CAST_RULE;
      });
    };

    expect(own('src/subject.ts')).toHaveLength(1);
    expect(own('src/__tests__/a.test.ts')).toHaveLength(0);
    expect(own('src/a.spec.ts')).toHaveLength(0);
  });
});
