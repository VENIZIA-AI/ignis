import { describe, expect, test, setDefaultTimeout } from 'bun:test';
import { Linter } from 'eslint';
import ts from 'typescript';
import tseslint from 'typescript-eslint';
import {
  NoAwaitPromiseChainRule,
  NoInlineAwaitRule,
  NoReturnAwaitRule,
  NoSilentCatchRule,
  NoUselessAsyncRule,
  PreferPromiseAllRule,
  PreferPromiseTailRule,
  houseConfigs,
  houseEslintPlugin,
  reactHouseConfigs,
} from '../linters/house';
import { PADDING_OFF } from './padding-off';

// The tests of this file run a compiler or a linter: over bun's 5 s default in a parallel run on a small CI runner.
setDefaultTimeout(30_000);

const CONFIGS = [...houseConfigs, PADDING_OFF];
const CHAIN = NoAwaitPromiseChainRule.NAME;
const SILENT = NoSilentCatchRule.NAME;

/** The findings of `ruleId` on `code`, as if it lived in `filename`. */
const findings = (opts: {
  code: string;
  ruleId: string;
  configs?: Linter.Config[];
  filename?: string;
}) => {
  const { code, ruleId, configs = CONFIGS, filename = 'src/subject.ts' } = opts;

  return new Linter().verify(code, configs, { filename }).filter((message) => {
    return message.ruleId === ruleId;
  });
};

/** Only `no-await-promise-chain`, at error: what its own fixer does, with no other rule fixing after it. */
const CHAIN_ONLY: Linter.Config[] = [
  ...houseConfigs,
  PADDING_OFF,
  {
    files: ['**/*.ts'],
    plugins: { '@venizia': houseEslintPlugin },
    rules: {
      [CHAIN]: 'error',
      [NoInlineAwaitRule.NAME]: 'off',
      [NoReturnAwaitRule.NAME]: 'off',
      [NoSilentCatchRule.NAME]: 'off',
    },
  },
];

const fixChainOnly = (code: string) => {
  return new Linter().verifyAndFix(code, CHAIN_ONLY, { filename: 'src/subject.ts' }).output;
};

const wrap = (body: string) => {
  return `async function run() {\n  ${body}\n}`;
};

/**
 * Type errors of `code` under strict TypeScript (`noImplicitAny`, `useUnknownInCatchVariables`), compiled in
 * memory with the compiler API. `f` returns `Promise<string>` and `g` a `Promise<number>`.
 */
const typeErrors = (code: string): string[] => {
  const fileName = 'subject.ts';
  const source = `declare function f(): Promise<string>;\ndeclare function g(): Promise<number>;\ndeclare const fallback: string;\nexport {};\n${code}\n`;
  const options: ts.CompilerOptions = {
    strict: true,
    noImplicitAny: true,
    useUnknownInCatchVariables: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    lib: ['lib.es2022.d.ts'],
    types: [],
    noEmit: true,
    skipLibCheck: true,
  };
  const host = ts.createCompilerHost(options, true);
  const readSource = host.getSourceFile.bind(host);

  host.getSourceFile = (name, languageVersion, onError, shouldCreate) => {
    return name === fileName
      ? ts.createSourceFile(name, source, languageVersion, true)
      : readSource(name, languageVersion, onError, shouldCreate);
  };

  const program = ts.createProgram({ rootNames: [fileName], options, host });

  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    return `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`;
  });
};

describe('@venizia/no-await-promise-chain: what is reported', () => {
  test('each awaited chain shape is reported once', () => {
    const shapes = [
      'await f().catch(h);',
      'await f().then(g);',
      'await f().finally(h);',
      'const value = await f().catch(h);',
      'await Promise.all(xs).then(g);',
      'await f()?.then(g);',
      "await f()['then'](g);",
      'await f()[`catch`](h);',
      'await (f().then(g));',
      'await f().then(g)!;',
      'await (f().then(g) as Promise<number>);',
      'await (f().then(g) satisfies Promise<number>);',
      'await query.where(a).then(g);',
      'const y = await (await f()).then(g);',
      'x = await f().catch(h);',
      'use(await f().then(g));',
      'return await f().then(g);',
    ];

    for (const shape of shapes) {
      const code = wrap(`let x; const xs = []; const query = q; ${shape}`);
      expect(findings({ code, ruleId: CHAIN }).length, shape).toBe(1);
    }
  });

  test('a longer chain is one report, on the await', () => {
    const code = wrap('await f().then(a).catch(b).finally(c);');
    const result = findings({ code, ruleId: CHAIN });

    expect(result).toHaveLength(1);
    expect(result[0]?.message).toContain('`.finally(...)`');
    expect(result[0]?.column).toBe(3);
  });

  test('the message names both ways out', () => {
    const [message] = findings({ code: wrap('await f().then(g);'), ruleId: CHAIN });

    expect(message?.message).toContain('wrap `await f()` in try/catch');
    expect(message?.message).toContain('drop the `await` and keep the chain');
  });
});

describe('@venizia/no-await-promise-chain: what is allowed', () => {
  test('a chain that is not awaited, and an await of no chain, are silent', () => {
    const shapes = [
      'return f().then(g);',
      'f().then(g).catch(h);',
      'void f().then(g).catch(h);',
      'const pending = f().then(g);',
      'await Promise.all(xs.map((item) => g(item)));',
      'await Promise.race([f(), g()]);',
      'await Promise.allSettled([f()]);',
      'await Promise.any([f()]);',
      'await new Promise((resolve) => setTimeout(resolve, 1));',
      'await x.then;',
      'await promise;',
      'await f();',
      'await f(g().then(h));',
      'await this.repository.find({ where: { id } });',
    ];

    for (const shape of shapes) {
      const code = wrap(
        `const xs = []; const x = { then: 1 }; const promise = f(); const id = 1; ${shape}`,
      );
      expect(findings({ code, ruleId: CHAIN }), shape).toEqual([]);
    }
  });

  test('an await inside a callback of a pure chain is not reported (owner answer a)', () => {
    const code = wrap(
      'f().then(async () => { await g(); }).catch(async (error) => { await report(error); });',
    );

    expect(findings({ code, ruleId: CHAIN })).toEqual([]);
  });

  test('the positive control: an awaited chain inside such a callback is still reported', () => {
    const code = wrap('f().then(async () => { await g().catch(h); });');

    expect(findings({ code, ruleId: CHAIN })).toHaveLength(1);
  });

  test('applies to test files too', () => {
    const code = "test('x', async () => { await f().then(g); });";

    expect(findings({ code, ruleId: CHAIN, filename: 'src/x.test.ts' })).toHaveLength(1);
  });

  test('is on in both house arrays', () => {
    const code = wrap('await f().then(g);');

    expect(findings({ code, ruleId: CHAIN, configs: houseConfigs })).toHaveLength(1);
    expect(findings({ code, ruleId: CHAIN, configs: reactHouseConfigs })).toHaveLength(1);
  });
});

describe('@venizia/no-await-promise-chain: the fix', () => {
  test('a const without annotation becomes a let assigned in try and in catch', () => {
    const out = fixChainOnly(wrap('const value = await f().catch(() => null);\n  return value;'));

    expect(out).toBe(
      wrap(
        [
          'let value;',
          '  try {',
          '    value = await f();',
          '  } catch {',
          '    value = null;',
          '  }',
          '  return value;',
        ].join('\n'),
      ),
    );
  });

  test('the message says the const becomes a let only when the fix is made', () => {
    const [fixable] = findings({
      code: wrap('const v = await f().catch(() => null);'),
      ruleId: CHAIN,
    });
    const [notFixable] = findings({ code: wrap('await f().catch(() => null);'), ruleId: CHAIN });

    expect(fixable?.message).toContain('turns the `const` into a `let`');
    expect(fixable?.fix).toBeDefined();
    expect(notFixable?.message).not.toContain('`let`');
    expect(notFixable?.fix).toBeUndefined();
  });

  test('a type annotation is kept, and let stays let', () => {
    expect(
      fixChainOnly(wrap('const value: string | null = await f().catch(() => null);')),
    ).toContain(
      'let value: string | null;\n  try {\n    value = await f();\n  } catch {\n    value = null;\n  }',
    );
    expect(fixChainOnly(wrap('let value = await f().catch(() => 0);'))).toContain(
      'let value;\n  try {\n    value = await f();\n  } catch {\n    value = 0;\n  }',
    );
  });

  test("the catch variable takes the handler's parameter name, typed any when the value reads it, and is left out when nothing reads it", () => {
    expect(
      fixChainOnly(wrap('const message = await f().catch((reason) => reason.message);')),
    ).toContain('} catch (reason: any) {\n    message = reason.message;\n  }');
    expect(fixChainOnly(wrap('const value = await f().catch((ignored) => 0);'))).toContain(
      '} catch {\n    value = 0;\n  }',
    );
  });

  test('a catch name that would shadow or collide is renamed, with the reads that use it', () => {
    // `error` is declared around: the catch variable becomes `error2`.
    expect(
      fixChainOnly(wrap('const error = 1;\n  const value = await f().catch(() => error);')),
    ).toContain('} catch {\n    value = error;\n  }');
    // The parameter has the declared name: it is renamed, a shorthand property keeps its key.
    expect(
      fixChainOnly(
        wrap('const value = await f().catch((value) => ({ value, code: value.code }));'),
      ),
    ).toContain('} catch (value2: any) {\n    value = { value: value2, code: value2.code };\n  }');
  });

  test('the value forms that are moved: literals, identifiers, error reads, arrays and objects of those', () => {
    for (const value of [
      "'none'",
      '-1',
      'undefined',
      'fallback',
      '[1, "a"]',
      '({})',
      '({ items: [], total: 0 })',
      '({ reason, status: reason.status })',
      'reason?.response.status',
      "reason['code']",
    ]) {
      const code = wrap(`const value = await f().catch((reason) => ${value});`);
      expect(fixChainOnly(code), value).not.toBe(code);
    }
  });

  test('an empty array is moved only under a type annotation: a bare `let` would make it an evolving any[]', () => {
    const bare = wrap('const items = await f().catch(() => []);');
    const annotated = wrap('const items: string[] = await f().catch(() => []);');

    expect(fixChainOnly(bare)).toBe(bare);
    expect(fixChainOnly(annotated)).toContain('} catch {\n    items = [];\n  }');
  });

  test('every unsafe shape is reported and left untouched', () => {
    const cases = [
      'const value = await f().then((v) => v);',
      'const value = await f().finally(() => done());',
      'const value = await f().catch(() => { return null; });',
      'const value = await f().catch(() => recover());',
      'const value = await f().catch((reason) => wrapError(reason));',
      'const value = await f().catch(async () => null);',
      'const value = await f().catch((reason: Error) => reason.message);',
      'const value = await f().catch((reason) => reason.message.trim());',
      'const value = await f().catch(handler);',
      'const value = await f().catch(() => null, extra);',
      'const value = await f().then(g).catch(() => null);',
      'const value = await f().finally(done).catch(() => null);',
      'const value = await (await g()).catch(() => null);',
      'const value = await f()?.catch(() => null);',
      "const value = await f()['catch'](() => null);",
      'const value = await (f().catch(() => null) as Promise<string | null>);',
      'const value = await f().catch(() => value);',
      'const { value } = await f().catch(() => ({ value: 1 }));',
      'const a = 1, value = await f().catch(() => null);',
      'var value = await f().catch(() => null);',
      'await f().catch(() => null);',
      'return await f().catch(() => null);',
      'use(await f().catch(() => null));',
      'const value = await f().catch(() => null); value = 2;',
      'let value = await f().catch(() => null); value = 2;',
      'const value = await f().catch(() => null); const read = () => value;',
      'const value = await f() /* keep */ .catch(() => null);',
      'if (ready) { for (const value = await f().catch(() => null); ; ) { break; } }',
    ];

    for (const body of cases) {
      const code = wrap(`const ready = true; ${body}`);

      expect(fixChainOnly(code), body).toBe(code);
      expect(findings({ code, ruleId: CHAIN }).length, body).toBeGreaterThan(0);
    }
  });

  test('a top-level declaration of a module is fixed; an exported one is not', () => {
    expect(fixChainOnly('const value = await f().catch(() => null);\nexport { value };')).toBe(
      'const value = await f().catch(() => null);\nexport { value };',
    );
    expect(fixChainOnly('export const value = await f().catch(() => null);')).toBe(
      'export const value = await f().catch(() => null);',
    );
    expect(fixChainOnly('const value = await f().catch(() => null);\nuse(value);')).toContain(
      'let value;\ntry {\n  value = await f();\n} catch {\n  value = null;\n}\nuse(value);',
    );
  });

  test('an annotated declaration read in a nested function is fixed: its type does not depend on flow', () => {
    const code = wrap(
      'const value: string | null = await f().catch(() => null);\n  const read = () => value;',
    );

    expect(fixChainOnly(code)).toContain('let value: string | null;');
  });
});

describe('@venizia/no-await-promise-chain: the fixed code typechecks', () => {
  const shapes = [
    // annotated, read in a nested function
    'const value: string | null = await f().catch(() => null);\nconst read = () => value;\nread();',
    // not captured, no annotation, the fallback of each value form
    'const value = await f().catch(() => null);\nconst length: number | undefined = value?.length;\nvoid length;',
    'const value = await f().catch(() => fallback);\nconst text: string = value;\nvoid text;',
    'const count = await g().catch(() => -1);\nconst next: number = count + 1;\nvoid next;',
    'const items: string | string[] = await f().catch(() => []);\nvoid items;',
    "const page = await f().catch(() => ({ items: [], total: 0, label: 'none' }));\nvoid page;",
    'const message = await f().catch((reason) => reason.message);\nconst text: string = message;\nvoid text;',
    'const status = await f().catch((reason) => reason?.response.status);\nvoid status;',
    'let value = await f().catch(() => undefined);\nconst text: string | undefined = value;\nvoid text;',
  ];

  test('the source compiles before the fix (the positive control)', () => {
    for (const shape of shapes) {
      expect(typeErrors(shape), shape).toEqual([]);
    }
  });

  test('the output of the fixer alone compiles, and the fix was made', () => {
    for (const shape of shapes) {
      const out = fixChainOnly(shape);

      expect(out, shape).toContain('try {');
      expect(typeErrors(out), out).toEqual([]);
    }
  });

  test('the output of every async-style fixer together compiles too (no-inline-await hoists the assignment)', () => {
    for (const shape of shapes) {
      const out = new Linter().verifyAndFix(shape, CONFIGS, { filename: 'src/subject.ts' }).output;

      expect(out, shape).toContain('const result = await');
      expect(typeErrors(out), out).toEqual([]);
    }
  });

  test('the compiler check can fail: a let without annotation read in a nested function is an implicit any', () => {
    // An arrow created after the last assignment keeps the narrowed type (TypeScript 5.4 and later); a function
    // declaration is hoisted and does not, on every supported TypeScript version.
    const errors = typeErrors(
      'let value;\ntry { value = await f(); } catch { value = null; }\nfunction read() { return value; }\nread();',
    );

    expect(errors.join('\n')).toContain('TS7034');
  });
});

describe('@venizia/no-silent-catch', () => {
  test('each silent handler and catch block is reported once', () => {
    const shapes = [
      'f().catch(() => null);',
      'f().catch(() => undefined);',
      'f().catch(() => ({}));',
      'f().catch(() => []);',
      'f().catch(() => {});',
      'f().catch(function () {});',
      'f().catch((error) => null);',
      'f()?.catch(() => null);',
      "f()['catch'](() => null);",
      'f().catch(() => { return; });',
      'f().catch(() => { return false; });',
      'f().catch(async () => {});',
      'const value = await f().catch(() => null);',
      'try { run(); } catch {}',
      'try { run(); } catch (error) {}',
      'try { run(); } catch (error) { /* ignore */ }',
      'try { run(); } catch {\n  // nothing to do\n}',
      'try { run(); } catch { state = null; }',
      'try { run(); } catch { this.ready = false; }',
      'try { run(); } catch { return { items: [] }; }',
      'try { run(); } catch { return; }',
    ];

    for (const shape of shapes) {
      const code = wrap(`let state; ${shape}`);
      expect(findings({ code, ruleId: SILENT }).length, shape).toBe(1);
    }
  });

  test('a handler or block that logs, rethrows, wraps, reads the error or calls anything is not reported', () => {
    const shapes = [
      'f().catch((error) => logger.error(error));',
      'f().catch((error) => { throw error; });',
      'f().catch((error) => { throw getError({ message: String(error) }); });',
      'f().catch((error) => error);',
      'f().catch(() => recover());',
      'f().catch(() => { cleanup(); });',
      'f().catch(() => fallback);',
      'f().catch(report);',
      'f().then(() => null, () => null);',
      'try { run(); } catch (error) { logger.error(error); }',
      'try { run(); } catch (error) { throw error; }',
      'try { run(); } catch (error) { state = error; }',
      // The only constant-only body that still references the error: the error variable is the target.
      'try { run(); } catch (error) { error = null; }',
      'f().catch((error) => { error = undefined; });',
      'try { run(); } catch { cleanup(); }',
      'try { run(); } catch { throw getError({ message: "x" }); }',
      'try { run(); } catch ({ message }) { state = null; }',
      'try { run(); } catch { state = other; }',
      'try { run(); } finally { state = null; }',
    ];

    for (const shape of shapes) {
      const code = wrap(`let state; const other = 1; const fallback = 0; ${shape}`);
      expect(findings({ code, ruleId: SILENT }), shape).toEqual([]);
    }
  });

  test('a disable comment with a reason is the way to keep one', () => {
    const code = wrap(
      'f()\n    // eslint-disable-next-line @venizia/no-silent-catch -- a missing cache entry is expected\n    .catch(() => null);',
    );

    expect(findings({ code, ruleId: SILENT })).toEqual([]);
  });

  test('ESLint no-empty and this rule both report catch {}, and only this rule a comment-only catch', () => {
    const empty = 'try { run(); } catch {}';
    const commented = 'try { run(); } catch { /* ignore */ }';
    const withNoEmpty: Linter.Config[] = [...CONFIGS, { rules: { 'no-empty': 'error' } }];

    expect(findings({ code: empty, ruleId: 'no-empty', configs: withNoEmpty })).toHaveLength(1);
    expect(findings({ code: empty, ruleId: SILENT, configs: withNoEmpty })).toHaveLength(1);
    expect(findings({ code: commented, ruleId: 'no-empty', configs: withNoEmpty })).toEqual([]);
    expect(findings({ code: commented, ruleId: SILENT, configs: withNoEmpty })).toHaveLength(1);
  });

  test('the fix of no-await-promise-chain leaves a catch this rule reports, on purpose', () => {
    const out = new Linter().verifyAndFix(
      wrap('const value = await f().catch(() => null);'),
      CONFIGS,
      {
        filename: 'src/subject.ts',
      },
    );

    expect(out.output).toContain('} catch {');
    expect(
      out.messages.map((message) => {
        return message.ruleId;
      }),
    ).toEqual([SILENT]);
  });

  test('is on in both house arrays', () => {
    const code = 'f().catch(() => null);';

    expect(findings({ code, ruleId: SILENT, configs: houseConfigs })).toHaveLength(1);
    expect(findings({ code, ruleId: SILENT, configs: reactHouseConfigs })).toHaveLength(1);
  });
});

const TS_PARSER: Linter.Config = {
  files: ['**/*.ts'],
  languageOptions: { parser: tseslint.parser },
};

/** One rule of the Promise style set, at error with nothing else on: what its own fixer does. */
const alone = (opts: { name: string; options?: unknown }): Linter.Config[] => {
  return [
    TS_PARSER,
    {
      files: ['**/*.ts'],
      plugins: { '@venizia': houseEslintPlugin },
      rules: { [opts.name]: opts.options === undefined ? 'error' : ['error', opts.options] },
    },
  ];
};

const styleFindings = (opts: {
  code: string;
  name: string;
  options?: unknown;
  filename?: string;
}) => {
  const { code, name, options, filename = 'src/subject.ts' } = opts;

  return new Linter().verify(code, alone({ name, options }), { filename });
};

const styleFix = (opts: { code: string; name: string; options?: unknown }) => {
  return new Linter().verifyAndFix(opts.code, alone({ name: opts.name, options: opts.options }), {
    filename: 'src/subject.ts',
  }).output;
};

describe('@venizia/no-useless-async', () => {
  const NAME = NoUselessAsyncRule.NAME;

  const count = (code: string, options?: unknown) => {
    return styleFindings({ code, name: NAME, options }).length;
  };

  test('reports an async function, arrow and method with no await', () => {
    expect(count('async function f() { return 1; }')).toBe(1);
    expect(count('const f = async () => 1;')).toBe(1);
    expect(count('class A { async run() { return 1; } }')).toBe(1);
    expect(count('const o = { async run() { return 1; } };')).toBe(1);
  });

  test('leaves a function that awaits, a for await and an async generator alone', () => {
    expect(count('async function f() { await g(); }')).toBe(0);
    expect(count('async function f() { for await (const x of g()) { use(x); } }')).toBe(0);
    expect(count('async function* f() { yield 1; }')).toBe(0);
  });

  test('an await in a nested function is not the outer function awaiting', () => {
    expect(count('async function f() { const g = async () => { await h(); }; return g; }')).toBe(1);
  });

  test('allows a member of a class that extends or implements, and flags it when the option is off', () => {
    const code = 'class B extends A { async run() { return 1; } }';
    const implementing = 'class C implements I { async run(): Promise<number> { return 1; } }';

    expect(count(code)).toBe(0);
    expect(count(implementing)).toBe(0);
    expect(count(code, { allowOverridingPromise: false })).toBe(1);
    expect(count(implementing, { allowOverridingPromise: false })).toBe(1);
  });

  test('leaves a function with a direct throw alone: async turns it into a rejection', () => {
    expect(count('async function f(x) { if (!x) { throw new Error("bad"); } return g(x); }')).toBe(
      0,
    );
    expect(count('const f = async () => { throw new Error("no"); };')).toBe(0);
    expect(
      count('class A { static async run(x) { if (!x) { throw new Error("bad"); } return g(x); } }'),
    ).toBe(0);
  });

  test('a throw in a nested function, or a call that throws, is not a direct throw', () => {
    expect(
      count('async function f() { const h = () => { throw new Error("x"); }; return h; }'),
    ).toBe(1);
    expect(count('async function f() { return Errors.throwBad(); }')).toBe(1);
  });

  test('counts an await using as an await: dropping async there does not parse', () => {
    expect(count('async function f() { await using r = open(); return r.x; }')).toBe(0);
  });

  test('always reports a static or private member: it can never fill in a base or interface signature', () => {
    expect(count('class B extends A { static async run() { return 1; } }')).toBe(1);
    expect(count('class B extends A { private async run() { return 1; } }')).toBe(1);
    expect(count('class B extends A { async #run() { return 1; } }')).toBe(1);
    expect(count('class B extends A { public async run() { return 1; } }')).toBe(0);
  });

  test('with types, exempts only a member that overrides or implements a promise-returning member', () => {
    const file = `${process.cwd()}/subject.ts`;
    const code = [
      'interface I { run(): Promise<number>; }',
      'class A { go(): Promise<number> { return Promise.resolve(1); } load(): Promise<number> { return Promise.resolve(1); } name(): string { return "a"; } }',
      'class B extends A { async go() { return 1; } async name() { return "b"; } async fresh() { return 1; } static async load() { return 1; } async #go() { return 1; } }',
      'class C implements I { async run() { return 1; } }',
    ].join('\n');
    const host = ts.createCompilerHost({});
    const original = host.getSourceFile.bind(host);

    host.getSourceFile = (name, language) => {
      return name === file
        ? ts.createSourceFile(name, code, language, true)
        : original(name, language);
    };

    host.fileExists = (name) => {
      return name === file || ts.sys.fileExists(name);
    };

    host.readFile = (name) => {
      return name === file ? code : ts.sys.readFile(name);
    };

    const program = ts.createProgram(
      [file],
      { strict: true, target: ts.ScriptTarget.ES2022 },
      host,
    );
    const messages = new Linter().verify(
      code,
      [
        {
          files: ['**/*.ts'],
          languageOptions: { parser: tseslint.parser, parserOptions: { programs: [program] } },
          plugins: { '@venizia': houseEslintPlugin },
          rules: { [NAME]: 'error' },
        },
      ],
      { filename: 'subject.ts' },
    );

    // `name` overrides a string-returning member, `fresh` overrides nothing, and a static or private member never
    // fills in `load` or `go`, whatever the base declares: all four drop async.
    expect(
      messages.map((message) => {
        return message.line;
      }),
    ).toEqual([3, 3, 3, 3]);
  });

  test('has no fixer: the text stays as written', () => {
    const code = 'async function f() { return 1; }';

    expect(styleFix({ code, name: NAME })).toBe(code);
  });

  test('prefer-promise-all is off in a test file too: setup steps keep their order', () => {
    const code = 'async function f() { const a = await g(); const b = await h(); return [a, b]; }';
    const messages = new Linter().verify(code, [...houseConfigs, TS_PARSER], {
      filename: 'src/__tests__/subject.test.ts',
    });

    expect(
      messages.filter((message) => {
        return message.ruleId === PreferPromiseAllRule.NAME;
      }),
    ).toHaveLength(0);
  });

  test('is off in a test file, where a stub mirrors the signature of what it replaces', () => {
    const messages = new Linter()
      .verify('const f = async () => 1;', [...houseConfigs, TS_PARSER], {
        filename: 'src/__tests__/subject.test.ts',
      })
      .filter((message) => {
        return message.ruleId === NAME;
      });

    expect(messages).toHaveLength(0);
  });

  test('is on in both house arrays, in a source file', () => {
    const code = 'const f = async () => 1;';

    const on = (configs: Linter.Config[]) => {
      return new Linter()
        .verify(code, [TS_PARSER, ...configs], { filename: 'src/subject.ts' })
        .filter((message) => {
          return message.ruleId === NAME;
        });
    };

    expect(on(houseConfigs)).toHaveLength(1);
    expect(on(reactHouseConfigs)).toHaveLength(1);
  });
});

describe('@venizia/prefer-promise-tail', () => {
  const NAME = PreferPromiseTailRule.NAME;
  const FIXING = { isFixing: true };

  const count = (code: string) => {
    return styleFindings({ code, name: NAME }).length;
  };

  const fixed = (code: string) => {
    return styleFix({ name: NAME, code, options: FIXING });
  };

  test('reports a function whose only await is its tail', () => {
    expect(count('async function f() { const r = await g(); return h(r); }')).toBe(1);
    expect(count('const f = async () => { const { a } = await g(); return a; };')).toBe(1);
    expect(count('class A { async run() { log(); const r = await g(); return h(r); } }')).toBe(1);
  });

  test('leaves two awaits, a try, a loop, a missing return and a later step alone', () => {
    expect(
      count('async function f() { const a = await g(); const b = await h(); return a + b; }'),
    ).toBe(0);
    expect(
      count('async function f() { try { const r = await g(); return r; } catch { return 0; } }'),
    ).toBe(0);
    expect(
      count(
        'async function f() { for (const x of xs) { const r = await g(x); use(r); } return 1; }',
      ),
    ).toBe(0);
    expect(count('async function f() { const r = await g(); use(r); }')).toBe(0);
    expect(count('async function f() { const r = await g(); use(r); return r; }')).toBe(0);
  });

  test('leaves a using declaration alone: the rewrite would drop the disposal', () => {
    expect(count('async function f() { using r = await open(); return r.read(); }')).toBe(0);
    expect(count('async function f() { await using r = open(); return r.read(); }')).toBe(0);
  });

  test('leaves a function with an earlier using declaration alone: it is disposed when the function ends', () => {
    expect(count('async function f() { using a = g(); const r = await h(); return r.x; }')).toBe(0);
    expect(
      count('async function f() { await using a = g(); const r = await h(); return r.x; }'),
    ).toBe(0);
  });

  test('leaves a function with a direct throw alone, the codemod included: async turns it into a rejection', () => {
    const code =
      'async function f(x) {\n  if (!x) {\n    throw new Error("bad");\n  }\n  const r = await g(x);\n  return h(r);\n}';

    expect(count(code)).toBe(0);
    expect(fixed(code)).toBe(code);
  });

  test('a throw in a nested function does not keep the tail rule quiet', () => {
    expect(
      count(
        'async function f() { const r = await g(); return h(r, () => { throw new Error("x"); }); }',
      ),
    ).toBe(1);
  });

  test('never fixes without the isFixing option: houseConfigs and --fix leave the code as written', () => {
    const code = 'async function f() {\n  const r = await g();\n  return h(r);\n}';
    const output = new Linter().verifyAndFix(code, [TS_PARSER, ...houseConfigs], {
      filename: 'src/subject.ts',
    }).output;

    expect(styleFix({ name: NAME, code })).toBe(code);
    expect(output).toContain('async function f()');
    expect(output).not.toContain('.then(');
  });

  test('fixes a call that starts the function: the promise is returned and async goes', () => {
    expect(fixed('async function f() {\n  const r = await g();\n  return h(r);\n}')).toBe(
      'function f() {\n  return g().then((r) => {\n    return h(r);\n  });\n}',
    );
    expect(
      fixed('class A {\n  async run() {\n    const r = await g();\n    return h(r);\n  }\n}'),
    ).toBe(
      'class A {\n  run() {\n    return g().then((r) => {\n      return h(r);\n    });\n  }\n}',
    );
  });

  test('drops the async of the member, not the one in a decorator argument', () => {
    const code =
      'class A {\n  @dec(async () => 1)\n  async run() {\n    const r = await this.g();\n    return this.h(r);\n  }\n}';

    expect(fixed(code)).toBe(
      'class A {\n  @dec(async () => 1)\n  run() {\n    return this.g().then((r) => {\n      return this.h(r);\n    });\n  }\n}',
    );
  });

  test('keeps a property or a field that is named async', () => {
    expect(
      fixed(
        'const o = {\n  async: async () => {\n    const r = await g();\n    return h(r);\n  },\n};',
      ),
    ).toBe(
      'const o = {\n  async: () => {\n    return g().then((r) => {\n      return h(r);\n    });\n  },\n};',
    );
    expect(
      fixed(
        'class A {\n  async = async () => {\n    const r = await g();\n    return h(r);\n  };\n}',
      ),
    ).toBe(
      'class A {\n  async = () => {\n    return g().then((r) => {\n      return h(r);\n    });\n  };\n}',
    );
  });

  test('returns the call itself only where the return type is written down', () => {
    expect(
      fixed('async function f(): Promise<number> {\n  const r = await g();\n  return r;\n}'),
    ).toBe('function f(): Promise<number> {\n  return g();\n}');

    const unwritten = 'async function f() {\n  const r = await g();\n  return r;\n}';

    expect(count(unwritten)).toBe(1);
    expect(fixed(unwritten)).toBe(unwritten);
  });

  test('reports but does not fix a step first, a comment, an operand that is not a call or arguments', () => {
    const cases = [
      'async function f() {\n  log();\n  const r = await g();\n  return h(r);\n}',
      'async function f() {\n  const r = await g(); // why\n  return h(r);\n}',
      'async function f() {\n  const r = await (a || b);\n  return h(r);\n}',
      'async function f() {\n  const r = await pending;\n  return h(r);\n}',
      'async function f() {\n  const r = await this.pending;\n  return h(r);\n}',
      'async function f() {\n  const r = await g();\n  return h(r, arguments);\n}',
    ];

    for (const code of cases) {
      expect(count(code)).toBe(1);
      expect(fixed(code)).toBe(code);
    }
  });
});

describe('@venizia/prefer-promise-all', () => {
  const NAME = PreferPromiseAllRule.NAME;

  const count = (code: string) => {
    return styleFindings({ code, name: NAME }).length;
  };

  test('reports two awaited declarations in a row that do not use each other', () => {
    expect(
      count('async function f() { const a = await g(); const b = await h(); return [a, b]; }'),
    ).toBe(1);
    expect(
      count(
        'async function f() { const { a } = await g(); const [b] = await h(); return [a, b]; }',
      ),
    ).toBe(1);
  });

  test('leaves a dependency, a gap between the two and a plain statement alone', () => {
    expect(
      count('async function f() { const a = await g(); const b = await h(a); return b; }'),
    ).toBe(0);
    expect(
      count('async function f() { const { a } = await g(); const b = await h(a.id); return b; }'),
    ).toBe(0);
    expect(
      count(
        'async function f() { const a = await g(); log(); const b = await h(); return [a, b]; }',
      ),
    ).toBe(0);
    expect(count('async function f() { const a = await g(); const b = h(); return [a, b]; }')).toBe(
      0,
    );
    expect(
      count('async function f() { const [a, b] = await Promise.all([g(), h()]); return [a, b]; }'),
    ).toBe(0);
  });

  test('leaves a using declaration alone: Promise.all would change the order of acquire and dispose', () => {
    expect(
      count('async function f() { using a = await g(); using b = await h(); return [a, b]; }'),
    ).toBe(0);
  });

  test('leaves two calls on one transaction or connection alone: they must run one after the other', () => {
    expect(
      count(
        'async function f(tx) { const a = await tx.insert(x); const b = await tx.insert(y); return [a, b]; }',
      ),
    ).toBe(0);
    expect(
      count(
        'async function f() { const a = await this.trx.run(x); const b = await this.trx.run(y); return [a, b]; }',
      ),
    ).toBe(0);
    expect(
      count(
        'async function f() { const a = await repo.find(x); const b = await repo.find(y); return [a, b]; }',
      ),
    ).toBe(1);
  });

  test('follows the call chain to its receiver, and a transaction passed in the options', () => {
    const pair = (first: string, second: string) => {
      return count(
        `async function f(tx, t) { const a = await ${first}; const b = await ${second}; return [a, b]; }`,
      );
    };

    expect(pair('tx.insert(u).values(x)', 'tx.insert(v).values(y)')).toBe(0);
    expect(
      pair(
        'repo.create({ data: x, options: { transaction: t } })',
        'repo.create({ data: y, options: { transaction: t } })',
      ),
    ).toBe(0);
    expect(pair('repo.create({ data: x, transaction: t })', 'other.find({ transaction: t })')).toBe(
      0,
    );
    expect(pair('repo.create({ data: x, transaction: t })', 'other.find({ where: y })')).toBe(1);
  });

  test('has no fixer: the order of two calls with effects is not ours to change', () => {
    const code = 'async function f() { const a = await g(); const b = await h(); return [a, b]; }';

    expect(styleFix({ name: NAME, code })).toBe(code);
  });
});
