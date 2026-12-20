import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FrameworkExports, NoShadowFrameworkTypeRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = NoShadowFrameworkTypeRule.NAME;

const roots: Array<string> = [];

afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const write = (opts: { root: string; path: string; content: string }) => {
  const file = join(opts.root, opts.path);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, opts.content);
};

interface IProjectOptions {
  name?: string;
  dependsOn?: string;
  umbrellaOnly?: boolean;
}

/**
 * The files of a project that depends on a fake `@venizia/fake-helpers`, installed under node_modules with a root entry that
 * re-exports the declarations of `types.d.ts` (`export *`) and a narrow `./common` entry for one of them.
 */
const projectFiles = (opts?: IProjectOptions): Record<string, string> => {
  const installed = join('node_modules', '@venizia', 'fake-helpers');
  const umbrella = join('node_modules', '@venizia', 'fake-umbrella');

  return {
    'package.json': JSON.stringify({
      name: opts?.name ?? 'app',
      dependencies: {
        [opts?.umbrellaOnly
          ? '@venizia/fake-umbrella'
          : (opts?.dependsOn ?? '@venizia/fake-helpers')]: '1.0.0',
      },
    }),
    [join(installed, 'package.json')]: JSON.stringify({
      name: '@venizia/fake-helpers',
      exports: {
        '.': { types: './dist/index.d.ts', default: './dist/index.js' },
        './common': { types: './dist/common.d.ts', default: './dist/common.js' },
      },
    }),
    [join(umbrella, 'package.json')]: JSON.stringify({
      name: '@venizia/fake-umbrella',
      exports: {
        '.': { types: './dist/index.d.ts' },
        './helpers': { types: './dist/helpers.d.ts' },
      },
    }),
    [join(umbrella, 'dist', 'index.d.ts')]:
      'export declare const umbrella: number;\nexport type TUmbrella = string;\n',
    [join(umbrella, 'dist', 'helpers.d.ts')]: "export type * from '@venizia/fake-helpers';\n",
    [join(installed, 'dist', 'index.d.ts')]:
      "export * from './types.js';\nexport { Runner } from './runner.js';\nexport * as Tools from './tools.js';\nexport declare const VERSION: string;\n",
    [join(installed, 'dist', 'types.d.ts')]:
      'export type TNullable<T> = T | undefined | null;\nexport interface IApplicationInfo { name: string }\nexport type T<X> = X;\nexport type TValueOrPromise<T> = T | Promise<T>;\nexport declare class Logger {}\nexport declare const HTTPStatus: { OK: 200 };\nexport declare enum Mode { A }\n',
    [join(installed, 'dist', 'common.d.ts')]: "export type { TNullable } from './types.js';\n",
    [join(installed, 'dist', 'runner.d.ts')]: 'export declare class Runner {}\n',
    [join(installed, 'dist', 'tools.d.ts')]: 'export declare const tool: number;\n',
  };
};

/** The project of `projectFiles` on disk, for the tests that read its names directly. */
const buildProject = (opts?: IProjectOptions) => {
  const root = mkdtempSync(join(tmpdir(), 'no-shadow-'));
  roots.push(root);

  const entries = Object.entries(projectFiles(opts));

  for (const [path, content] of entries) {
    write({ root, path, content });
  }

  return { root, filename: join(root, 'src', 'subject.ts') };
};

/** What `bun lint` finds for the rule in files of a fixture project. */
const lintFiles = (opts: {
  project?: Record<string, string>;
  files: Record<string, string>;
  options?: unknown;
}) => {
  const result = LintFixture.run({
    files: opts.files,
    project: opts.project ?? projectFiles(),
    rules: { [NAME]: opts.options ?? ['error'] },
    isolated: true,
  });

  return Object.values(result.findings)
    .flat()
    .filter((finding) => {
      return finding.rule === NAME;
    });
};

const lint = (opts: {
  project?: Record<string, string>;
  code: string;
  options?: unknown;
  file?: string;
}) => {
  return lintFiles({
    project: opts.project,
    files: { [opts.file ?? 'src/subject.ts']: opts.code },
    options: opts.options,
  });
};

describe('FrameworkExports', () => {
  test('reads the type names of the installed packages, following export * and naming the narrowest entry', () => {
    const { root } = buildProject();
    const names = FrameworkExports.of({ directory: join(root, 'src') });

    expect(names.get('TValueOrPromise')).toBe('@venizia/fake-helpers');
    expect(names.get('TNullable')).toBe('@venizia/fake-helpers/common');
    expect(names.get('IApplicationInfo')).toBe('@venizia/fake-helpers');
  });

  test('a class, a function, a const, an enum and a namespace are not type names', () => {
    const { root } = buildProject();
    const names = FrameworkExports.of({ directory: join(root, 'src') });

    for (const value of ['Runner', 'Tools', 'VERSION', 'Logger', 'HTTPStatus', 'Mode']) {
      expect(names.has(value)).toBe(false);
    }
  });

  test('a project that depends only on an umbrella package that re-exports a sibling still sees the sibling types', () => {
    const { root } = buildProject({ umbrellaOnly: true });
    const names = FrameworkExports.of({ directory: join(root, 'src') });

    expect(names.get('TValueOrPromise')).toBe('@venizia/fake-umbrella/helpers');
    expect(names.has('Runner')).toBe(false);
  });

  test("a package.json that does not parse, the project's or an installed package's, gives no names and no exception", () => {
    const broken = buildProject();
    writeFileSync(join(broken.root, 'package.json'), '{ not json');
    const installed = buildProject();
    writeFileSync(
      join(installed.root, 'node_modules', '@venizia', 'fake-helpers', 'package.json'),
      '{ not json',
    );

    expect(() => {
      return FrameworkExports.of({ directory: join(broken.root, 'src') });
    }).not.toThrow();
    expect(FrameworkExports.of({ directory: join(installed.root, 'src') }).size).toBe(0);
  });

  test('reads the names of real declaration files of ours: classes and consts are values, interfaces and aliases are types', () => {
    const root = mkdtempSync(join(tmpdir(), 'no-shadow-real-'));
    roots.push(root);
    const installed = join('node_modules', '@venizia', 'real-retry');
    write({
      root,
      path: 'package.json',
      content: JSON.stringify({ name: 'app', dependencies: { '@venizia/real-retry': '1.0.0' } }),
    });
    write({
      root,
      path: join(installed, 'package.json'),
      content: JSON.stringify({
        name: '@venizia/real-retry',
        exports: { '.': { types: './dist/index.d.ts' } },
      }),
    });

    for (const file of [
      'index.d.ts',
      'retry.d.ts',
      'common/index.d.ts',
      'common/constants.d.ts',
      'common/types.d.ts',
    ]) {
      write({
        root,
        path: join(installed, 'dist', file),
        content: readFileSync(
          join(__dirname, 'support', 'real-dts', 'retry', `${file}.txt`),
          'utf8',
        ),
      });
    }

    const names = FrameworkExports.of({ directory: join(root, 'src') });

    expect([...names.keys()].sort()).toEqual([
      'IRetryBackoffOptions',
      'IRetryContext',
      'TRetryBackoffStrategy',
      'TRetryJitterMode',
    ]);
    expect(names.get('IRetryContext')).toBe('@venizia/real-retry');
    expect(FrameworkExports.drainProblems()).toEqual([]);
  });

  test('an exported declaration is a local too: it can be renamed by an export clause and merged with an interface', () => {
    const root = mkdtempSync(join(tmpdir(), 'no-shadow-export-'));
    roots.push(root);
    const installed = join('node_modules', '@venizia', 'export-forms');
    write({
      root,
      path: 'package.json',
      content: JSON.stringify({ name: 'app', dependencies: { '@venizia/export-forms': '1.0.0' } }),
    });
    write({
      root,
      path: join(installed, 'package.json'),
      content: JSON.stringify({
        name: '@venizia/export-forms',
        exports: { '.': { types: './dist/index.d.ts' } },
      }),
    });
    write({
      root,
      path: join(installed, 'dist', 'index.d.ts'),
      content:
        'export interface IFoo {}\nexport { IFoo as IBar };\nexport declare class Merged {}\nexport interface Merged { a: number }\n',
    });

    const names = FrameworkExports.of({ directory: join(root, 'src') });

    expect(names.has('IFoo')).toBe(true);
    expect(names.has('IBar')).toBe(true);
    expect(names.has('Merged')).toBe(false);
  });

  test('a default export with a name is read like a named one', () => {
    const root = mkdtempSync(join(tmpdir(), 'no-shadow-default-'));
    roots.push(root);
    const installed = join('node_modules', '@venizia', 'default-forms');
    write({
      root,
      path: 'package.json',
      content: JSON.stringify({ name: 'app', dependencies: { '@venizia/default-forms': '1.0.0' } }),
    });
    write({
      root,
      path: join(installed, 'package.json'),
      content: JSON.stringify({
        name: '@venizia/default-forms',
        exports: { '.': { types: './dist/index.d.ts' } },
      }),
    });
    write({
      root,
      path: join(installed, 'dist', 'index.d.ts'),
      content:
        'export default interface IDefaulted {}\nexport default class Held {}\nexport interface Held { a: number }\n',
    });

    const names = FrameworkExports.of({ directory: join(root, 'src') });

    expect(names.has('IDefaulted')).toBe(true);
    expect(names.has('Held')).toBe(false);
  });

  test('a declaration file that does not parse is one problem for its package, handed out once, and the run goes on', () => {
    const root = mkdtempSync(join(tmpdir(), 'no-shadow-broken-'));
    roots.push(root);
    const installed = join('node_modules', '@venizia', 'broken-types');
    write({
      root,
      path: 'package.json',
      content: JSON.stringify({ name: 'app', dependencies: { '@venizia/broken-types': '1.0.0' } }),
    });
    write({
      root,
      path: join(installed, 'package.json'),
      content: JSON.stringify({
        name: '@venizia/broken-types',
        exports: { '.': { types: './dist/index.d.ts' } },
      }),
    });
    write({ root, path: join(installed, 'dist', 'index.d.ts'), content: 'export type = ;\n' });

    expect(FrameworkExports.of({ directory: join(root, 'src') }).size).toBe(0);

    const problems = FrameworkExports.drainProblems();

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('@venizia/broken-types');
    expect(problems[0]).toContain('index.d.ts');
    expect(FrameworkExports.drainProblems()).toEqual([]);
  });

  test('a project that depends on no @venizia package, or whose package is not installed, has no names', () => {
    const missing = buildProject({ dependsOn: '@venizia/not-installed' });

    expect(FrameworkExports.of({ directory: join(missing.root, 'src') }).size).toBe(0);
  });
});

describe('@venizia/no-shadow-framework-type', () => {
  test('an unreadable package is one finding for the package, not one per linted file', () => {
    const installed = join('node_modules', '@venizia', 'unreadable-types');
    const project = {
      'package.json': JSON.stringify({
        name: 'app',
        dependencies: { '@venizia/unreadable-types': '1.0.0' },
      }),
      [join(installed, 'package.json')]: JSON.stringify({
        name: '@venizia/unreadable-types',
        exports: { '.': { types: './dist/index.d.ts' } },
      }),
      [join(installed, 'dist', 'index.d.ts')]: 'export type = ;\n',
    };
    const code = 'export type TMine = string;\ninterface IMine { a: 1 }\n';
    const findings = lintFiles({ project, files: { 'src/first.ts': code, 'src/second.ts': code } });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('This rule cannot tell which types');
    expect(findings[0]?.message).toContain('@venizia/unreadable-types');
  });

  test('a type alias or interface with a framework name is reported with the module to import it from', () => {
    const findings = lint({
      code: 'export type TNullable<T> = T | null | undefined;\ninterface IApplicationInfo { id: string }\ntype TValueOrPromise<X> = X;\n',
    });

    expect(findings).toHaveLength(3);
    expect(findings[0]?.message).toContain(
      "import type { TNullable } from '@venizia/fake-helpers/common';",
    );
    expect(findings[1]?.message).toContain('IApplicationInfo');
  });

  test('a name the file imports, a short name, an unknown name and a value are not reported', () => {
    const imported = lint({
      code: "import type { TNullable } from '@venizia/fake-helpers/common';\nexport type TOther = TNullable<string>;\n",
    });
    const short = lint({ code: 'type T<X> = X;\ninterface Id { a: 1 }\n' });
    const unknown = lint({ code: 'type TMine = string;\ninterface IMine { a: 1 }\n' });
    const value = lint({ code: 'const TNullable = 1;\nexport class Runner2 {}\n' });

    expect(imported).toHaveLength(0);
    expect(short).toHaveLength(0);
    expect(unknown).toHaveLength(0);
    expect(value).toHaveLength(0);
  });

  test('a declaration inside declare module or declare global (an augmentation) is not reported', () => {
    const findings = lint({
      code: "declare module 'x' { interface IApplicationInfo { id: string } }\ndeclare global { type TNullable<T> = T }\n",
    });

    expect(findings).toHaveLength(0);
  });

  test('an interface or alias that shares a name with a framework class or const is not reported', () => {
    const findings = lint({
      code: "interface Logger { log(): void }\ntype HTTPStatus = 200 | 404;\ntype Mode = 'a';\n",
    });

    expect(findings).toHaveLength(0);
  });

  test('an interface that extends the framework type of the same name is not reported', () => {
    const extended = lint({
      code: "import type * as H from '@venizia/fake-helpers';\ninterface IApplicationInfo extends H.IApplicationInfo { id: string }\n",
    });
    const aliased = lint({
      code: "import type { IApplicationInfo as Base } from '@venizia/fake-helpers';\ninterface IApplicationInfo extends Base { id: string }\n",
    });

    expect(extended).toHaveLength(0);
    expect(aliased).toHaveLength(1);
  });

  test('a project that depends only on an umbrella package is told to import from it', () => {
    const findings = lint({
      project: projectFiles({ umbrellaOnly: true }),
      code: 'type TValueOrPromise<T> = T | Promise<T>;\n',
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('@venizia/fake-umbrella/helpers');
  });

  test('allow and minLength narrow it', () => {
    const code = 'type TNullable<T> = T;\ninterface IApplicationInfo { a: 1 }\n';

    expect(lint({ code, options: ['error', { allow: ['TNullable'] }] })).toHaveLength(1);
    expect(lint({ code, options: ['error', { minLength: 30 }] })).toHaveLength(0);
  });

  test('a package may declare what it exports itself, and a declaration file is skipped', () => {
    const own = lint({
      project: projectFiles({ name: '@venizia/fake-helpers' }),
      code: 'export type TNullable<T> = T | null;\n',
    });
    const declaration = lint({ code: 'export type TNullable<T> = T;\n', file: 'src/subject.d.ts' });

    expect(own).toHaveLength(0);
    expect(declaration).toHaveLength(0);
  });

  test('the presets turn it on as an error', () => {
    for (const preset of ['base', 'react'] as const) {
      const result = LintFixture.run({
        files: { 'src/subject.ts': 'export type TNullable<T> = T;\n' },
        project: projectFiles(),
        preset,
      });
      const finding = (result.findings['src/subject.ts'] ?? []).find((entry) => {
        return entry.rule === NAME;
      });

      expect(finding?.severity, preset).toBe('error');
    }
  });
});
