import { describe, expect, test } from 'bun:test';
import { EffectCleanupConsistencyRule, NoAsyncHookCallbackRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

/** The findings of `ruleId` on one file of code, under the React preset (or the base one). */
const findings = (opts: {
  code: string;
  ruleId: string;
  file?: string;
  preset?: 'base' | 'react';
}) => {
  const { code, ruleId, file = 'src/subject.ts', preset = 'react' } = opts;
  const result = LintFixture.run({ files: { [file]: code }, preset });

  return (result.findings[file] ?? []).filter((finding) => {
    return finding.rule === ruleId;
  });
};

/** Many snippets in one lint run, each answered by its name. */
const named = (codes: Record<string, string>) => {
  return LintFixture.named({ codes, preset: 'react' });
};

const HOOK_CODES = {
  asyncArrow: 'useEffect(async () => {}, []);',
  asyncFunction: 'useCallback(async function () {}, []);',
  memberHook: 'React.useMemo(async () => 1, []);',
  anyPosition: 'useFoo(a, async () => {});',
  syncCallback: 'useEffect(() => {}, []);',
  notAHook: 'run(async () => {}); user(async () => {}); React.run(async () => {});',
  mutation: 'useMutation({ mutationFn: async (input) => { void input; } });',
  query: "useQuery({ queryKey: ['a'], queryFn: async function () {} });",
  twoProperties: 'useFoo({ run: async () => {}, stop: async () => {} });',
  method: 'useFoo({ async load() {} });',
  nested: 'useFoo({ handlers: { onDone: async () => {} } });',
  array: 'useFoo([async () => {}, () => {}]);',
  memberObject: 'React.useFoo({ fn: async () => {} });',
  syncValues: "useFoo({ fn: () => {}, key: 'a', list: [1, 2] });",
  notAHookObject: 'run({ fn: async () => {} });',
  builtObject: 'useFoo(() => ({ fn: async () => {} }));',
  builtArrow: 'useFoo(() => { const load = async () => {}; return load; });',
  builtDeclaration: 'useEffect(() => { async function load() { await get(); } load(); }, []);',
  outsideConstant: 'const load = async () => {}; useEffect(() => { void load(); }, []);',
  outsideHandler: 'function A() { const onClick = async () => {}; return onClick; }',
};

const hooks = named(HOOK_CODES);

const hookFindings = (name: keyof typeof HOOK_CODES) => {
  return hooks(name).findings.filter((finding) => {
    return finding.rule === NoAsyncHookCallbackRule.NAME;
  });
};

describe('@venizia/no-async-hook-callback', () => {
  test('reports an async arrow passed to a hook', () => {
    const result = hookFindings('asyncArrow');

    expect(result.length).toBe(1);
    expect(result[0]?.message).toContain('`useEffect`');
  });

  test('reports an async function expression passed to a hook', () => {
    expect(hookFindings('asyncFunction').length).toBe(1);
  });

  test('reports a member hook such as React.useMemo', () => {
    expect(hookFindings('memberHook').length).toBe(1);
  });

  test('reports an async function in any argument position of a custom hook', () => {
    expect(hookFindings('anyPosition').length).toBe(1);
  });

  test('does not report a sync callback', () => {
    expect(hookFindings('syncCallback').length).toBe(0);
  });

  test('does not report a call that is not a hook', () => {
    expect(hookFindings('notAHook').length).toBe(0);
  });

  test('reports an async function that is a property value of an object argument', () => {
    expect(hookFindings('mutation').length).toBe(1);
    expect(hookFindings('query').length).toBe(1);
    expect(hookFindings('twoProperties').length).toBe(2);
  });

  test('reports an async method and a function nested in literals', () => {
    expect(hookFindings('method').length).toBe(1);
    expect(hookFindings('nested').length).toBe(1);
    expect(hookFindings('array').length).toBe(1);
    expect(hookFindings('memberObject').length).toBe(1);
  });

  test('does not report sync property values, non-function values or a call that is not a hook', () => {
    expect(hookFindings('syncValues').length).toBe(0);
    expect(hookFindings('notAHookObject').length).toBe(0);
  });

  test('looks inside a sync callback: an async function it builds is reported, called or not', () => {
    expect(hookFindings('builtObject').length).toBe(1);
    expect(hookFindings('builtArrow').length).toBe(1);
    expect(hookFindings('builtDeclaration').length).toBe(1);
  });

  test('leaves an async function declared outside every hook call alone', () => {
    expect(hookFindings('outsideConstant').length).toBe(0);
    expect(hookFindings('outsideHandler').length).toBe(0);
  });

  test('is checked in a .tsx file too', () => {
    const result = findings({
      code: 'export const A = () => { useEffect(async () => {}, []); return <div />; };',
      ruleId: NoAsyncHookCallbackRule.NAME,
      file: 'src/a.tsx',
    });

    expect(result.length).toBe(1);
  });

  test('is silent in the base preset: a hook rule belongs to React projects', () => {
    const result = findings({
      code: 'useEffect(async () => {}, []);',
      ruleId: NoAsyncHookCallbackRule.NAME,
      preset: 'base',
    });

    expect(result.length).toBe(0);
  });
});

const EFFECT_CODES = {
  nothing: 'useEffect(() => { run(); }, []);',
  bareReturn: 'useEffect(() => { if (a) { return; } run(); return; }, []);',
  everyPath: `useEffect(() => {
      if (a) { return () => {}; }
      run();
      return () => stop();
    }, []);`,
  expressionBody: 'useEffect(() => unsubscribe(), []);',
  unreachableEnd: 'useEffect(() => { if (a) { return () => {}; } else { return () => {}; } }, []);',
  earlyReturn: `useEffect(() => {
      if (!a) { return; }
      return () => {};
    }, []);`,
  fallsOff: 'useEffect(() => { if (a) { return () => {}; } run(); }, []);',
  identifier: `useEffect(() => {
      const unsubscribe = subscribe();
      if (!a) { return; }
      return unsubscribe;
    }, []);`,
  nestedReturn: `useEffect(() => {
      run(() => { return () => {}; });
      return;
    }, []);`,
  functionExpression: 'useEffect(function () { if (a) { return; } return () => {}; }, []);',
  memberEffect: 'React.useEffect(() => { if (a) { return; } return () => {}; }, []);',
  layoutEffect: 'useLayoutEffect(() => { if (a) { return; } return () => {}; }, []);',
  insertionEffect: 'useInsertionEffect(() => { if (a) { return; } return () => {}; }, []);',
  otherHook: 'useMemo(() => { if (a) { return; } return 1; }, []);',
};

const effects = named(EFFECT_CODES);

const effectFindings = (name: keyof typeof EFFECT_CODES) => {
  return effects(name).findings.filter((finding) => {
    return finding.rule === EffectCleanupConsistencyRule.NAME;
  });
};

describe('@venizia/effect-cleanup-consistency', () => {
  test('passes a callback that returns nothing', () => {
    expect(effectFindings('nothing').length).toBe(0);
  });

  test('passes a callback with only a bare return', () => {
    expect(effectFindings('bareReturn').length).toBe(0);
  });

  test('passes a cleanup returned on every path', () => {
    expect(effectFindings('everyPath').length).toBe(0);
  });

  test('passes an expression-bodied arrow', () => {
    expect(effectFindings('expressionBody').length).toBe(0);
  });

  test('passes when every path returns and the end is unreachable', () => {
    expect(effectFindings('unreachableEnd').length).toBe(0);
  });

  test('reports an early bare return beside a later cleanup', () => {
    const result = effectFindings('earlyReturn');

    expect(result.length).toBe(1);
    expect(result[0]?.message).toContain('`useEffect`');
  });

  test('reports a cleanup returned on one branch while the end falls off', () => {
    expect(effectFindings('fallsOff').length).toBe(1);
  });

  test('counts a returned identifier as a value', () => {
    expect(effectFindings('identifier').length).toBe(1);
  });

  test('does not count the return of a nested function', () => {
    expect(effectFindings('nestedReturn').length).toBe(0);
  });

  test('checks a function expression callback and its own returns', () => {
    expect(effectFindings('functionExpression').length).toBe(1);
  });

  test('checks React.useEffect, useLayoutEffect and useInsertionEffect', () => {
    expect(effectFindings('memberEffect').length).toBe(1);
    expect(effectFindings('layoutEffect').length).toBe(1);
    expect(effectFindings('insertionEffect').length).toBe(1);
  });

  test('checks an effect in a .ts file', () => {
    const result = findings({
      code: 'export const useThing = () => { useEffect(() => { if (a) { return; } return () => {}; }, []); };',
      ruleId: EffectCleanupConsistencyRule.NAME,
      file: 'src/use-thing.ts',
    });

    expect(result.length).toBe(1);
  });

  test('ignores callbacks of other hooks', () => {
    expect(effectFindings('otherHook').length).toBe(0);
  });

  test('is silent in the base preset: a hook rule belongs to React projects', () => {
    const result = findings({
      code: 'useEffect(() => { if (a) { return; } return () => {}; }, []);',
      ruleId: EffectCleanupConsistencyRule.NAME,
      preset: 'base',
    });

    expect(result.length).toBe(0);
  });
});
