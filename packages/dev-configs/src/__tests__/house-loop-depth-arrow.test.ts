import { describe, expect, test } from 'bun:test';
import { ArrowBodyStyleRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const LOOP = '@venizia/no-call-in-loop-head';

const result = LintFixture.named({
  codes: {
    names: 'for (const a of items) {}\nfor (const b of this.rows.list) {}\nfor (const k in map) {}',
    entries: 'for (const a of Object.entries(map)) {}',
    chain: 'for (const a of items.filter((x) => x).map(String)) {}',
    spread: 'for (const a of [...first, make()]) {}',
    forIn: 'for (const k in keys()) {}',
    conditional: 'for (const a of cond ? list() : []) {}',
    optional: 'for (const a of rows?.read()) {}',
    inFunction: 'for (const a of [() => run()]) {}\nfor (let i = 0; i < size(); i++) {}',
    severity: 'for (const a of f()) {}',
    three: 'function f() { if (a) { if (b) { if (c) { run(); } } } }',
    four: 'function f() { if (a) { if (b) { if (c) { if (d) { run(); } } } } }',
    arrow: 'export const double = (x: number) => x * 2;',
  },
  fix: true,
});

const found = (opts: { name: string; ruleId: string }) => {
  return result(opts.name).findings.filter((finding) => {
    return finding.rule === opts.ruleId;
  });
};

const remaining = (opts: { name: string; ruleId: string }) => {
  return result(opts.name).remaining.filter((finding) => {
    return finding.rule === opts.ruleId;
  });
};

describe('@venizia/no-call-in-loop-head', () => {
  test('a name or a member chain in the head is silent', () => {
    expect(found({ name: 'names', ruleId: LOOP })).toEqual([]);
  });

  test('a call in a for-of or for-in head is reported, nested ones once', () => {
    for (const name of ['entries', 'chain', 'spread', 'forIn', 'conditional', 'optional']) {
      expect(found({ name, ruleId: LOOP }), name).toHaveLength(1);
    }
  });

  test('a call inside a function written in the head is not looked at, and a classic for is out of scope', () => {
    expect(found({ name: 'inFunction', ruleId: LOOP })).toEqual([]);
  });

  test('the house configs set it to error', () => {
    const [severity] = found({ name: 'severity', ruleId: LOOP }).map((finding) => {
      return finding.severity;
    });

    expect(severity).toBe('error');
  });
});

describe('max-depth and arrow-body-style in the house configs', () => {
  test('a fourth nested block is an error, three are not', () => {
    expect(found({ name: 'three', ruleId: 'max-depth' })).toEqual([]);
    expect(found({ name: 'four', ruleId: 'max-depth' })).toHaveLength(1);
  });

  test('an arrow takes a block and an explicit return, and --fix writes it', () => {
    const [finding] = found({ name: 'arrow', ruleId: ArrowBodyStyleRule.NAME });

    expect(finding?.severity).toBe('error');
    expect(result('arrow').fixed).toContain('return x * 2');
    expect(remaining({ name: 'arrow', ruleId: ArrowBodyStyleRule.NAME })).toEqual([]);
  });
});
