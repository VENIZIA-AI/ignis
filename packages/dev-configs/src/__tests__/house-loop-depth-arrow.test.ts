import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import { houseConfigs } from './support/flat-configs';

const CONFIGS = houseConfigs;

/** The findings of `ruleId` on `code` under the house configs. */
const findings = (opts: { code: string; ruleId: string }) => {
  return new Linter()
    .verify(opts.code, CONFIGS, { filename: 'src/subject.ts' })
    .filter((message) => {
      return message.ruleId === opts.ruleId;
    });
};

const LOOP = '@venizia/no-call-in-loop-head';

describe('@venizia/no-call-in-loop-head', () => {
  test('a name or a member chain in the head is silent', () => {
    const code =
      'for (const a of items) {}\nfor (const b of this.rows.list) {}\nfor (const k in map) {}';

    expect(findings({ code, ruleId: LOOP })).toEqual([]);
  });

  test('a call in a for-of or for-in head is reported, nested ones once', () => {
    const heads = [
      'for (const a of Object.entries(map)) {}',
      'for (const a of items.filter((x) => x).map(String)) {}',
      'for (const a of [...first, make()]) {}',
      'for (const k in keys()) {}',
      'for (const a of cond ? list() : []) {}',
      'for (const a of rows?.read()) {}',
    ];

    for (const code of heads) {
      expect(findings({ code, ruleId: LOOP })).toHaveLength(1);
    }
  });

  test('a call inside a function written in the head is not looked at, and a classic for is out of scope', () => {
    const code = 'for (const a of [() => run()]) {}\nfor (let i = 0; i < size(); i++) {}';

    expect(findings({ code, ruleId: LOOP })).toEqual([]);
  });

  test('the house configs set it to error', () => {
    const [severity] = findings({ code: 'for (const a of f()) {}', ruleId: LOOP }).map((m) => {
      return m.severity;
    });

    expect(severity).toBe(2);
  });
});

describe('max-depth and arrow-body-style in the house configs', () => {
  test('a fourth nested block is an error, three are not', () => {
    const three = 'function f() { if (a) { if (b) { if (c) { run(); } } } }';
    const four = 'function f() { if (a) { if (b) { if (c) { if (d) { run(); } } } } }';

    expect(findings({ code: three, ruleId: 'max-depth' })).toEqual([]);
    expect(findings({ code: four, ruleId: 'max-depth' })).toHaveLength(1);
  });

  test('an arrow takes a block and an explicit return, and --fix writes it', () => {
    const code = 'export const double = (x: number) => x * 2;';
    const [finding] = findings({ code, ruleId: 'arrow-body-style' });
    const { output } = new Linter().verifyAndFix(code, CONFIGS, { filename: 'src/subject.ts' });

    expect(finding?.severity).toBe(2);
    expect(output).toContain('return x * 2');
    expect(findings({ code: output, ruleId: 'arrow-body-style' })).toEqual([]);
  });
});
