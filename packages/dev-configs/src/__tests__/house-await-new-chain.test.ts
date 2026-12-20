import { describe, expect, test } from 'bun:test';
import { PADDING_OFF } from './padding-off';
import type { ILintFinding } from './support/lint-fixture';
import { LintFixture } from './support/lint-fixture';

const RULE = '@venizia/no-await-new-chain';

/** A function body around a statement, so the statement is where real code has it. */
const inFunction = (statement: string) => {
  return `async function run() {\n  ${statement}\n}\n`;
};

/** Every snippet linted, and fixed under the house preset without the padding rules (`curly` is off: it would brace an unbraced `if` before this rule's fix runs). */
const lint = (opts: { codes: string[]; extension?: string; fix?: boolean }) => {
  return LintFixture.batch({ ...opts, rules: { ...PADDING_OFF, curly: 'off' } });
};

const own = (findings: ILintFinding[] = []) => {
  return findings.filter((finding) => {
    return finding.rule === RULE;
  });
};

const REPORTED: [name: string, statement: string][] = [
  ['an awaited method of a new instance', 'await new Runner({ a: 1 }).run({ b: 2 });'],
  ['an initializer', 'const text = await new Response(body).text();'],
  ['a let', 'let text = await new Response(body).text();'],
  ['a destructuring', 'const { rows } = await new Reader(path).read();'],
  ['a chain of calls', 'const token = await new SignJWT(claims).setIssuer(issuer).sign(key);'],
  ['a chain with a member read', 'const out = await new Builder().settings.apply();'],
  ['a namespaced class', 'const out = await new ns.Runner().run();'],
  ['a type assertion on the instance', 'const out = await (new Runner() as Base).run();'],
  ['a non-null on the instance', 'const out = await new Runner()!.run();'],
  ['an optional call', 'const out = await new Runner()?.run();'],
  ['a type assertion on the result', 'const out = (await new Runner().run()) as Result;'],
  ['an argument of another call', 'expect(await new Runner().run()).toBe(1);'],
  ['a returned await', 'return await new Runner().run();'],
  ['a method that is `then` on a class that is not Promise', 'await new Lazy().then(done);'],
  ['a class named in lower case', 'await new factory().build();'],
];

const SILENT: [name: string, statement: string][] = [
  ['a new Promise', 'await new Promise((resolve) => setTimeout(resolve, 1));'],
  ['a new Promise with a type argument', 'await new Promise<void>((resolve) => resolve());'],
  [
    'a method of a new Promise: no-await-promise-chain owns it',
    'await new Promise((resolve) => resolve(1)).then(done);',
  ],
  ['a declared instance', 'const runner = new Runner();\n  await runner.run();'],
  ['a property read, no call', 'const value = await new Holder().promise;'],
  ['an awaited new, no method', 'const value = await new Thenable();'],
  ['a call that is not on an instance', 'await runner.run();'],
  ['a function call', 'await run(new Runner());'],
  ['an instance passed as an argument', 'await runner.run(new Options());'],
  ['an await inside the constructor arguments', 'const out = new Runner(await load());'],
  ['a method of the awaited result', 'const out = (await load()).run();'],
  ['a static method of a class', 'const out = await Runner.create();'],
  ['a new that is not awaited', 'const out = new Runner().run();'],
  ['Promise.all', 'await Promise.all([new Runner().run()]);'],
  ['a new inside a callback of an await', 'await run(async () => new Runner().run());'],
];

const FIXES: [name: string, statement: string, expected: string][] = [
  [
    'a statement',
    'await new Runner({ a: 1 }).run({ b: 2 });',
    'const runner = new Runner({ a: 1 });\n  await runner.run({ b: 2 });',
  ],
  [
    'an initializer',
    'const text = await new Response(body).text();',
    'const response = new Response(body);\n  const text = await response.text();',
  ],
  [
    'a destructuring',
    'const { rows } = await new Reader(path).read();',
    'const reader = new Reader(path);\n  const { rows } = await reader.read();',
  ],
  [
    'a builder chain: the builder is declared, the last call is awaited',
    'const token = await new SignJWT(claims).setIssuer(issuer).sign(key);',
    'const signJWT = new SignJWT(claims).setIssuer(issuer);\n  const token = await signJWT.sign(key);',
  ],
  [
    'a namespaced class',
    'const out = await new ns.Runner().run();',
    'const runner = new ns.Runner();\n  const out = await runner.run();',
  ],
  [
    'an argument of another call: the instance first, then the await hoisted by no-inline-await',
    'expect(await new Runner().run()).toBe(1);',
    'const runner = new Runner();\n  const result = await runner.run();\n  expect(result).toBe(1);',
  ],
];

const reportedResults = lint({
  codes: REPORTED.map(([, statement]) => {
    return inFunction(statement);
  }),
});

const silentResults = lint({
  codes: SILENT.map(([, statement]) => {
    return inFunction(statement);
  }),
});

const fixResults = lint({
  codes: FIXES.map(([, statement]) => {
    return inFunction(statement);
  }),
  fix: true,
});

describe('@venizia/no-await-new-chain: what it reports', () => {
  test.each(
    REPORTED.map(([name], index) => {
      return [name, index] as const;
    }),
  )('%s', (_name, index) => {
    expect(own(reportedResults[index]?.findings).length).toBeGreaterThanOrEqual(1);
  });

  test('every await in one function is reported once', () => {
    const [out] = lint({
      codes: [
        inFunction(
          'await new A().one();\n  await new B().two();\n  const c = await new C().three();',
        ),
      ],
    });

    expect(own(out?.findings)).toHaveLength(3);
  });

  test('it reports in a test file, an arrow function and a class method', () => {
    const arrow = 'const run = async () => {\n  await new Runner().run();\n};\n';
    const method = 'class A {\n  async go() {\n    await new Runner().run();\n  }\n}\n';
    const [inTestFile] = lint({ codes: [arrow], extension: 'test.ts' });
    const [inMethod] = lint({ codes: [method] });

    expect(own(inTestFile?.findings)).toHaveLength(1);
    expect(own(inMethod?.findings)).toHaveLength(1);
  });

  test('the message names the way out', () => {
    const [out] = lint({ codes: [inFunction('await new Runner().run();')] });

    expect(own(out?.findings)[0]?.message).toContain('declare the instance first');
  });
});

describe('@venizia/no-await-new-chain: what it leaves alone', () => {
  test.each(
    SILENT.map(([name], index) => {
      return [name, index] as const;
    }),
  )('%s', (_name, index) => {
    expect(own(silentResults[index]?.findings)).toEqual([]);
  });
});

describe('@venizia/no-await-new-chain: the fix', () => {
  test.each(
    FIXES.map(([name, , expected], index) => {
      return [name, expected, index] as const;
    }),
  )('%s', (_name, expected, index) => {
    expect(fixResults[index]?.fixed).toBe(inFunction(expected));
  });

  test('the fixed code has no finding of the rule left', () => {
    const [out] = lint({
      codes: [
        inFunction(
          'await new A().one();\n  const b = await new B().two();\n  const c = await new C().x().y();',
        ),
      ],
      fix: true,
    });

    expect(own(out?.remaining)).toEqual([]);
    expect(out?.fixed).not.toContain('await new');
  });

  test('a name already in use gets a number, and two instances in one function get two names', () => {
    const [out] = lint({
      codes: [
        inFunction(
          'const response = 1;\n  const a = await new Response(x).text();\n  const b = await new Response(y).text();\n  void response;',
        ),
      ],
      fix: true,
    });

    expect(out?.fixed).toContain('const response2 = new Response(x);');
    expect(out?.fixed).toContain('const response3 = new Response(y);');
    expect(own(out?.remaining)).toEqual([]);
  });

  test('an await that follows an effect in its statement is reported and not rewritten', () => {
    const code = inFunction('log(next(), await new Runner().run());');
    const [out] = lint({ codes: [code], fix: true });

    expect(own(out?.findings)).toHaveLength(1);
    expect(out?.fixed).toBe(code);
  });

  test('an await in a branch is reported and not rewritten', () => {
    const code = inFunction('const out = ready && (await new Runner().run());');
    const [out] = lint({ codes: [code], fix: true });

    expect(own(out?.findings)).toHaveLength(1);
    expect(out?.fixed).toBe(code);
  });

  test('the result still compiles as TypeScript with the type argument and the annotation kept', () => {
    const code = inFunction('const out: Result = await new Runner<Options>(a).run<Result>(b);');
    const [out] = lint({ codes: [code], fix: true });

    expect(out?.fixed).not.toBe(code);
    expect(out?.fixed).toContain('const runner = new Runner<Options>(a);');
    expect(out?.fixed).toContain('const out: Result = await runner.run<Result>(b);');
  });
});

describe('@venizia/no-await-new-chain: where it is configured', () => {
  test('the house preset sets it to error', () => {
    const [out] = LintFixture.batch({ codes: [inFunction('await new Runner().run();')] });

    expect(own(out?.findings)[0]?.severity).toBe('error');
  });
});
