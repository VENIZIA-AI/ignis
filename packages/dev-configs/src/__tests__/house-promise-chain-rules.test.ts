import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API, flattenDiagnosticMessage, ModuleKind, ScriptTarget } from 'typescript/async';
import { NoAwaitPromiseChainRule, NoSilentCatchRule, PreferPromiseAllRule } from '../linters/house';
import { PADDING_OFF } from './padding-off';
import type { ILintFinding } from './support/lint-fixture';
import { LintFixture } from './support/lint-fixture';

// The tests of this file run a compiler or a linter: over bun's 5 s default in a parallel run on a small CI runner.
setDefaultTimeout(30_000);

const CHAIN = NoAwaitPromiseChainRule.NAME;

const SILENT = NoSilentCatchRule.NAME;

/** The house preset with the padding rules off: the rules each test reads, with every fixer of the preset at work. */
const PRESET_RULES = { ...PADDING_OFF };

/** Only `no-await-promise-chain` at error: what its own fixer does, with no other rule fixing after it. */
const CHAIN_ONLY = { [CHAIN]: 'error' };

const wrap = (body: string) => {
  return `async function run() {\n  ${body}\n}`;
};

const ofRule = (opts: { findings: ILintFinding[]; ruleId: string }) => {
  return opts.findings.filter((finding) => {
    return finding.rule === opts.ruleId;
  });
};

/** The findings of `ruleId` for each snippet under the house preset, in the order of the snippets. */
const presetFindings = (opts: {
  codes: string[];
  ruleId: string;
  rules?: Record<string, unknown>;
}) => {
  const results = LintFixture.batch({ codes: opts.codes, rules: opts.rules ?? PRESET_RULES });

  return results.map((result) => {
    return ofRule({ findings: result.findings, ruleId: opts.ruleId });
  });
};

/** The text each snippet becomes under the fixer of `no-await-promise-chain` alone. */
const fixChainOnly = (codes: string[]) => {
  return LintFixture.batch({ codes, rules: CHAIN_ONLY, isolated: true, fix: true }).map(
    (result) => {
      return result.fixed;
    },
  );
};

const fixChainOne = (code: string) => {
  return fixChainOnly([code])[0] ?? '';
};

const compiler = new API({ cwd: process.cwd() });

const subjects = mkdtempSync(join(tmpdir(), 'promise-chain-types-'));

let subjectCount = 0;

afterAll(async () => {
  await compiler.close();
  rmSync(subjects, { recursive: true, force: true });
});

/**
 * Type errors of `code` under strict TypeScript (`noImplicitAny`, `useUnknownInCatchVariables`), compiled
 * with the compiler API. `f` returns `Promise<string>` and `g` a `Promise<number>`.
 */
const typeErrors = async (code: string): Promise<string[]> => {
  subjectCount += 1;

  const fileName = join(subjects, `subject-${subjectCount}.ts`);

  writeFileSync(
    fileName,
    `declare function f(): Promise<string>;\ndeclare function g(): Promise<number>;\ndeclare const fallback: string;\nexport {};\n${code}\n`,
  );

  const program = await compiler.createProgram([fileName], {
    strict: true,
    noImplicitAny: true,
    useUnknownInCatchVariables: true,
    target: ScriptTarget.ES2022,
    module: ModuleKind.ESNext,
    lib: ['lib.es2022.d.ts'],
    types: [],
    noEmit: true,
    skipLibCheck: true,
  });

  try {
    const syntactic = await program.getSyntacticDiagnostics(fileName);
    const semantic = await program.getSemanticDiagnostics(fileName);
    const diagnostics = [...syntactic, ...semantic];

    return diagnostics.map((diagnostic) => {
      return `TS${diagnostic.code}: ${flattenDiagnosticMessage(diagnostic, '\n')}`;
    });
  } finally {
    await program.dispose();
  }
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
    const results = presetFindings({
      codes: shapes.map((shape) => {
        return wrap(`let x; const xs = []; const query = q; ${shape}`);
      }),
      ruleId: CHAIN,
    });

    for (let index = 0; index < shapes.length; index += 1) {
      const shape = shapes[index] ?? '';
      expect(results[index]?.length, shape).toBe(1);
    }
  });

  test('a longer chain is one report, on the await', () => {
    const [result] = presetFindings({
      codes: [wrap('await f().then(a).catch(b).finally(c);')],
      ruleId: CHAIN,
    });

    expect(result).toHaveLength(1);
    expect(result?.[0]?.message).toContain('`.finally(...)`');
    expect(result?.[0]?.column).toBe(3);
  });

  test('the message names both ways out', () => {
    const [result] = presetFindings({ codes: [wrap('await f().then(g);')], ruleId: CHAIN });

    expect(result?.[0]?.message).toContain('wrap `await f()` in try/catch');
    expect(result?.[0]?.message).toContain('drop the `await` and keep the chain');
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
    const results = presetFindings({
      codes: shapes.map((shape) => {
        return wrap(
          `const xs = []; const x = { then: 1 }; const promise = f(); const id = 1; ${shape}`,
        );
      }),
      ruleId: CHAIN,
    });

    for (let index = 0; index < shapes.length; index += 1) {
      const shape = shapes[index] ?? '';
      expect(results[index], shape).toEqual([]);
    }
  });

  test('an await inside a callback of a pure chain is not reported (owner answer a)', () => {
    const [result] = presetFindings({
      codes: [
        wrap(
          'f().then(async () => { await g(); }).catch(async (error) => { await report(error); });',
        ),
      ],
      ruleId: CHAIN,
    });

    expect(result).toEqual([]);
  });

  test('the positive control: an awaited chain inside such a callback is still reported', () => {
    const [result] = presetFindings({
      codes: [wrap('f().then(async () => { await g().catch(h); });')],
      ruleId: CHAIN,
    });

    expect(result).toHaveLength(1);
  });

  test('applies to test files too', () => {
    const file = 'src/x.test.ts';
    const result = LintFixture.run({
      files: { [file]: "test('x', async () => { await f().then(g); });" },
      rules: PRESET_RULES,
    });

    expect(ofRule({ findings: result.findings[file] ?? [], ruleId: CHAIN })).toHaveLength(1);
  });

  test('is on in both presets', () => {
    const file = 'src/subject.ts';

    for (const preset of ['base', 'react'] as const) {
      const result = LintFixture.run({
        files: { [file]: wrap('await f().then(g);') },
        rules: PRESET_RULES,
        preset,
      });

      expect(ofRule({ findings: result.findings[file] ?? [], ruleId: CHAIN }), preset).toHaveLength(
        1,
      );
    }
  });
});

describe('@venizia/no-await-promise-chain: the fix', () => {
  test('a const without annotation becomes a let assigned in try and in catch', () => {
    const out = fixChainOne(wrap('const value = await f().catch(() => null);\n  return value;'));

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

  test('with this rule alone, the message says the const becomes a let only when the fix is made', () => {
    const fixableCode = wrap('const v = await f().catch(() => null);');
    const notFixableCode = wrap('await f().catch(() => null);');
    const [fixable, notFixable] = LintFixture.batch({
      codes: [fixableCode, notFixableCode],
      rules: CHAIN_ONLY,
      isolated: true,
      fix: true,
    });

    expect(fixable?.findings[0]?.message).toContain('turns the `const` into a `let`');
    expect(fixable?.fixed).not.toBe(fixableCode);
    expect(notFixable?.findings[0]?.message).not.toContain('`let`');
    expect(notFixable?.fixed).toBe(notFixableCode);
  });

  test('a type annotation is kept, and let stays let', () => {
    const [annotated, kept] = fixChainOnly([
      wrap('const value: string | null = await f().catch(() => null);'),
      wrap('let value = await f().catch(() => 0);'),
    ]);

    expect(annotated).toContain(
      'let value: string | null;\n  try {\n    value = await f();\n  } catch {\n    value = null;\n  }',
    );
    expect(kept).toContain(
      'let value;\n  try {\n    value = await f();\n  } catch {\n    value = 0;\n  }',
    );
  });

  test("the catch variable takes the handler's parameter name, typed any when the value reads it, and is left out when nothing reads it", () => {
    const [read, ignored] = fixChainOnly([
      wrap('const message = await f().catch((reason) => reason.message);'),
      wrap('const value = await f().catch((ignored) => 0);'),
    ]);

    expect(read).toContain('} catch (reason: any) {\n    message = reason.message;\n  }');
    expect(ignored).toContain('} catch {\n    value = 0;\n  }');
  });

  test('a catch name that would shadow or collide is renamed, with the reads that use it', () => {
    const [declared, renamed] = fixChainOnly([
      // `error` is declared around: the catch variable becomes `error2`.
      wrap('const error = 1;\n  const value = await f().catch(() => error);'),
      // The parameter has the declared name: it is renamed, a shorthand property keeps its key.
      wrap('const value = await f().catch((value) => ({ value, code: value.code }));'),
    ]);

    expect(declared).toContain('} catch {\n    value = error;\n  }');
    expect(renamed).toContain(
      '} catch (value2: any) {\n    value = { value: value2, code: value2.code };\n  }',
    );
  });

  test('the value forms that are moved: literals, identifiers, error reads, arrays and objects of those', () => {
    const values = [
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
    ];
    const codes = values.map((value) => {
      return wrap(`const value = await f().catch((reason) => ${value});`);
    });
    const fixed = fixChainOnly(codes);

    for (let index = 0; index < values.length; index += 1) {
      const value = values[index] ?? '';
      expect(fixed[index], value).not.toBe(codes[index]);
    }
  });

  test('an empty array is moved only under a type annotation: a bare `let` would make it an evolving any[]', () => {
    const bare = wrap('const items = await f().catch(() => []);');
    const annotated = wrap('const items: string[] = await f().catch(() => []);');
    const [bareFixed, annotatedFixed] = fixChainOnly([bare, annotated]);

    expect(bareFixed).toBe(bare);
    expect(annotatedFixed).toContain('} catch {\n    items = [];\n  }');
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
    const codes = cases.map((body) => {
      return wrap(`const ready = true; ${body}`);
    });
    const results = LintFixture.batch({ codes, rules: CHAIN_ONLY, isolated: true, fix: true });

    for (let index = 0; index < cases.length; index += 1) {
      const body = cases[index] ?? '';
      expect(results[index]?.fixed, body).toBe(codes[index]);
      expect(results[index]?.findings.length, body).toBeGreaterThan(0);
    }
  });

  test('with this rule alone, a top-level declaration of a module is fixed; an exported one is not', () => {
    const [held, exported, used] = fixChainOnly([
      'const value = await f().catch(() => null);\nexport { value };',
      'export const value = await f().catch(() => null);',
      'const value = await f().catch(() => null);\nuse(value);',
    ]);

    expect(held).toBe('const value = await f().catch(() => null);\nexport { value };');
    expect(exported).toBe('export const value = await f().catch(() => null);');
    expect(used).toContain(
      'let value;\ntry {\n  value = await f();\n} catch {\n  value = null;\n}\nuse(value);',
    );
  });

  test('an annotated declaration read in a nested function is fixed: its type does not depend on flow', () => {
    const code = wrap(
      'const value: string | null = await f().catch(() => null);\n  const read = () => value;',
    );

    expect(fixChainOne(code)).toContain('let value: string | null;');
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

  const chainFixed = fixChainOnly(shapes);
  const allFixed = LintFixture.batch({ codes: shapes, rules: PRESET_RULES, fix: true }).map(
    (result) => {
      return result.fixed;
    },
  );

  test('the source compiles before the fix (the positive control)', async () => {
    for (const shape of shapes) {
      const errors = await typeErrors(shape);

      expect(errors, shape).toEqual([]);
    }
  });

  test('the output of the fixer alone compiles, and the fix was made', async () => {
    for (let index = 0; index < shapes.length; index += 1) {
      const shape = shapes[index] ?? '';
      const out = chainFixed[index] ?? '';

      expect(out, shape).toContain('try {');
      const errors = await typeErrors(out);

      expect(errors, out).toEqual([]);
    }
  });

  test('the output of every async-style fixer together compiles too (no-inline-await hoists the assignment)', async () => {
    for (let index = 0; index < shapes.length; index += 1) {
      const shape = shapes[index] ?? '';
      const out = allFixed[index] ?? '';

      expect(out, shape).toContain('const result = await');
      const errors = await typeErrors(out);

      expect(errors, out).toEqual([]);
    }
  });

  test('the compiler check can fail: a let without annotation read in a nested function is an implicit any', async () => {
    // An arrow created after the last assignment keeps the narrowed type (TypeScript 5.4 and later); a function
    // declaration is hoisted and does not, on every supported TypeScript version.
    const errors = await typeErrors(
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
    const results = presetFindings({
      codes: shapes.map((shape) => {
        return wrap(`let state; ${shape}`);
      }),
      ruleId: SILENT,
    });

    for (let index = 0; index < shapes.length; index += 1) {
      const shape = shapes[index] ?? '';
      expect(results[index]?.length, shape).toBe(1);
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
    const results = presetFindings({
      codes: shapes.map((shape) => {
        return wrap(`let state; const other = 1; const fallback = 0; ${shape}`);
      }),
      ruleId: SILENT,
    });

    for (let index = 0; index < shapes.length; index += 1) {
      const shape = shapes[index] ?? '';
      expect(results[index], shape).toEqual([]);
    }
  });

  test('a disable comment with a reason is the way to keep one', () => {
    const [result] = presetFindings({
      codes: [
        wrap(
          'f()\n    // eslint-disable-next-line @venizia/no-silent-catch -- a missing cache entry is expected\n    .catch(() => null);',
        ),
      ],
      ruleId: SILENT,
    });

    expect(result).toEqual([]);
  });

  test('ESLint no-empty and this rule both report catch {}, and only this rule a comment-only catch', () => {
    const rules = { ...PRESET_RULES, 'no-empty': 'error' };
    const [empty, commented] = LintFixture.batch({
      codes: ['try { run(); } catch {}', 'try { run(); } catch { /* ignore */ }'],
      rules,
    });

    expect(ofRule({ findings: empty?.findings ?? [], ruleId: 'no-empty' })).toHaveLength(1);
    expect(ofRule({ findings: empty?.findings ?? [], ruleId: SILENT })).toHaveLength(1);
    expect(ofRule({ findings: commented?.findings ?? [], ruleId: 'no-empty' })).toEqual([]);
    expect(ofRule({ findings: commented?.findings ?? [], ruleId: SILENT })).toHaveLength(1);
  });

  test('the fix of no-await-promise-chain leaves a catch this rule reports, on purpose', () => {
    const [result] = LintFixture.batch({
      codes: [
        'export async function run() {\n  const value = await f().catch(() => null);\n  return value;\n}',
      ],
      rules: PRESET_RULES,
      fix: true,
    });

    expect(result?.fixed).toContain('} catch {');
    expect(ofRule({ findings: result?.remaining ?? [], ruleId: SILENT }).length).toBe(1);
    // The function style of the wrapper comes with the full preset; any other rule left behind, an unused variable the fix made included, fails here.
    const WRAPPER_NOISE = ['func-style'];

    expect(
      (result?.remaining ?? [])
        .map((finding) => {
          return finding.rule;
        })
        .filter((rule) => {
          return !WRAPPER_NOISE.includes(rule);
        }),
    ).toEqual([SILENT]);
  });

  test('is on in both presets', () => {
    const file = 'src/subject.ts';

    for (const preset of ['base', 'react'] as const) {
      const result = LintFixture.run({
        files: { [file]: 'f().catch(() => null);' },
        rules: PRESET_RULES,
        preset,
      });

      expect(
        ofRule({ findings: result.findings[file] ?? [], ruleId: SILENT }),
        preset,
      ).toHaveLength(1);
    }
  });
});

/** One rule of the Promise style set, at error with nothing else on: what its own fixer does. */
const alone = (opts: { codes: string[]; name: string; options?: unknown; fix?: boolean }) => {
  return LintFixture.batch({
    codes: opts.codes,
    rules: { [opts.name]: opts.options === undefined ? 'error' : ['error', opts.options] },
    isolated: true,
    fix: opts.fix,
  });
};

describe('@venizia/prefer-promise-all', () => {
  const NAME = PreferPromiseAllRule.NAME;

  const counts = (codes: string[]) => {
    return alone({ codes, name: NAME }).map((result) => {
      return ofRule({ findings: result.findings, ruleId: NAME }).length;
    });
  };

  test('reports two awaited declarations in a row that do not use each other', () => {
    expect(
      counts([
        'async function f() { const a = await g(); const b = await h(); return [a, b]; }',
        'async function f() { const { a } = await g(); const [b] = await h(); return [a, b]; }',
      ]),
    ).toEqual([1, 1]);
  });

  test('leaves a dependency, a gap between the two and a plain statement alone', () => {
    expect(
      counts([
        'async function f() { const a = await g(); const b = await h(a); return b; }',
        'async function f() { const { a } = await g(); const b = await h(a.id); return b; }',
        'async function f() { const a = await g(); log(); const b = await h(); return [a, b]; }',
        'async function f() { const a = await g(); const b = h(); return [a, b]; }',
        'async function f() { const [a, b] = await Promise.all([g(), h()]); return [a, b]; }',
      ]),
    ).toEqual([0, 0, 0, 0, 0]);
  });

  test('leaves a using declaration alone: Promise.all would change the order of acquire and dispose', () => {
    expect(
      counts(['async function f() { using a = await g(); using b = await h(); return [a, b]; }']),
    ).toEqual([0]);
  });

  test('leaves two calls on one transaction or connection alone: they must run one after the other', () => {
    expect(
      counts([
        'async function f(tx) { const a = await tx.insert(x); const b = await tx.insert(y); return [a, b]; }',
        'async function f() { const a = await this.trx.run(x); const b = await this.trx.run(y); return [a, b]; }',
        'async function f() { const a = await repo.find(x); const b = await repo.find(y); return [a, b]; }',
      ]),
    ).toEqual([0, 0, 1]);
  });

  test('follows the call chain to its receiver, and a transaction passed in the options', () => {
    const pair = (first: string, second: string) => {
      return `async function f(tx, t) { const a = await ${first}; const b = await ${second}; return [a, b]; }`;
    };

    expect(
      counts([
        pair('tx.insert(u).values(x)', 'tx.insert(v).values(y)'),
        pair(
          'repo.create({ data: x, options: { transaction: t } })',
          'repo.create({ data: y, options: { transaction: t } })',
        ),
        pair('repo.create({ data: x, transaction: t })', 'other.find({ transaction: t })'),
        pair('repo.create({ data: x, transaction: t })', 'other.find({ where: y })'),
      ]),
    ).toEqual([0, 0, 0, 1]);
  });

  test('leaves two calls alone that hand one transaction over in any shape', () => {
    const pair = (first: string, second: string) => {
      return `async function f(tx, transaction, isLocked, lock, allocation, order, data) { const a = await ${first}; const b = await ${second}; return [a, b]; }`;
    };

    expect(
      counts([
        pair('make({ id: 1 }, transaction)', 'make({ id: 2 }, transaction)'),
        pair(
          'repo.find({ options: isLocked ? { transaction, lock } : { transaction } })',
          'repo.find({ options: { transaction } })',
        ),
        pair(
          '(allocation ? this.start({ order, allocation, transaction }) : [])',
          '(data.auto ? this.create({ id: order.id, transaction }) : undefined)',
        ),
        pair('repo.find({ ...{ transaction } })', 'repo.find({ ...tx })'),
        pair('repo.find({ ...tx })', 'repo.find({ where: x, ...{ transaction } })'),
        pair('repo.find({ options: { ...tx } })', 'repo.find({ options: { transaction } })'),
        pair('tx.select(x)', 'repo.find({ options: { tx } })'),
        pair('repo.find({ transaction: this.tx })', 'repo.find({ transaction: opts.transaction })'),
      ]),
    ).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  test('counts a private member and a name under `!`, `as` and `satisfies`', () => {
    const pair = (first: string, second: string) => {
      return `class A { #tx; async f(tx, T) { const a = await ${first}; const b = await ${second}; return [a, b]; } }`;
    };

    expect(
      counts([
        pair('this.#tx.select(1)', 'this.#tx.select(2)'),
        pair('tx!.select(1)', 'tx!.select(2)'),
        pair('(tx as T).select(1)', '(tx as T).select(2)'),
        pair('(tx satisfies T).select(1)', '(tx satisfies T).select(2)'),
      ]),
    ).toEqual([0, 0, 0, 0]);
  });

  test('does not read a name in a type', () => {
    const pair = (first: string, second: string) => {
      return `async function f(api, id) { const a = await ${first}; const b = await ${second}; return [a, b]; }`;
    };

    expect(
      counts([
        pair('api.get<Transaction>({ id: 1 })', 'api.get<Transaction>({ id: 2 })'),
        pair('api.get({ id: 1 } as Transaction)', 'api.get({ id: 2 } as Transaction)'),
        pair('api.get({ id: 1 } satisfies Connection)', 'api.get({ id: 2 } satisfies Connection)'),
        pair('api.get<tx>(1)', 'api.get<tx>(2)'),
      ]),
    ).toEqual([1, 1, 1, 1]);
  });

  test('still reports two calls that do not both go through a transaction', () => {
    const pair = (first: string, second: string) => {
      return `async function f(tx, options, order) { const a = await ${first}; const b = await ${second}; return [a, b]; }`;
    };

    expect(
      counts([
        pair('repo.find({ id: 1 })', 'other.find({ id: 2 })'),
        pair('repo.find({ options: { tx } })', 'other.find({ id: 2 })'),
        pair('repo.find({ id: 1 })', 'make({ id: 2 }, tx)'),
        pair('repo.find({ options })', 'other.find({ options })'),
        pair('this.transactionService.find()', 'this.transactionService.count()'),
        pair('repo.find({ id: order.transactionId })', 'other.find({ id: order.transactionId })'),
        pair('repo.find({ run: () => tx.run() })', 'other.find({ run: () => tx.run() })'),
      ]),
    ).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  test('has no fixer: the order of two calls with effects is not ours to change', () => {
    const code = 'async function f() { const a = await g(); const b = await h(); return [a, b]; }';
    const [result] = alone({ codes: [code], name: NAME, fix: true });

    expect(result?.fixed).toBe(code);
  });
});
