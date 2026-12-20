import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import type { IFrameworkAPIPattern } from '../linters/house';
import { FrameworkAPIPatterns, PreferFrameworkAPIRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = PreferFrameworkAPIRule.NAME;

/** A package folder whose manifest has this name and these dependencies. */
const project = (opts: { name?: string; dependencies?: string[] }) => {
  const dependencies = Object.fromEntries(
    (opts.dependencies ?? []).map((entry) => {
      return [entry, '1'];
    }),
  );

  return { 'package.json': JSON.stringify({ name: opts.name ?? 'app', dependencies }) };
};

const IGNIS = project({ dependencies: ['@venizia/ignis'] });

const ARDOR = project({ dependencies: ['@venizia/ardor-react'] });

const BARE = project({});

interface ILintOptions {
  project?: Record<string, string>;
  entry?: unknown;
  hooks?: boolean;
  ignore?: string[];
  extra?: IFrameworkAPIPattern[];
  /** The path of the one file, for a rule that reads it; the snippets of a list go to `src/case-N.ts`. */
  file?: string;
}

/** The messages of the rule for each snippet, in the order of the snippets, in one lint run. */
const lintMany = (codes: string[], opts: ILintOptions = {}) => {
  const { project: files = IGNIS, entry, file, ...options } = opts;
  const paths = codes.map((_code, index) => {
    return file ?? `src/case-${index}.ts`;
  });
  const result = LintFixture.run({
    files: Object.fromEntries(
      paths.map((path, index) => {
        return [path, codes[index] ?? ''];
      }),
    ),
    project: files,
    rules: { [NAME]: entry ?? PreferFrameworkAPIRule.build(options) },
    isolated: true,
  });

  return paths.map((path) => {
    return (result.findings[path] ?? [])
      .filter((finding) => {
        return finding.rule === NAME;
      })
      .map((finding) => {
        return finding.message;
      });
  });
};

const lint = (code: string, opts: ILintOptions = {}) => {
  return lintMany([code], opts)[0] ?? [];
};

/** Each snippet with its messages, for a loop of expectations. */
const each = (codes: string[], opts: ILintOptions = {}) => {
  const results = lintMany(codes, opts);

  return codes.map((code, index) => {
    return { code, messages: results[index] ?? [] };
  });
};

describe('@venizia/prefer-framework-api, rows outside React', () => {
  const CONVERSION_MESSAGE =
    "Convert and default inside the read, not around it: `AppEnvs.get(key, { defaultValue: 'localhost' })`, or for a number `AppEnvs.get(key, { transform: (raw) => Parser.toNumber({ input: raw }), defaultValue: 3000 })` (the defaults are examples). A blank value answers the default, and `Parser.toNumber` throws for a text that is not a number: `import { Parser } from '@venizia/ignis-helpers/core';`";

  test('a conversion or a literal fallback around an env read names the transform form', () => {
    const results = each([
      "const a = Number(AppEnvs.get('APP_ENV_A'));",
      "const a = Number(AppEnvs.get('APP_ENV_A') ?? 3000);",
      "const a = Number.parseInt(AppEnvs.getRequired('APP_ENV_A'), 10);",
      "const a = parseInt(applicationEnvironment.get('APP_ENV_A') || '3000', 10);",
      "const a = ParseUtility.toNumber({ input: AppEnvs.get('APP_ENV_A') }) ?? 5_000;",
      "const a = Parser.toInteger({ input: AppEnvs.get('APP_ENV_A') ?? 3 });",
      "const a = AppEnvs.get('APP_ENV_A') ?? 'localhost';",
      "const a = AppEnvs.get<string>('APP_ENV_A') ?? '';",
    ]);

    for (const { code, messages } of results) {
      expect({ code, messages }).toEqual({ code, messages: [CONVERSION_MESSAGE] });
    }
  });

  test('a read that converts inside, or falls back to something computed, passes', () => {
    const results = each([
      "const a = AppEnvs.get('APP_ENV_A', { transform: (raw) => Parser.toNumber({ input: raw }), defaultValue: 1 });",
      "const a = AppEnvs.get('APP_ENV_A', { defaultValue: 'localhost' });",
      "const a = AppEnvs.get('APP_ENV_A') ?? AppEnvs.get('APP_ENV_B');",
      "const a = AppEnvs.get('APP_ENV_A') ?? buildDefault();",
      "const a = Parser.blankToUndefined({ input: AppEnvs.get('APP_ENV_A') });",
      "const a = Number(cache.get('a') ?? 1);",
      "const a = format(AppEnvs.get('APP_ENV_A'));",
    ]);

    for (const { code, messages } of results) {
      expect({ code, messages }).toEqual({ code, messages: [] });
    }
  });

  test('instanceof ApplicationError names ApplicationError.isApplicationError', () => {
    expect(lint('const is = error instanceof ApplicationError;')).toEqual([
      "Use `ApplicationError.isApplicationError(error)`, not `instanceof ApplicationError`, which fails across two installed copies: `import { ApplicationError } from '@venizia/ignis-helpers/core';`",
    ]);
  });

  test('an env value compared with a boolean word names Parser.toBoolean', () => {
    const message =
      "Read a boolean setting with `AppEnvs.get(key, { transform: (raw) => (raw === undefined ? undefined : Parser.toBoolean({ input: raw, name: key })), defaultValue: false })` (`defaultValue` is what the old code answered for an unset key: `false` for `=== 'true'`, `true` for `!== 'false'`), not a comparison with `'true'` or `'false'`: `import { Parser } from '@venizia/ignis-helpers/core';`";
    const reported = each([
      "const a = AppEnvs.get('APP_ENV_A') === 'true';",
      "const a = AppEnvs.get('APP_ENV_A') !== 'false';",
      "const a = 'true' == applicationEnvironment.get('APP_ENV_A');",
      "const a = AppEnvs.get<string>('APP_ENV_A') != 'false';",
    ]);
    const passed = each([
      "const a = AppEnvs.get('APP_ENV_A') === 'yearly';",
      "const a = map.get('APP_ENV_A') === 'true';",
      "const a = AppEnvs.get('APP_ENV_A') === undefined;",
      "const a = Parser.toBoolean({ input: AppEnvs.get('APP_ENV_A') });",
      "const a = AppEnvs.get('APP_ENV_A', { transform: (raw) => (raw === undefined ? undefined : Parser.toBoolean({ input: raw, name: 'APP_ENV_A' })), defaultValue: false });",
    ]);

    for (const { messages } of reported) {
      expect(messages).toEqual([message]);
    }

    for (const { messages } of passed) {
      expect(messages).toEqual([]);
    }
  });

  test('an APP_ENV_ read of process.env is reported', () => {
    const results = each([
      'const a = process.env.APP_ENV_PORT;',
      "const a = process.env['APP_ENV_PORT'];",
      'const a = process.env.APP_ENV_PORT ?? 3000;',
    ]);

    for (const { messages } of results) {
      expect(messages).toEqual([
        "Read an `APP_ENV_` name with `AppEnvs.get(key)`, not `process.env`: `import { AppEnvs } from '@venizia/ignis-helpers';`",
      ]);
    }
  });

  test('a read on the right of an assignment is still reported', () => {
    expect(lint('process.env.APP_ENV_A = process.env.APP_ENV_B;')).toHaveLength(1);
  });

  test('a member written by destructuring is still reported', () => {
    expect(lint('[process.env.APP_ENV_A] = values;')).toHaveLength(1);
  });

  test('web storage is reported on a member of it', () => {
    const results = each(
      [
        "localStorage.getItem('a');",
        "window.localStorage.setItem('a', 'b');",
        "const a = sessionStorage['a'];",
        "globalThis.sessionStorage.removeItem('a');",
      ],
      { project: ARDOR },
    );

    for (const { messages } of results) {
      expect(messages).toEqual([
        "Use `BrowserStorage` (or the `useStoredState` hook), not `localStorage` / `sessionStorage`: it never throws: `import { BrowserStorage } from '@venizia/ardor-kernel';`",
      ]);
    }
  });

  test('a localhost URL used as a fallback is reported', () => {
    const results = each(
      [
        "const a = url ?? 'http://localhost:3000/x';",
        "const a = url || 'https://127.0.0.1';",
        "function f(url = 'http://localhost') { return url; }",
        "const a = { fallback: 'http://localhost:3001/#/x' };",
        "const a = { defaultValue: 'http://127.0.0.1:54321' };",
        'const a = url ?? `http://localhost:${port}`;',
        "options.url ??= 'http://localhost:3000';",
        "url ||= 'http://127.0.0.1';",
      ],
      { project: BARE },
    );

    for (const { messages } of results) {
      expect(messages).toEqual([
        "Require the value instead, a `localhost` URL as a fallback is used wherever the setting is missing: `AppEnvs.getRequired(key)` (`import { AppEnvs } from '@venizia/ignis-helpers';`) or `RuntimeConfig.getRequired({ key })` (`import { RuntimeConfig } from '@venizia/ardor-kernel';`).",
      ]);
    }
  });

  const SILENT: [name: string, code: string][] = [
    ['another class', 'const is = error instanceof TypeError;'],
    ['process.argv', 'const a = process.argv;'],
    ['a name without the prefix', 'const a = process.env.PORT;'],
    ['the whole of process.env', 'const a = { ...process.env };'],
    ['a name held in a variable', 'const a = process.env[APP_ENV_PORT];'],
    ['an env of its own', 'const a = config.env.APP_ENV_PORT;'],
    ['a process of its own', 'function f(process) { return process.env.APP_ENV_PORT; }'],
    ['an assignment to a name', "process.env.APP_ENV_PORT = '1';"],
    ['a default written to a name', "process.env.APP_ENV_PORT ??= '1';"],
    ['a delete of a name', 'delete process.env.APP_ENV_PORT;'],
    ['a plain assignment of a localhost URL', "url = 'http://localhost:3000';"],
    ['a storage of its own', 'function f(localStorage) { return localStorage.getItem(1); }'],
    ['a storage guard', "const a = typeof localStorage === 'undefined';"],
    ['a localhost URL that is not a fallback', "const a = 'http://localhost:3000';"],
    ['a fallback after &&', "const a = isLocal && 'http://localhost:3000';"],
    ['a bare localhost host name', "const host = name ?? 'localhost';"],
    ['a host that only starts so', "const a = url ?? 'http://localhost.example.com';"],
    ['a later part of a template', 'const a = url ?? `${base}http://localhost`;'],
  ];
  const silentCodes = SILENT.map(([, code]) => {
    return code;
  });
  const silentIgnis = lintMany(silentCodes);
  const silentArdor = lintMany(silentCodes, { project: ARDOR });

  test.each(
    SILENT.map(([name], index) => {
      return [name, index] as const;
    }),
  )('says nothing on %s', (_name, index) => {
    expect([...(silentIgnis[index] ?? []), ...(silentArdor[index] ?? [])]).toEqual([]);
  });

  const proxy = "const a = { target: url ?? 'http://localhost:3000' };";

  test.each([
    'vite.config.ts',
    'vite.config.mjs',
    'packages/web/vite.config.mts',
    '.configs/builders/dev-server.ts',
    'packages/web/.configs/builders/vite/proxy.ts',
  ])('a localhost fallback in %s, a dev tool configuration, is left alone', (file) => {
    expect(lint(proxy, { project: BARE, file })).toEqual([]);
  });

  test.each([
    'src/vite.config.helper.ts',
    'src/configs/builders/proxy.ts',
    '.configs/lints/eslint.config.mjs',
    'src/my-vite.config.ts',
  ])('a localhost fallback in %s is still reported', (file) => {
    expect(lint(proxy, { project: BARE, file })).toHaveLength(1);
  });

  test('a dev tool configuration still gets the other rows', () => {
    const code = 'const a = process.env.APP_ENV_PORT;';

    expect(lint(code, { file: 'vite.config.ts' })).toHaveLength(1);
  });

  test('an extra row that lacks the field of its type is refused', () => {
    for (const match of [{ type: 'literal' }, { type: 'member' }, { type: 'selector' }]) {
      const row = { id: 'broken', message: 'Broken.', match };

      expect(() => {
        return lint("const a = 'text';", { entry: ['error', { extra: [row] }] });
      }).toThrow();
    }
  });

  test('a row of a framework is silent in a project that does not depend on it', () => {
    const code =
      "const a = process.env.APP_ENV_PORT; const b = error instanceof ApplicationError; localStorage.getItem('a');";

    expect(lint(code, { project: BARE })).toEqual([]);
    expect(lint(code, { project: IGNIS })).toHaveLength(2);
    expect(lint(code, { project: ARDOR })).toHaveLength(1);
  });

  test('the package that owns the API is not reported', () => {
    const owner = project({
      name: '@venizia/ignis-helpers',
      dependencies: ['@venizia/ignis-inversion'],
    });

    expect(lint('const a = process.env.APP_ENV_PORT;', { project: owner })).toEqual([]);
    expect(lint('const a = error instanceof ApplicationError;', { project: owner })).toHaveLength(
      1,
    );
  });

  test('hooks: false leaves the hook rows out and keeps these', () => {
    const code = 'export const useA = () => window.innerWidth + process.env.APP_ENV_A;';

    expect(lint(code)).toHaveLength(2);
    expect(lint(code, { hooks: false })).toHaveLength(1);
  });

  test('ignis-inversion, which writes ApplicationError.isApplicationError, is not reported for instanceof', () => {
    const inversion = project({
      name: '@venizia/ignis-inversion',
      dependencies: ['@venizia/ignis-helpers'],
    });

    expect(lint('const a = error instanceof ApplicationError;', { project: inversion })).toEqual(
      [],
    );
    expect(lint('const a = process.env.APP_ENV_PORT;', { project: inversion })).toHaveLength(1);
  });

  test('ignore takes the id of a row', () => {
    expect(lint('const a = process.env.APP_ENV_PORT;', { ignore: ['process-env'] })).toEqual([]);
  });

  const extra: IFrameworkAPIPattern[] = [
    { id: 'no-pad', match: { type: 'import', sources: ['left-pad'] }, message: 'Use `padStart`.' },
    { id: 'no-with', match: { type: 'selector', selector: 'WithStatement' }, message: 'No with.' },
    {
      id: 'members',
      match: { type: 'selector', selector: 'MemberExpression[property.name="legacy"]' },
      message: 'Old.',
    },
  ];

  test('extra adds an import row: static, dynamic, not a type', () => {
    const [staticImport, dynamicImport, typeImport, inlineType, other] = lintMany(
      [
        "import pad from 'left-pad';",
        "const pad = import('left-pad');",
        "import type { Pad } from 'left-pad';",
        "import { type Pad } from 'left-pad';",
        "import pad from 'right-pad';",
      ],
      { extra },
    );

    expect(staticImport).toEqual(['Use `padStart`.']);
    expect(dynamicImport).toEqual(['Use `padStart`.']);
    expect(typeImport).toEqual([]);
    expect(inlineType).toEqual([]);
    expect(other).toEqual([]);
  });

  test('extra adds a selector row, next to a visitor of the same node', () => {
    const [legacy, env] = lintMany(
      ['const a = thing.legacy;', 'const a = process.env.APP_ENV_PORT;'],
      { extra },
    );

    expect(legacy).toEqual(['Old.']);
    expect(env).toHaveLength(1);
  });

  test('the presets turn the rule on, and off in tests', () => {
    const code = 'const a = process.env.APP_ENV_PORT;\n';

    for (const preset of ['base', 'react'] as const) {
      const result = LintFixture.run({
        files: { 'src/a.ts': code, 'src/__tests__/a.test.ts': code },
        project: IGNIS,
        preset,
      });

      const levelsOf = (file: string) => {
        return (result.findings[file] ?? [])
          .filter((finding) => {
            return finding.rule === NAME;
          })
          .map((finding) => {
            return finding.severity;
          });
      };

      expect(levelsOf('src/a.ts'), preset).toEqual(['error']);
      expect(levelsOf('src/__tests__/a.test.ts'), preset).toEqual([]);
    }
  });
});

describe('@venizia/prefer-framework-api, the reuse rows', () => {
  const HELPERS = project({
    name: '@venizia/ignis-helpers',
    dependencies: ['@venizia/ignis-inversion'],
  });
  const ROWS = [
    {
      name: 'a Promise.race against a timer',
      hit: 'await Promise.race([work(), new Promise((_, reject) => setTimeout(reject, 5))]);',
      pass: 'await Promise.race([work(), aborted.promise]);',
      message: 'Use `Execution.withTimeout({ call, timeout })`',
    },
    {
      name: 'a Promise.race against a timer built with a block body',
      hit: 'await Promise.race([work(), new Promise((_, reject) => { setTimeout(reject, 5); })]);',
      pass: 'await Promise.race([work(), aborted.promise]);',
      message: 'Use `Execution.withTimeout({ call, timeout })`',
    },
    {
      name: 'parseInt without a radix',
      hit: 'const a = parseInt(text);',
      pass: 'const a = parseInt(hex, 16);',
      message: 'Use `Parser.toNumber({ input })`',
    },
    {
      name: 'Number.parseFloat',
      hit: 'const a = Number.parseFloat(text);',
      pass: 'const a = Parser.toNumber({ input: text });',
      message: 'Use `Parser.toNumber({ input })`',
    },
    {
      name: 'parseInt with radix 10',
      hit: 'const a = Number.parseInt(text, 10);',
      pass: 'const a = Number.parseInt(octal, 8);',
      message: 'Use `Parser.toNumber({ input })`',
    },
    {
      name: 'fetch',
      hit: "const response = await fetch('https://example.com');",
      pass: "const response = await client.fetch('https://example.com');",
      message: 'Use `NativeFetcher`',
    },
    {
      name: 'AbortSignal.any',
      hit: 'const signal = AbortSignal.any([a, b]);',
      pass: 'const signal = Cancellation.any({ signals: [a, b] });',
      message: 'Use `Cancellation.any({ signals })`',
    },
    {
      name: 'a status property',
      hit: 'const a = { status: 404 };',
      pass: 'const a = { status: HTTP.ResultCodes.RS_4.NotFound, size: 404 };',
      message: 'Write a status code with `HTTP.ResultCodes`',
    },
    {
      name: 'a statusCode compare',
      hit: 'if (response.statusCode !== 200) { fail(); }',
      pass: "if (response.statusCode !== '200') { fail(); }",
      message: 'Write a status code with `HTTP.ResultCodes`',
    },
    {
      name: 'a .status() call',
      hit: 'context.status(500);',
      pass: 'context.status(HTTP.ResultCodes.RS_5.InternalServerError);',
      message: 'Write a status code with `HTTP.ResultCodes`',
    },
  ];

  const hits = lintMany(
    ROWS.map((row) => {
      return row.hit;
    }),
  );
  const passes = lintMany(
    ROWS.map((row) => {
      return row.pass;
    }),
  );
  const inOwner = lintMany(
    ROWS.map((row) => {
      return row.hit;
    }),
    { project: HELPERS },
  );
  const indexed = ROWS.map((row, index) => {
    return { ...row, index };
  });

  test.each(indexed)('$name is reported, and its allowed form is not', ({ message, index }) => {
    const messages = hits[index] ?? [];

    expect(messages).toHaveLength(1);
    expect(messages[0]).toStartWith(message);
    expect(passes[index]).toEqual([]);
  });

  test.each(indexed)('$name is not reported in the package that writes the API', ({ index }) => {
    expect(inOwner[index]).toEqual([]);
  });

  test('a parse of an env read is reported once, by env-read-conversion', () => {
    const messages = lint("const a = Number.parseInt(AppEnvs.get('APP_ENV_A'), 10);");

    expect(messages).toHaveLength(1);
    expect(messages[0]).toStartWith('Convert and default inside the read');
  });
});

describe('@venizia/prefer-framework-api, only the global and only a real status', () => {
  const FETCH = 'Use `NativeFetcher`';
  const STATUS = 'Write a status code with `HTTP.ResultCodes`';

  test('a width or a size that is not a status code is not reported', () => {
    const results = each([
      'const column = { name: 200, status: 140 };',
      'const a = { status: 99 };',
      'const a = { statusCode: 599 };',
      'if (row.status === 250) { skip(); }',
      'context.status(299);',
    ]);

    for (const { messages } of results) {
      expect(messages).toEqual([]);
    }
  });

  test('a status code that exists is still reported', () => {
    const results = each([
      'const a = { status: 404 };',
      'const a = { statusCode: 100 };',
      'if (response.status === 511) { fail(); }',
      'context.status(500);',
      'return context.json(body, 201);',
    ]);

    expect(
      results.map(({ messages }) => {
        return messages.length;
      }),
    ).toEqual([1, 1, 1, 1, 0]);

    const reported = results.slice(0, 4);

    for (const { messages } of reported) {
      expect(messages[0]).toStartWith(STATUS);
    }
  });

  test('the status codes of the rule are the numbers of HTTP.ResultCodes', async () => {
    const source = await Bun.file(
      resolve(
        __dirname,
        '..',
        '..',
        '..',
        'helpers',
        'src',
        'common',
        'constants',
        'http-groups.ts',
      ),
    ).text();
    const block = source.slice(source.indexOf('export const ResultCodes'));
    const codes = [...block.matchAll(/:\s*(\d{3}),/g)].map((entry) => {
      return Number(entry[1]);
    });
    const row = FrameworkAPIPatterns.TABLE.find((entry) => {
      return entry.id === 'http-status-literal';
    });
    const selector = row?.match.type === 'selector' ? row.match.selector : '';
    const listed = [...(/raw=\/\^\(([\d|]+)\)\$\//.exec(selector)?.[1] ?? '').split('|')].map(
      Number,
    );

    expect(codes.length).toBeGreaterThan(40);
    expect(listed.toSorted()).toEqual(codes.toSorted());
  });

  test('a fetch the file binds itself is not the global one', () => {
    const results = each([
      'const { fetch } = props; fetch({ page: 1 });',
      'const load = (fetch) => { return fetch({ page: 1 }); };',
      "import { fetch } from './client'; fetch('/x');",
      'function fetch(query) { return query; } fetch({ page: 1 });',
    ]);

    for (const { messages } of results) {
      expect(messages).toEqual([]);
    }
  });

  test('a bare global fetch is reported, in a function that binds another name too', () => {
    const results = each([
      "const response = await fetch('/x');",
      "const load = async (url) => { return fetch('/x'); };",
      "const outer = (fetcher) => { const inner = () => { return fetch('/x'); }; return inner(fetcher); };",
    ]);

    for (const { messages } of results) {
      expect(messages).toHaveLength(1);
      expect(messages[0]).toStartWith(FETCH);
    }
  });

  test('globalThis.fetch is not reported, as before', () => {
    expect(lint("const response = await globalThis.fetch('/x');")).toEqual([]);
  });

  test('an AbortSignal the file binds itself is not the global one', () => {
    const results = each([
      'import { AbortSignal } from "./signal"; const s = AbortSignal.any([a, b]);',
      'const run = (AbortSignal) => { return AbortSignal.any([a, b]); };',
    ]);

    for (const { messages } of results) {
      expect(messages).toEqual([]);
    }

    const [hit] = lintMany(['const signal = AbortSignal.any([a, b]);']);

    expect(hit).toHaveLength(1);
  });
});
