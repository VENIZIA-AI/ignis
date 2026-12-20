import { describe, expect, test } from 'bun:test';
import { PADDING_OFF } from './padding-off';
import { LintFixture } from './support/lint-fixture';

const INLINE = '@venizia/no-inline-await';

const RETURN = '@venizia/no-return-await';

const wrap = (body: string) => {
  return `async function run() {\n  ${body}\n}`;
};

/** Every snippet linted and fixed (up to ten passes, as `bun lint --fix` is repeated) under the house preset without the padding rules. */
const lint = (opts: { codes: string[]; extension?: string; fix?: boolean }) => {
  // `curly` is off: with it on, `bun lint --fix` braces an unbraced `if` first, and the hoist then happens inside the braces.
  return LintFixture.batch({ ...opts, rules: { ...PADDING_OFF, curly: 'off' } });
};

const only = (opts: { findings: { rule: string }[]; ruleId: string }) => {
  return opts.findings.filter((finding) => {
    return finding.rule === opts.ruleId;
  });
};

describe('@venizia/no-inline-await: where an await is allowed', () => {
  test('a whole statement and a whole declaration initializer are silent', () => {
    const code = [
      'async function run() {',
      '  await first();',
      '  const one = await second();',
      '  const { two } = await third();',
      '  let [three] = await fourth();',
      '  for await (const entry of stream()) { void entry; }',
      '}',
    ].join('\n');
    const [result] = lint({ codes: [code] });

    expect(only({ findings: result?.findings ?? [], ruleId: INLINE })).toEqual([]);
  });

  test('every other position reports', () => {
    const positions = [
      'g(await f())',
      'g(...(await f()))',
      'const a = [await f()]',
      'const a = { key: await f() }',
      'const a = cond ? await f() : 1',
      'const a = (await f()) && b',
      'const a = b || (await f())',
      'const a = `x${await f()}`',
      'const a = (await f()).value',
      'x = await f()',
      '[x, y] = await f()',
      'const a = (await f()) as number',
      'const a = !(await f())',
      'if (await f()) { run() }',
      'if (!(await f())) { run() }',
      'throw await f()',
      'const a = (await import(name)).default',
    ];
    const results = lint({
      codes: positions.map((position) => {
        return `async function run() {\n  let x; let y; const cond = true; const b = 1; const name = 'n';\n  ${position};\n}`;
      }),
    });

    positions.forEach((position, index) => {
      expect(
        only({ findings: results[index]?.findings ?? [], ruleId: INLINE }).length,
        position,
      ).toBeGreaterThan(0);
    });
  });

  test("a returned await is no-return-await's, not this rule's", () => {
    const [result] = lint({
      codes: ['async function run() { return await f(); }\nconst arrow = async () => await f();'],
    });

    expect(only({ findings: result?.findings ?? [], ruleId: INLINE })).toEqual([]);
    expect(only({ findings: result?.findings ?? [], ruleId: RETURN })).toHaveLength(2);
  });

  test('return g(await f()) and return (await f()).x report', () => {
    const [result] = lint({
      codes: ['async function run() { if (a) { return g(await f()); } return (await f()).x; }'],
    });

    expect(only({ findings: result?.findings ?? [], ruleId: INLINE })).toHaveLength(2);
  });

  test('applies to test files too', () => {
    const [result] = lint({
      codes: ["test('x', async () => { expect(await f()).toBe(1); });"],
      extension: 'test.ts',
    });

    expect(only({ findings: result?.findings ?? [], ruleId: INLINE })).toHaveLength(1);
  });

  test('is on in the house preset', () => {
    const [result] = LintFixture.batch({ codes: ['async function run() { g(await f()); }'] });

    expect(only({ findings: result?.findings ?? [], ruleId: INLINE })).toHaveLength(1);
  });
});

describe('@venizia/no-inline-await: the fix', () => {
  test('an expect(await f()) becomes a declaration and a plain expect', () => {
    const [out] = lint({ codes: [wrap('expect(await f()).toBe(1);')], fix: true });

    expect(out?.fixed).toBe(wrap('const result = await f();\n  expect(result).toBe(1);'));
    expect(only({ findings: out?.remaining ?? [], ruleId: INLINE })).toEqual([]);
  });

  test('parentheses that only grouped the await go with it', () => {
    const [first, second] = lint({
      codes: [wrap('const a = (await f()).value;'), wrap('if (!(await f())) { run(); }')],
      fix: true,
    });

    expect(first?.fixed).toBe(wrap('const result = await f();\n  const a = result.value;'));
    expect(second?.fixed).toBe(wrap('const result = await f();\n  if (!result) { run(); }'));
  });

  test('a return is hoisted too', () => {
    const [out] = lint({ codes: [wrap('return g(await f());')], fix: true });

    expect(out?.fixed).toBe(wrap('const result = await f();\n  return g(result);'));
  });

  test('an assignment is hoisted', () => {
    const [out] = lint({ codes: [wrap('let x;\n  x = await f();\n  return x;')], fix: true });

    expect(out?.fixed).toBe(
      wrap('let x;\n  const result = await f();\n  x = result;\n  return x;'),
    );
  });

  test('two awaits in two statements get two names, and never one already in use', () => {
    const [out] = lint({
      codes: [wrap('g(await a());\n  g(await b());\n  const result = 1; void result;')],
      fix: true,
    });

    expect(out?.fixed).toContain('const result2 = await a();');
    expect(out?.fixed).toContain('const result3 = await b();');
    expect(only({ findings: out?.remaining ?? [], ruleId: INLINE })).toEqual([]);
  });

  test('two awaits in one statement are both hoisted, in source order', () => {
    const [out] = lint({ codes: [wrap('g(await a(), await b());')], fix: true });

    expect(out?.fixed).toBe(
      wrap('const result = await a();\n  const result2 = await b();\n  g(result, result2);'),
    );
  });

  test('is not made when something that does more than read runs before the await', () => {
    const code = wrap('g(first(), await f());');
    const [out] = lint({ codes: [code], fix: true });

    expect(out?.fixed).toBe(code);
    expect(only({ findings: out?.findings ?? [], ruleId: INLINE })).toHaveLength(1);
  });

  test('is not made inside a branch, a loop test, an unbraced if or an arrow expression body', () => {
    const bodies = [
      'const a = cond ? await f() : 1;',
      'const a = cond && (await f());',
      'while (await f()) { run(); }',
      'if (cond) g(await f());',
      'const handler = () => g(await f());',
      'a?.b(await f());',
    ];
    const codes = bodies.map((body) => {
      return wrap(`const cond = true; const a0 = 1; ${body}`);
    });
    const results = lint({ codes, fix: true });

    bodies.forEach((body, index) => {
      expect(results[index]?.fixed, body).toBe(codes[index]);
      expect(
        only({ findings: results[index]?.findings ?? [], ruleId: INLINE }).length,
        body,
      ).toBeGreaterThan(0);
    });
  });

  test('keeps the evaluation order when the earlier operands only read values', () => {
    const [out] = lint({ codes: [wrap('g(a, this.b, `${c}`, await f());')], fix: true });

    expect(out?.fixed).toBe(wrap('const result = await f();\n  g(a, this.b, `${c}`, result);'));
  });
});

describe('@venizia/no-return-await', () => {
  test('return await outside a try is reported and becomes return f()', () => {
    const [out] = lint({ codes: [wrap('return await f();')], fix: true });

    expect(only({ findings: out?.findings ?? [], ruleId: RETURN })).toHaveLength(1);
    expect(out?.fixed).toBe(wrap('return f();'));
  });

  test('return await inside try, catch and finally is reported and split in two lines', () => {
    const bodies = [
      'try { return await f(); } catch (error) { void error; }',
      'try { run(); } catch (error) { return await f(); }',
      'try { run(); } finally { return await f(); }',
    ];
    const results = lint({
      codes: bodies.map((body) => {
        return wrap(body);
      }),
      fix: true,
    });

    bodies.forEach((body, index) => {
      expect(results[index]?.fixed, body).toContain('const result = await f();');
      expect(results[index]?.fixed, body).toContain('return result;');
      expect(only({ findings: results[index]?.remaining ?? [], ruleId: RETURN }), body).toEqual([]);
    });
  });

  test('an arrow whose body is an await loses it', () => {
    const [out] = lint({ codes: ['const read = async () => await f();'], fix: true });

    expect(only({ findings: out?.findings ?? [], ruleId: RETURN })).toHaveLength(1);
    expect(out?.fixed).toBe('const read = async () => f();');
  });

  test('the try of an outer function does not count for an inner function', () => {
    const [out] = lint({
      codes: [
        wrap(
          'try { const inner = async () => { return await f(); }; void inner; } catch (error) { void error; }',
        ),
      ],
      fix: true,
    });

    expect(out?.fixed).toContain('return f();');
  });

  test('const r = await f(); return r; and a returned promise are silent', () => {
    const [out] = lint({
      codes: [wrap('const r = await f(); return r;\n}\nasync function other() {\n  return f();')],
    });

    expect(only({ findings: out?.findings ?? [], ruleId: RETURN })).toEqual([]);
  });

  test('is on in the house preset', () => {
    const [out] = LintFixture.batch({ codes: ['async function run() { return await f(); }'] });

    expect(only({ findings: out?.findings ?? [], ruleId: RETURN })).toHaveLength(1);
  });
});
