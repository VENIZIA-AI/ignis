import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { API, ModuleKind, ModuleResolutionKind } from 'typescript/async';
import {
  NoParentImportRule,
  NoShadowFrameworkTypeRule,
  PreferExecutionSleepRule,
  PreferTNullableRule,
} from '../linters/house';
import { NoRestrictedImportsRule } from '../linters/rules';
import { LintFixture } from './support/lint-fixture';

/** One house rule on its own, so a finding or a fix is that rule's and no other's: what `bun lint` finds and fixes in one file. */
const run = (opts: {
  name: string;
  code: string;
  options?: unknown;
  filename?: string;
  project?: Record<string, string>;
}) => {
  const { name, code, options, filename = 'src/subject.ts', project } = opts;
  const result = LintFixture.run({
    files: { [filename]: code },
    project,
    rules: { [name]: options ?? ['error'] },
    isolated: true,
    fix: true,
  });

  return { findings: result.findings[filename] ?? [], fixed: result.fixed[filename] ?? '' };
};

const compiler = new API({ cwd: process.cwd() });

afterAll(async () => {
  await compiler.close();
});

describe('@venizia/prefer-tnullable', () => {
  const NAME = PreferTNullableRule.NAME;

  test('X | null | undefined, in any order, becomes TNullable<X> and the import is added', () => {
    for (const union of [
      'string | null | undefined',
      'undefined | string | null',
      'null | undefined | string',
    ]) {
      const { findings, fixed } = run({ name: NAME, code: `export type TName = ${union};\n` });

      expect(findings).toHaveLength(1);
      expect(fixed).toBe(
        `import type { TNullable } from '@venizia/ignis-helpers/common';\nexport type TName = TNullable<string>;\n`,
      );
    }
  });

  test('the other members stay inside the generic, and the import goes after the last import', () => {
    const { fixed } = run({
      name: NAME,
      code: `import { a } from './a';\nimport { b } from './b';\nlet x: Array<string | number | null | undefined>;\n`,
    });

    expect(fixed).toBe(
      `import { a } from './a';\nimport { b } from './b';\nimport type { TNullable } from '@venizia/ignis-helpers/common';\nlet x: Array<TNullable<string | number>>;\n`,
    );
  });

  test('a file that already imports TNullable gets no second import', () => {
    const { fixed } = run({
      name: NAME,
      code: `import type { TNullable } from '../types';\nlet x: string | null | undefined;\n`,
    });

    expect(fixed).toContain(`let x: TNullable<string>;`);
    expect(fixed.match(/import/g)).toHaveLength(1);
  });

  test('a TNullable or interface the file declares itself is reported and never written toward', () => {
    for (const local of [
      `type TNullable<T> = T | null | undefined;`,
      `interface TNullable<T> { value: T }`,
    ]) {
      const code = `${local}\nlet x: string | null | undefined;\n`;
      const { findings, fixed } = run({ name: NAME, code });

      expect(
        findings.some((finding) => {
          return finding.line === 2;
        }),
      ).toBe(true);
      expect(fixed).toBe(code);
    }
  });

  test('a function, constructor or conditional member keeps its parentheses', () => {
    const cases: Array<[string, string]> = [
      [
        `let x: string | (() => void) | null | undefined;`,
        `let x: TNullable<string | (() => void)>;`,
      ],
      [`let x: (new () => B) | null | undefined;`, `let x: TNullable<(new () => B)>;`],
      [
        `let x: A | (T extends U ? X : Y) | null | undefined;`,
        `let x: TNullable<A | (T extends U ? X : Y)>;`,
      ],
      [`let x: null | A | undefined | B;`, `let x: TNullable<A | B>;`],
    ];

    const first = LintFixture.batch({
      codes: cases.map(([code]) => {
        return `export {};\n${code}\n`;
      }),
      rules: { [NAME]: ['error'] },
      isolated: true,
      fix: true,
    });

    for (let index = 0; index < cases.length; index += 1) {
      expect(first[index]?.fixed).toContain(cases[index]?.[1] ?? '');
    }

    // The fixed text parses: the fixture throws on a file that does not.
    expect(() => {
      return LintFixture.batch({
        codes: first.map((result) => {
          return result.fixed;
        }),
        rules: { [NAME]: ['error'] },
        isolated: true,
      });
    }).not.toThrow();
  });

  test('the import goes after a shebang and the directives, never before them', () => {
    const useClient = run({
      name: NAME,
      code: `'use client';\n\nexport let x: string | null | undefined;\n`,
    });
    const shebang = run({
      name: NAME,
      code: `#!/usr/bin/env bun\nexport let x: string | null | undefined;\n`,
    });

    expect(useClient.fixed.startsWith(`'use client';\n`)).toBe(true);
    expect(useClient.fixed).toContain(
      `import type { TNullable } from '@venizia/ignis-helpers/common';`,
    );
    expect(shebang.fixed.startsWith(`#!/usr/bin/env bun\n`)).toBe(true);
    expect(shebang.fixed).toContain(`import type { TNullable }`);
  });

  test('a script (no import or export) and a declaration file are reported and left alone', () => {
    const script = run({ name: NAME, code: `let x: string | null | undefined;\n` });
    const ambient = run({
      name: NAME,
      filename: 'src/globals.d.ts',
      code: `declare let x: string | null | undefined;\nexport {};\n`,
    });

    expect(script.findings).toHaveLength(1);
    expect(script.fixed).toBe(`let x: string | null | undefined;\n`);
    expect(ambient.findings).toHaveLength(1);
    expect(ambient.fixed).toBe(`declare let x: string | null | undefined;\nexport {};\n`);
  });

  test('a union with a comment is reported and left alone, so the comment is not lost', () => {
    const code = `export let x: string | /* kept */ null | undefined;\n`;
    const { findings, fixed } = run({ name: NAME, code });

    expect(findings).toHaveLength(1);
    expect(fixed).toBe(code);
  });

  test('the name joins an import the file already has from that module', () => {
    const typeList = run({
      name: NAME,
      code: `import type { TOther } from '@venizia/ignis-helpers/common';\nexport let x: string | null | undefined;\n`,
    });
    const valueList = run({
      name: NAME,
      code: `import { other } from '@venizia/ignis-helpers/common';\nexport let x: string | null | undefined;\n`,
    });
    const namespace = run({
      name: NAME,
      code: `import * as helpers from '@venizia/ignis-helpers/common';\nexport let x: string | null | undefined;\n`,
    });

    expect(typeList.fixed).toContain(
      `import type { TOther, TNullable } from '@venizia/ignis-helpers/common';`,
    );
    expect(typeList.fixed.match(/import/g)).toHaveLength(1);
    expect(valueList.fixed).toContain(
      `import { other, type TNullable } from '@venizia/ignis-helpers/common';`,
    );
    expect(namespace.fixed.match(/import/g)).toHaveLength(2);
  });

  test('an inserted import after a directive or a shebang is followed by a blank line', () => {
    const useClient = run({
      name: NAME,
      code: `'use client';\n\nexport let x: string | null | undefined;\n`,
    });
    const shebang = run({
      name: NAME,
      code: `#!/usr/bin/env bun\nexport let x: string | null | undefined;\n`,
    });
    const plain = run({ name: NAME, code: `export let x: string | null | undefined;\n` });

    expect(useClient.fixed).toContain(`@venizia/ignis-helpers/common';\n\nexport let x`);
    expect(shebang.fixed).toContain(`@venizia/ignis-helpers/common';\n\nexport let x`);
    expect(plain.fixed).toContain(`@venizia/ignis-helpers/common';\nexport let x`);
  });

  test('an import under an alias is reused: no second specifier, the alias is written', () => {
    const { fixed } = run({
      name: NAME,
      code: `import type { TNullable as Maybe } from '@venizia/ignis-helpers/common';\nexport let x: string | null | undefined;\n`,
    });

    expect(fixed).toContain(`export let x: Maybe<string>;`);
    expect(fixed.match(/TNullable/g)).toHaveLength(1);
  });

  test('the message names the configured source', () => {
    const { findings } = run({
      name: NAME,
      options: ['error', { source: '#src/types' }],
      code: `let a: string | null | undefined;`,
    });

    expect(findings[0]?.message).toContain(`import type { TNullable } from '#src/types';`);
  });

  test('only null, only undefined, and the definition of TNullable itself are left alone', () => {
    expect(run({ name: NAME, code: `let a: string | null;` }).findings).toHaveLength(0);
    expect(run({ name: NAME, code: `let a: string | undefined;` }).findings).toHaveLength(0);
    expect(
      run({ name: NAME, code: `export type TNullable<T> = T | undefined | null;` }).findings,
    ).toHaveLength(0);
  });

  test('source: null reports without a fix, and source names another module', () => {
    const noFix = run({
      name: NAME,
      options: ['error', { source: null }],
      code: `let a: string | null | undefined;`,
    });
    const other = run({
      name: NAME,
      options: ['error', { source: '#src/types' }],
      code: `export let a: string | null | undefined;\n`,
    });

    expect(noFix.findings).toHaveLength(1);
    expect(noFix.fixed).toBe(`let a: string | null | undefined;`);
    expect(other.fixed).toContain(`import type { TNullable } from '#src/types';`);
  });
});

describe('source: false, the toml spelling of null', () => {
  test('prefer-tnullable and prefer-execution-sleep report without a fix', () => {
    const nullable = run({
      name: PreferTNullableRule.NAME,
      options: ['error', { source: false }],
      code: `let a: string | null | undefined;`,
    });
    const sleep = run({
      name: PreferExecutionSleepRule.NAME,
      options: ['error', { source: false }],
      code: `await new Promise((resolve) => setTimeout(resolve, 10));`,
    });

    expect(nullable.findings).toHaveLength(1);
    expect(nullable.fixed).toBe(`let a: string | null | undefined;`);
    expect(sleep.findings).toHaveLength(1);
    expect(sleep.fixed).toBe(`await new Promise((resolve) => setTimeout(resolve, 10));`);
  });
});

describe('@venizia/prefer-execution-sleep', () => {
  const NAME = PreferExecutionSleepRule.NAME;
  const IMPORT = `import { Execution } from '@venizia/ignis-helpers/core';`;
  const UNITS = `import { DurationUnits } from '@venizia/ignis-helpers/common';`;

  const SLEEP = (delay: string) => {
    return `Execution.sleep({ duration: { value: ${delay}, unit: DurationUnits.MILLISECOND } })`;
  };

  test.each([
    [
      'an arrow with an expression body',
      `await new Promise((resolve) => setTimeout(resolve, 50));`,
    ],
    ['a block body', `await new Promise((r) => { setTimeout(r, 50); });`],
    ['a function expression', `await new Promise(function (r) { setTimeout(r, 50); });`],
    [
      'a block body that returns the timer',
      `await new Promise((r) => { return setTimeout(r, 50); });`,
    ],
    [
      'a function expression that returns the timer',
      `await new Promise(function (r) { return setTimeout(r, 50); });`,
    ],
  ])('%s is a sleep: reported and fixed', (_name, statement) => {
    const { findings, fixed } = run({
      name: NAME,
      code: `${UNITS}\nexport async function f() {\n  ${statement}\n}\n`,
    });

    expect(findings).toHaveLength(1);
    expect(fixed).toBe(
      `${UNITS}\n${IMPORT}\nexport async function f() {\n  await ${SLEEP('50')};\n}\n`,
    );
  });

  test('the delay is written as a millisecond duration, and the value joins an existing import', () => {
    const { fixed } = run({
      name: NAME,
      code: `${UNITS}\nimport { getError } from '@venizia/ignis-helpers/core';\nexport const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));\n`,
    });

    expect(fixed).toContain(SLEEP('ms'));
    expect(fixed).toContain(`import { getError, Execution } from '@venizia/ignis-helpers/core';`);
    expect(fixed.match(/import/g)).toHaveLength(2);
  });

  test('the message writes the import line, from the configured source', () => {
    const code = `export const p = new Promise((r) => setTimeout(r, 5));`;

    const messageOf = (opts: { source?: string }) => {
      return run({ name: NAME, options: ['error', opts], code }).findings[0]?.message;
    };

    expect(messageOf({})).toContain(`import { Execution } from '@venizia/ignis-helpers/core';`);
    expect(messageOf({ source: '#src/utilities' })).toContain(
      `import { Execution } from '#src/utilities';`,
    );
  });

  test('an aliased Execution import is reused', () => {
    const { fixed } = run({
      name: NAME,
      code: `${UNITS}\nimport { Execution as Timing } from '@venizia/ignis-helpers/core';\nexport const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));\n`,
    });

    expect(fixed).toContain(SLEEP('ms').replace('Execution', 'Timing'));
    expect(fixed.match(/Execution/g)).toHaveLength(1);
  });

  test.each([
    ['another module', `import { Execution } from './jobs';`],
    ['a default import', `import Execution from './jobs';`],
    ['a class of the file', `class Execution {}`],
  ])('an Execution from %s is not used: reported, not fixed', (_name, taken) => {
    const code = `${taken}\nexport const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));\n`;
    const { findings, fixed } = run({ name: NAME, code });

    expect(findings).toHaveLength(1);
    expect(fixed).toBe(code);
  });

  test('an Execution imported from the helpers root is reused', () => {
    const { fixed } = run({
      name: NAME,
      code: `import { Execution, DurationUnits } from '@venizia/ignis-helpers';\nexport const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));\n`,
    });

    expect(fixed).toContain(SLEEP('ms'));
    expect(fixed.match(/import/g)).toHaveLength(1);
  });

  test('a type-only import is not used as a value: a value import is added beside it', () => {
    const { fixed } = run({
      name: NAME,
      code: `${UNITS}\nimport type { Execution as P } from '@venizia/ignis-helpers/core';\nexport const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));\n`,
    });

    expect(fixed).toContain(SLEEP('ms'));
    expect(fixed).toContain(`import { Execution } from '@venizia/ignis-helpers/core';`);

    const clash = run({
      name: NAME,
      code: `import type { Execution } from '@venizia/ignis-helpers/core';\nexport const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));\n`,
    });

    expect(clash.findings).toHaveLength(1);
    expect(clash.fixed).toContain('new Promise');
  });

  test('the delay expression is kept as written', () => {
    const { fixed } = run({
      name: NAME,
      code: `${UNITS}\nexport const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms * 2));\n`,
    });

    expect(fixed).toContain(SLEEP('ms * 2'));
  });

  test('without DurationUnits imported as a value the sleep is reported, not fixed', () => {
    const code = `export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));\n`;
    const { findings, fixed } = run({ name: NAME, code });

    expect(findings).toHaveLength(1);
    expect(fixed).toBe(code);
  });

  test('a callback that does more, or a timer that resolves with a value, is not a sleep', () => {
    expect(
      run({ name: NAME, code: `new Promise((resolve) => { log(); setTimeout(resolve, 1); });` })
        .findings,
    ).toHaveLength(0);
    expect(
      run({ name: NAME, code: `new Promise((resolve) => setTimeout(() => resolve(1), 1));` })
        .findings,
    ).toHaveLength(0);
    expect(
      run({ name: NAME, code: `new Promise((resolve, reject) => setTimeout(resolve, 1));` })
        .findings,
    ).toHaveLength(0);
    expect(
      run({ name: NAME, code: `new Promise((resolve) => setTimeout(other, 1));` }).findings,
    ).toHaveLength(0);
  });

  test('a setTimeout the file binds itself, and a comma-expression delay, are not a sleep', () => {
    expect(
      run({
        name: NAME,
        code: `export const f = (setTimeout: (r: () => void, n: number) => void) => new Promise((r) => setTimeout(r, 5));`,
      }).findings,
    ).toHaveLength(0);
    expect(
      run({
        name: NAME,
        code: `import { setTimeout } from 'node:timers';\nexport const p = new Promise((r) => setTimeout(r, 5));`,
      }).findings,
    ).toHaveLength(0);
    expect(
      run({ name: NAME, code: `export const p = new Promise((r) => setTimeout(r, (a(), 5)));` })
        .findings,
    ).toHaveLength(0);
    expect(
      run({ name: NAME, code: `export const p = new Promise((r) => setTimeout(r, 5));` }).findings,
    ).toHaveLength(1);
  });

  test('the presets turn it on for source and off for tests', () => {
    const code = 'new Promise((resolve) => setTimeout(resolve, 1));\n';
    const source = 'src/a.ts';
    const testFile = 'src/__tests__/a.test.ts';

    for (const preset of ['base', 'react'] as const) {
      const result = LintFixture.run({ files: { [source]: code, [testFile]: code }, preset });

      const countOf = (file: string) => {
        return (result.findings[file] ?? []).filter((finding) => {
          return finding.rule === NAME;
        }).length;
      };

      expect(countOf(source), preset).toBe(1);
      expect(countOf(testFile), preset).toBe(0);
    }
  });
});

describe('@venizia/no-parent-import', () => {
  const NAME = NoParentImportRule.NAME;
  const roots: Array<string> = [];
  const FILE = 'src/a/b/file.ts';

  afterAll(() => {
    for (const root of roots) {
      rmSync(root, { recursive: true, force: true });
    }
  });

  /** The files of a package with (or without) the `#src/*` map, and the path of a file in `src/a/b`. */
  const buildPackage = (opts: { imports?: Record<string, string> }) => {
    return {
      project: { 'package.json': JSON.stringify({ name: 'p', imports: opts.imports }) },
      filename: FILE,
    };
  };

  test('a parent import is reported as a warning, a same-folder one is not', () => {
    const { findings } = run({
      name: NAME,
      options: ['warn'],
      code: `import { a } from '../x';\nimport { b } from './y';\nexport * from '../../z';\nexport { c } from '../w';\n`,
    });

    expect(findings).toHaveLength(3);
    expect(
      findings.every((finding) => {
        return finding.severity === 'warning';
      }),
    ).toBe(true);
  });

  test('with a #src map the import is rewritten from the map, for import and export forms', () => {
    const { fixed } = run({
      name: NAME,
      options: ['warn'],
      ...buildPackage({ imports: { '#src/*': './src/*.js' } }),
      code: `import { a } from '../x';\nimport type { T } from '../../t/u';\nexport * from '../../z';\n`,
    });

    expect(fixed).toBe(
      `import { a } from '#src/a/x';\nimport type { T } from '#src/t/u';\nexport * from '#src/z';\n`,
    );
  });

  /** A package whose files exist, so that every fixed import can be resolved the way a compiler and Bun resolve it. */
  const resolvable = (opts: { imports: Record<string, string> }) => {
    const { project, filename } = buildPackage({ imports: opts.imports });
    const files: Record<string, string> = {
      ...project,
      'src/x.ts': 'export const value = 1;\n',
      'src/folder/index.ts': 'export const value = 1;\n',
      'src/data.json': '{"a":1}\n',
      'src/a/b/file.ts': 'export {};\n',
      'src/x.tsx': 'export const view = 1;\n',
      'tsconfig.json': JSON.stringify({
        compilerOptions: { module: 'esnext', moduleResolution: 'bundler', resolveJsonModule: true },
      }),
    };
    const cwd = mkdtempSync(join(tmpdir(), 'no-parent-import-'));

    roots.push(cwd);

    const entries = Object.entries(files);

    for (const [path, content] of entries) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), content);
    }

    /** Whether TypeScript (bundler resolution) and Bun both find `specifier` from the linted file. */
    const resolves = async (specifier: string): Promise<boolean> => {
      const resolver = await compiler.createModuleResolver({
        module: ModuleKind.ESNext,
        moduleResolution: ModuleResolutionKind.Bundler,
        resolveJsonModule: true,
      });
      const { resolvedModule } = await resolver.resolveModuleName(
        specifier,
        dirname(join(cwd, filename)),
      );

      await resolver.dispose();

      let bun = true;

      try {
        Bun.resolveSync(specifier, join(cwd, 'src', 'a', 'b'));
        // eslint-disable-next-line @venizia/no-silent-catch -- the failure is the answer being asked for
      } catch {
        bun = false;
      }

      return resolvedModule !== undefined && bun;
    };

    const fix = (code: string) => {
      return run({ name: NAME, options: ['warn'], filename, project: files, code });
    };

    return { fix, resolves };
  };

  test.each([
    ['an extensionless file', `import { a } from '../../x';\n`, `'#src/x'`],
    ['a written .js extension is dropped', `import { a } from '../../x.js';\n`, `'#src/x'`],
    ['a written .ts extension is dropped', `import { a } from '../../x.ts';\n`, `'#src/x'`],
    ['a written .tsx extension is dropped', `import { a } from '../../x.tsx';\n`, `'#src/x'`],
    ['a folder gets /index', `import { a } from '../../folder';\n`, `'#src/folder/index'`],
    [
      'a written folder index.js is dropped to index',
      `import { a } from '../../folder/index.js';\n`,
      `'#src/folder/index'`,
    ],
  ])('with the preset map, %s resolves in TypeScript and Bun', async (_name, code, expected) => {
    const { fix, resolves } = resolvable({ imports: { '#src/*': './src/*.js' } });
    const { fixed } = fix(code);

    expect(fixed).toContain(expected);
    const found = await resolves(expected.slice(1, -1));

    expect(found).toBe(true);
  });

  test('a .json import is fixed only where the map has a #src/*.json key', async () => {
    const keyed = resolvable({
      imports: { '#src/*.json': './src/*.json', '#src/*': './src/*.js' },
    });
    const unkeyed = resolvable({ imports: { '#src/*': './src/*.js' } });
    const code = `import data from '../../data.json';\n`;

    expect(keyed.fix(code).fixed).toContain(`'#src/data.json'`);
    const found = await keyed.resolves('#src/data.json');

    expect(found).toBe(true);
    expect(unkeyed.fix(code).fixed).toBe(code);
  });

  test('with a bare ./src/* map the extension stays, and an extensionless import is reported and left alone', () => {
    const bare = resolvable({ imports: { '#src/*': './src/*' } });
    const withExtension = bare.fix(`import { a } from '../../x.ts';\n`).fixed;
    const extensionless = `import { a } from '../../x';\n`;
    const folder = `import { a } from '../../folder';\n`;

    expect(withExtension).toContain(`'#src/x.ts'`);
    expect(bare.fix(extensionless).fixed).toBe(extensionless);
    expect(bare.fix(folder).fixed).toBe(folder);
  });

  test("the preset's './src/*.js' target is a map too", () => {
    const { fixed } = run({
      name: NAME,
      options: ['warn'],
      ...buildPackage({ imports: { '#src/*': './src/*.js' } }),
      code: `import { a } from '../x';\n`,
    });

    expect(fixed).toBe(`import { a } from '#src/a/x';\n`);
  });

  test('a folder target gets /index unless the tsconfig paths resolve folders; a file target never does', () => {
    const sources = {
      'src/folder/index.ts': 'export {};\n',
      'src/leaf.ts': 'export {};\n',
    };
    const plain = buildPackage({ imports: { '#src/*': './src/*.js' } });
    const withPaths = buildPackage({ imports: { '#src/*': './src/*.js' } });
    const tsconfig = JSON.stringify({
      compilerOptions: { paths: { '#src/*': ['./src/*', './src/*/index'] } },
    });
    const code = `import { a } from '../../folder';\nimport { b } from '../../leaf';\n`;

    const folderOnly = (opts: { project: Record<string, string>; filename: string }) => {
      return run({ name: NAME, options: ['warn'], ...opts, code }).fixed;
    };

    expect(folderOnly({ ...plain, project: { ...plain.project, ...sources } })).toBe(
      `import { a } from '#src/folder/index';\nimport { b } from '#src/leaf';\n`,
    );
    expect(
      folderOnly({
        ...withPaths,
        project: { ...withPaths.project, ...sources, 'tsconfig.json': tsconfig },
      }),
    ).toBe(`import { a } from '#src/folder';\nimport { b } from '#src/leaf';\n`);
  });

  test('without the map, or when the import leaves the mapped folder, it is reported and left alone', () => {
    const unmapped = buildPackage({});
    const mapped = buildPackage({ imports: { '#src/*': './src/*.js' } });
    const code = `import { a } from '../x';\n`;
    const leaving = `import { a } from '../../../../x';\n`;
    const inUnmapped = run({ name: NAME, options: ['warn'], ...unmapped, code });
    const inMapped = run({ name: NAME, options: ['warn'], ...mapped, code: leaving });

    expect(inUnmapped.findings).toHaveLength(1);
    expect(inUnmapped.fixed).toBe(code);
    expect(inMapped.findings).toHaveLength(1);
    expect(inMapped.fixed).toBe(leaving);
  });

  test('a dynamic import is reported without a fix, and a package.json that does not parse never stops the run', () => {
    const mapped = buildPackage({ imports: { '#src/*': './src/*.js' } });
    const dynamic = run({
      name: NAME,
      options: ['warn'],
      ...mapped,
      code: `export const load = () => import('../x');\n`,
    });

    expect(dynamic.findings).toHaveLength(1);
    expect(dynamic.fixed).toBe(`export const load = () => import('../x');\n`);

    const code = `import { a } from '../x';\n`;
    const result = run({
      name: NAME,
      options: ['warn'],
      filename: FILE,
      project: { 'package.json': '{ not json' },
      code,
    });

    expect(result.findings).toHaveLength(1);
    expect(result.fixed).toBe(code);
  });

  test('off in both presets; one config line turns it on', () => {
    const code = "import { a } from '../x';\n";

    const findingsOf = (opts: {
      file: string;
      preset: 'base' | 'react';
      rules?: Record<string, unknown>;
    }) => {
      const result = LintFixture.run({
        files: { [opts.file]: code },
        rules: opts.rules,
        preset: opts.preset,
      });

      return (result.findings[opts.file] ?? []).filter((finding) => {
        return finding.rule === NAME;
      });
    };

    expect(findingsOf({ file: 'src/b/a.ts', preset: 'base' })).toHaveLength(0);
    expect(findingsOf({ file: 'src/b/a.tsx', preset: 'react' })).toHaveLength(0);
    expect(
      findingsOf({ file: 'src/b/a.ts', preset: 'base', rules: { [NAME]: 'warn' } }).map(
        (finding) => {
          return finding.severity;
        },
      ),
    ).toEqual(['warning']);
  });
});

describe('rule builders pass every option their rule has', () => {
  test('NoRestrictedImportsRule.build keeps the lodash ban beside extra paths and patterns', () => {
    const [severity, options] = NoRestrictedImportsRule.build({
      extraPaths: [{ name: 'fs', message: 'no fs' }],
      extraPatterns: [{ group: ['node:*'], message: 'no node' }],
    });

    expect(severity).toBe('error');
    expect(
      options.paths.map((entry) => {
        return entry.name;
      }),
    ).toEqual(['lodash', 'fs']);
    expect(options.patterns).toEqual([{ group: ['node:*'], message: 'no node' }]);
    expect(NoRestrictedImportsRule.build()[1]).toEqual({
      paths: [...NoRestrictedImportsRule.PATHS],
    });
  });

  test('NoShadowFrameworkTypeRule.build passes allow and minLength', () => {
    expect(NoShadowFrameworkTypeRule.build({ allow: ['IdType'], minLength: 6 })).toEqual([
      'error',
      { allow: ['IdType'], minLength: 6 },
    ]);
    expect(NoShadowFrameworkTypeRule.build()).toEqual(['error']);
  });
});
