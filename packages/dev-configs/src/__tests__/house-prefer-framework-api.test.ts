import { describe, expect, test } from 'bun:test';
import { BrowserAPIPatterns, PreferFrameworkAPIRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = PreferFrameworkAPIRule.NAME;

/** `code` as the body of a hook, which is where the rule looks. */
const inHook = (code: string) => {
  return `export const useSubject = async () => {\n${code}\n};\n`;
};

/** The findings of the rule for each snippet, in the order of the snippets. */
const lintAll = (opts: {
  codes: string[];
  options?: unknown;
  extension?: string;
  project?: Record<string, string>;
}) => {
  const results = LintFixture.batch({
    codes: opts.codes,
    rules: { [NAME]: opts.options ?? ['error'] },
    isolated: true,
    extension: opts.extension,
    project: opts.project,
  });

  return results.map((result) => {
    return result.findings.filter((finding) => {
      return finding.rule === NAME;
    });
  });
};

const lintOne = (opts: { code: string; options?: unknown; extension?: string }) => {
  return lintAll({ ...opts, codes: [opts.code] })[0] ?? [];
};

const ROWS: [name: string, code: string, hook: string][] = [
  ['window.matchMedia', `const q = window.matchMedia('(min-width: 600px)');`, 'useMediaQuery'],
  ['a bare matchMedia', `const q = matchMedia('(min-width: 600px)');`, 'useBreakpoint'],
  ['globalThis.matchMedia', `const q = globalThis.matchMedia('print');`, 'useMediaQuery'],
  ['window.innerWidth', `const w = window.innerWidth;`, 'useWindowDimensions'],
  ['window.innerHeight', `const h = window.innerHeight;`, 'useWindowDimensions'],
  [
    'a window resize listener',
    `window.addEventListener('resize', onResize);`,
    'useWindowDimensions',
  ],
  ['new ResizeObserver', `const o = new ResizeObserver(() => {});`, 'useElementSize'],
  [
    'new window.ResizeObserver',
    `const o = new window.ResizeObserver(() => {});`,
    'useResizeEffect',
  ],
  ['new IntersectionObserver', `const o = new IntersectionObserver(() => {});`, 'useIntersection'],
  ['navigator.onLine', `const online = navigator.onLine;`, 'useOnlineStatus'],
  ['window.navigator.onLine', `const online = window.navigator.onLine;`, 'useOnlineStatus'],
  ['an online listener', `window.addEventListener('online', up);`, 'useOnlineStatus'],
  ['an offline listener', `window.addEventListener('offline', down);`, 'useOnlineStatus'],
  ['document.visibilityState', `const s = document.visibilityState;`, 'useDocumentVisibility'],
  [
    'a visibilitychange listener',
    `document.addEventListener('visibilitychange', f);`,
    'useDocumentVisibility',
  ],
  ['a beforeunload listener', `window.addEventListener('beforeunload', f);`, 'useBeforeUnload'],
  [
    'navigator.clipboard.writeText',
    `await navigator.clipboard.writeText(text);`,
    'useCopyToClipboard',
  ],
  ['window.confirm', `if (window.confirm('Sure?')) go();`, 'useConfirm'],
  ['a bare confirm', `if (confirm('Sure?')) go();`, 'useConfirm'],
];

const rowResults = lintAll({
  codes: ROWS.map(([, code]) => {
    return inHook(code);
  }),
});

describe('@venizia/prefer-framework-api', () => {
  test.each(
    ROWS.map(([name, , hook], index) => {
      return [name, hook, index] as const;
    }),
  )('%s, in a hook, names its hook', (_name, hook, index) => {
    const findings = rowResults[index] ?? [];

    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain(hook);
    // A row that suggests two hooks imports the first one only: the second would be an unused import.
    const first = /\`(use\w+)\`/.exec(findings[0]?.message ?? '')?.[1];

    expect(findings[0]?.message).toContain(`import { ${first} } from '@venizia/ardor-react';`);
  });

  test('a name the file binds itself, an element listener and an unlisted event are not reported', () => {
    const [
      matchMedia,
      windowParameter,
      imported,
      global,
      element,
      scroll,
      outer,
      language,
      mutation,
    ] = lintAll({
      codes: [
        inHook("const matchMedia = (q: string) => q;\nmatchMedia('x');"),
        'export const useSubject = (window: { innerWidth: number }) => window.innerWidth;',
        "import { confirm } from './dialogs';\nexport const useSubject = () => confirm('x');\n",
        "export const useSubject = () => confirm('x');",
        inHook("button.addEventListener('resize', f);"),
        inHook("window.addEventListener('scroll', f);"),
        inHook('const w = window.outerWidth;'),
        inHook('const n = navigator.language;'),
        inHook('const o = new MutationObserver(() => {});'),
      ],
    });

    expect(matchMedia).toHaveLength(0);
    expect(windowParameter).toHaveLength(0);
    expect(imported).toHaveLength(0);
    // The same call with the global in scope is reported, so the cases above are the binding, not a parse failure.
    expect(global).toHaveLength(1);
    expect(element).toHaveLength(0);
    expect(scroll).toHaveLength(0);
    expect(outer).toHaveLength(0);
    expect(language).toHaveLength(0);
    expect(mutation).toHaveLength(0);
  });

  test('ignore switches a pattern off by id', () => {
    const code = inHook("window.confirm('x');\nnew ResizeObserver(() => {});");

    expect(lintOne({ code })).toHaveLength(2);
    expect(lintOne({ code, options: ['error', { ignore: ['confirm'] }] })).toHaveLength(1);
  });

  test('a module function, a class and a module-level guard are not in React and are left alone', () => {
    const results = lintAll({
      codes: [
        'export const isMobile = () => window.innerWidth < 768;',
        "export class Tracker { start() { document.addEventListener('visibilitychange', this.onChange); } }",
        "export const query = typeof window !== 'undefined' && window.matchMedia('print');",
        'export function measure(el: Element) { return new ResizeObserver(() => {}); }',
      ],
    });

    for (const findings of results) {
      expect(findings).toHaveLength(0);
    }
  });

  test('a component and a hook are reported, whatever their shape', () => {
    const component =
      "export function Panel() {\n  const q = window.matchMedia('print');\n  return <div>{String(q)}</div>;\n}\n";
    const arrow =
      "export const Panel = () => {\n  const q = window.matchMedia('print');\n  return <div>{String(q)}</div>;\n};\n";
    const wrapped =
      "export const Panel = memo(() => {\n  const q = window.matchMedia('print');\n  return <div>{String(q)}</div>;\n});\n";
    const guarded =
      "export function Panel() {\n  const q = typeof window !== 'undefined' && window.matchMedia('print');\n  return <div>{String(q)}</div>;\n}\n";
    const named = "export function useQuery() {\n  return window.matchMedia('print');\n}\n";
    const results = lintAll({
      codes: [component, arrow, wrapped, guarded, named],
      extension: 'tsx',
    });

    for (const findings of results) {
      expect(findings).toHaveLength(1);
    }
  });

  test('a PascalCase function that draws no JSX is not a component', () => {
    expect(
      lintOne({ code: "export function Format() { return window.matchMedia('print'); }" }),
    ).toHaveLength(0);
  });

  test('a callback handed to a hook is still the hook; a handler inside it is not', () => {
    const effect =
      "export const useSubject = () => {\n  useEffect(() => {\n    const q = window.matchMedia('print');\n    return () => q.removeEventListener('change', f);\n  }, []);\n};\n";
    const handler =
      "export function Panel() {\n  const onClick = () => {\n    const w = window.innerWidth;\n    if (window.confirm('Sure?')) go(w);\n  };\n  return <button onClick={onClick} />;\n}\n";
    const inlineHandler =
      'export function Panel() {\n  return <button onClick={() => window.innerWidth} />;\n}\n';
    const [inEffect, inHandler, inInline] = lintAll({
      codes: [effect, handler, inlineHandler],
      extension: 'tsx',
    });

    expect(inEffect).toHaveLength(1);
    expect(inHandler).toHaveLength(0);
    expect(inInline).toHaveLength(0);
  });

  test('a subscription inside a handler of a component is still reported: it belongs in a hook', () => {
    const code =
      "export function Panel() {\n  const onClick = () => {\n    window.addEventListener('beforeunload', f);\n    new ResizeObserver(() => {});\n  };\n  return <button onClick={onClick} />;\n}\n";

    expect(lintOne({ code, extension: 'tsx' })).toHaveLength(2);
  });

  test("a listener on a socket or an element of the author is not the browser's", () => {
    const [socket, target, self, global] = lintAll({
      codes: [
        inHook("socket.addEventListener('offline', f);"),
        inHook("this.target.addEventListener('online', f);"),
        inHook("self.addEventListener('resize', f);"),
        inHook("globalThis.addEventListener('online', f);"),
      ],
    });

    expect(socket).toHaveLength(0);
    expect(target).toHaveLength(0);
    expect(self).toHaveLength(1);
    expect(global).toHaveLength(1);
  });

  test('every row has a unique id, a hook and a written form', () => {
    const ids = BrowserAPIPatterns.TABLE.map((pattern) => {
      return pattern.id;
    });

    expect(new Set(ids).size).toBe(ids.length);

    for (const pattern of BrowserAPIPatterns.TABLE) {
      expect(pattern.hooks).toContain('use');
      expect(pattern.written.length).toBeGreaterThan(0);
    }
  });

  test('silent in the package that ships the hooks; any other package, none, or one without a name is reported', () => {
    const countUnder = (manifest?: object) => {
      const results = LintFixture.batch({
        codes: [inHook("const q = window.matchMedia('print');")],
        directory: 'src/hooks',
        rules: { [NAME]: 'error' },
        isolated: true,
        project: manifest ? { 'package.json': JSON.stringify(manifest) } : {},
      });

      return (results[0]?.findings ?? []).length;
    };

    expect(countUnder({ name: BrowserAPIPatterns.PACKAGE })).toBe(0);
    expect(countUnder({ name: 'an-app' })).toBe(1);
    expect(countUnder({ private: true })).toBe(1);
    expect(countUnder()).toBe(1);
  });

  test('the React preset turns it on for .ts and .tsx source and off for tests; the base preset carries no hook row', () => {
    const code = inHook("const q = window.matchMedia('print');");

    const at = (opts: { file: string; preset: 'base' | 'react' }) => {
      const result = LintFixture.run({ files: { [opts.file]: code }, preset: opts.preset });

      return (result.findings[opts.file] ?? []).filter((finding) => {
        return finding.rule === NAME;
      }).length;
    };

    expect(at({ file: 'src/use-query.ts', preset: 'react' })).toBe(1);
    expect(at({ file: 'src/view.tsx', preset: 'react' })).toBe(1);
    expect(at({ file: 'src/__tests__/use-query.test.ts', preset: 'react' })).toBe(0);
    expect(at({ file: 'src/use-query.ts', preset: 'base' })).toBe(0);
  });
});
