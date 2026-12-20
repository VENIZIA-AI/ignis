import { describe, expect, test } from 'bun:test';
import { ArrowBodyStyleRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = ArrowBodyStyleRule.NAME;

const fixAll = (opts: { codes: string[]; extension?: string }) => {
  return LintFixture.batch({
    codes: opts.codes,
    rules: { [NAME]: 'error' },
    isolated: true,
    fix: true,
    extension: opts.extension,
  });
};

/** The source text, the text the fixer writes: the body is copied as written, so a cast, `satisfies` and parentheses survive. */
const CASES: Array<[string, string, string]> = [
  ['a value', 'export const a = () => 1;', 'export const a = () => { return 1; };'],
  [
    'an object literal in parentheses',
    'export const a = () => ({ id: 1 });',
    'export const a = () => { return ({ id: 1 }); };',
  ],
  [
    'a cast of an object literal',
    'export const a = () => ({ id }) as User;',
    'export const a = () => { return ({ id }) as User; };',
  ],
  [
    'satisfies',
    'export const a = () => ({ id }) satisfies User;',
    'export const a = () => { return ({ id }) satisfies User; };',
  ],
  [
    'as const',
    'export const a = () => ({ id: 1 }) as const;',
    'export const a = () => { return ({ id: 1 }) as const; };',
  ],
  [
    'a member after a cast',
    'export const a = () => (({ id }) as User).id;',
    'export const a = () => { return (({ id }) as User).id; };',
  ],
  [
    'a comma expression in parentheses',
    'export const a = () => (f(), g());',
    'export const a = () => { return (f(), g()); };',
  ],
  [
    'a multi-line template literal, left as written',
    'export const a = () => `one\n  two`;',
    'export const a = () => { return `one\n  two`; };',
  ],
  [
    'a string, which must stay a value and never become a directive',
    "export const a = () => 'use strict';",
    "export const a = () => { return 'use strict'; };",
  ],
  [
    'a comment inside the body',
    'export const a = () => f(/* why */ 1);',
    'export const a = () => { return f(/* why */ 1); };',
  ],
  [
    'a line comment after the opening parenthesis, copied with the value on the next line',
    'export const a = () => ( // note\n  1\n);',
    'export const a = () => { return ( // note\n  1\n); };',
  ],
  [
    'a block comment between => and the body, which goes before return',
    'export const a = () => /* why */ 1;',
    'export const a = () => { /* why */ return 1; };',
  ],
  [
    'a line comment between => and the body, which goes before return',
    'export const a = () =>\n  // why\n  1;',
    'export const a = () => { // why\nreturn 1; };',
  ],
  [
    'an async arrow, awaited value kept',
    'export const a = async () => await f();',
    'export const a = async () => { return await f(); };',
  ],
  ['void', 'export const a = () => void f();', 'export const a = () => { return void f(); };'],
  ['an arrow as a call argument', 'run(() => f(), 1);', 'run(() => { return f(); }, 1);'],
  [
    'an arrow in an object property',
    'export const o = { go: (x: number) => x + 1 };',
    'export const o = { go: (x: number) => { return x + 1; } };',
  ],
  [
    'a class property',
    'export class A { run = () => this.x; }',
    'export class A { run = () => { return this.x; }; }',
  ],
  [
    'a typed arrow',
    'export const a = (x: number): number => x * 2;',
    'export const a = (x: number): number => { return x * 2; };',
  ],
];

describe('@venizia/arrow-body-style: the fix copies the body as written', () => {
  const results = fixAll({
    codes: CASES.map(([, code]) => {
      return code.replaceAll('\\n', '\n');
    }),
  });

  for (let index = 0; index < CASES.length; index += 1) {
    const [title, code, expected] = CASES[index] ?? ['', '', ''];

    test(title, () => {
      const result = results[index];

      expect(result?.findings, code).toHaveLength(1);
      expect(result?.fixed).toBe(expected.replaceAll('\\n', '\n'));
      expect(result?.remaining).toEqual([]);
    });
  }
});

describe('@venizia/arrow-body-style: what is not reported', () => {
  test('a block body, an arrow that already returns in a block, and a body that is a block-like object', () => {
    const results = LintFixture.batch({
      codes: [
        'export const a = () => { return 1; };',
        'export const a = () => {};',
        'export const a = () => { "use strict"; return 1; };',
      ],
      rules: { [NAME]: 'error' },
      isolated: true,
    });

    for (const result of results) {
      expect(result.findings).toEqual([]);
    }
  });
});

describe('@venizia/arrow-body-style: arrows inside arrows and in a .tsx file', () => {
  test('a nested arrow is fixed from the outside in, until nothing is left', () => {
    const [result] = fixAll({ codes: ['export const a = () => () => 1;'] });

    expect(result?.fixed).toBe('export const a = () => { return () => { return 1; }; };');
    expect(result?.remaining).toEqual([]);
  });

  test('a generic arrow in a .tsx file and an element body keep their text', () => {
    const [generic, element] = fixAll({
      codes: [
        'export const a = <T,>(x: T) => x;',
        'export const a = () => <div className="x">{1}</div>;',
      ],
      extension: 'tsx',
    });

    expect(generic?.fixed).toBe('export const a = <T,>(x: T) => { return x; };');
    expect(element?.fixed).toBe('export const a = () => { return <div className="x">{1}</div>; };');
  });

  test('the fixed text is idempotent: a second pass finds nothing and writes nothing', () => {
    const [first] = fixAll({ codes: ['export const a = () => ({ id }) as User;'] });
    const [second] = fixAll({ codes: [first?.fixed ?? ''] });

    expect(second?.findings).toEqual([]);
    expect(second?.fixed).toBe(first?.fixed);
  });
});

describe('@venizia/arrow-body-style: the presets', () => {
  test('both presets carry it, and the built-in rule is not on beside it', () => {
    for (const preset of ['base', 'react'] as const) {
      const result = LintFixture.run({
        files: { 'src/a.ts': 'export const a = () => ({ id }) as User;\n' },
        preset,
        fix: true,
      });

      expect(result.fixed['src/a.ts'], preset).toContain('{ return ({ id }) as User; }');
    }
  });
});
