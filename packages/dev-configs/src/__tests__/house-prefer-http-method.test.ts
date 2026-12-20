import { describe, expect, test } from 'bun:test';
import { PreferHTTPMethodRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = PreferHTTPMethodRule.NAME;

const manifestOf = (opts: { name: string; dependsOn?: string }) => {
  return {
    'package.json': JSON.stringify({
      name: opts.name,
      dependencies: opts.dependsOn ? { [opts.dependsOn]: '1.0.0' } : {},
    }),
  };
};

const APP = manifestOf({ name: 'app', dependsOn: '@venizia/ignis-helpers' });

const IMPORT = "import { HTTP } from '@venizia/ignis-helpers/common';";

/** The id of the message a finding carries. */
const idOf = (message: string) => {
  return message.includes('The constant is lowercase') ? 'spelling' : 'constant';
};

const LIB = '@venizia/ignis-connectors';

const REPOSITORY_EXECUTE = (from: string) => {
  return [
    `import { HTTPRepository } from '${from}';`,
    'export class Merchants extends HTTPRepository {',
    '  aggregate(id: string, data: IMerchant) {',
    "    return this.execute({ paths: [RESTEndpoints.MERCHANT, encodeURIComponent(String(id)), 'aggregate'], method: 'PATCH', body: data, schema: z.custom<IMerchant>() });",
    '  }',
    '}',
  ].join('\n');
};

const CODES: Record<string, string> = {
  reported: [
    "const route = { method: 'get', path: '/' };",
    "const init = { method: 'post', body };",
    "fetch(url, { method: 'head' });",
    "this.nativeFetch(url, { method: 'head' });",
    "new Request(url, { method: 'delete' });",
    "this.send({ verb: 'put', url });",
    "let method = 'get';",
    "method = flag ? 'post' : 'put';",
    "const send = (httpMethod = 'patch') => httpMethod;",
    "const sent = { method: options.method ?? 'options', headers };",
  ].join('\n'),
  leftAlone: [
    "const mapping = { method: 'get', className: 'Multipart' };",
    "const route = { method: 'connect', path: '/' };",
    "const other = { kind: 'get', path: '/' };",
    "const method = 'findOne';",
    "map.get('get');",
    "prefetch(url, { method: 'get' });",
    "fetchRecords(table, { method: 'get' });",
    "if (method === 'GET') {}",
  ].join('\n'),
  exact:
    "export const a = { method: 'patch', path: '/' };\nexport const b = { method: 'get', url };",
  asConst: [
    "export const a = { method: 'get' as const, url };",
    "export const b = { method: 'post', url } as const;",
    "export let method = 'put' as const;",
    "export const c = { method: 'head' satisfies string, url };",
  ].join('\n'),
  spelling: "export const a = { method: 'PATCH', url };",
  uppercase: [
    "export const a = { method: 'PATCH', path: '/', responses };",
    "export const b = { configs: { method: 'GET', path: '/' } };",
    "export const c = { method: 'POST', path: '/', responses } satisfies IAuthRouteConfig;",
    "this.fetcher.send({ method: 'PUT', url });",
    "client.request({ method: 'DELETE', path: '/a' });",
    "source.execute({ method: isNew ? 'POST' : 'PATCH', baseURL });",
  ].join('\n'),
  connectors: REPOSITORY_EXECUTE(LIB),
  ardor: REPOSITORY_EXECUTE('@venizia/ardor/repository'),
  heldUnderConfigs: "fetch(url, { configs: { method: 'PATCH' } });",
  resourceParams:
    "export const sent = provider.send({ resource: 'merchants', params: { method: 'POST', body } });",
  fetchResponses: "fetch(url, { method: 'PATCH', responses });",
  typedInit: "new Request(url, { method: 'PATCH', responses } satisfies RequestInit);",
  paramsNoResource: "socket.send({ params: { method: 'PATCH', body } });",
  paramsOutsideSend: "const call = { resource: 'a', params: { method: 'PATCH', body } };",
  fetchCall: "fetch(url, { method: 'PATCH', body });",
  wrappedFetch: "this.nativeFetch(url, { method: 'PATCH', body });",
  newRequest: "new Request(url, { method: 'PATCH', body });",
  heldInit: "const init = { method: 'PATCH', body };",
  heldMethod: "const method = 'PATCH';",
  defaultParameter: "const send = (method = 'PATCH') => method;",
  bareRequest: "request(url, { method: 'PATCH', body });",
  noTarget: "socket.send({ method: 'PATCH', data });",
  otherClient: "import { Client } from 'undici';\nclient.request({ method: 'PATCH', path: '/a' });",
  mixedSpelling: "this.fetcher.send({ method: 'Patch', url });",
  lowercaseGet: "export const a = { method: 'get', url };",
  withoutDependency: "const a = { method: 'get', url };",
};

const rules = { [NAME]: PreferHTTPMethodRule.build({}) };

const app = LintFixture.named({ codes: CODES, rules, project: APP, fix: true, isolated: true });

const idsOf = (name: string) => {
  return app(name)
    .findings.filter((finding) => {
      return finding.rule === NAME;
    })
    .map((finding) => {
      return idOf(finding.message);
    });
};

const fixedOf = (name: string) => {
  return app(name).fixed;
};

describe('prefer-http-method: where a method is written', () => {
  test('a route config, a request init, a fetch call and a held method are reported', () => {
    expect(idsOf('reported')).toHaveLength(11);
  });

  test('a table of method names, another word and another key are left alone', () => {
    expect(idsOf('leftAlone')).toEqual([]);
  });
});

describe('prefer-http-method: the fix', () => {
  test('the exact value is rewritten and HTTP is imported once', () => {
    expect(fixedOf('exact')).toBe(
      [
        IMPORT,
        "export const a = { method: HTTP.Methods.PATCH, path: '/' };",
        'export const b = { method: HTTP.Methods.GET, url };',
      ].join('\n'),
    );
  });

  test('an `as const` on the string goes with it, and one on the object stays', () => {
    expect(fixedOf('asConst')).toBe(
      [
        IMPORT,
        'export const a = { method: HTTP.Methods.GET, url };',
        'export const b = { method: HTTP.Methods.POST, url } as const;',
        'export let method = HTTP.Methods.PUT;',
        'export const c = { method: HTTP.Methods.HEAD satisfies string, url };',
      ].join('\n'),
    );
  });

  test('another spelling is reported with the note, and left as written', () => {
    expect(idsOf('spelling')).toEqual(['spelling']);
    expect(fixedOf('spelling')).toBe(CODES.spelling);
  });

  test('an uppercase method the framework sends is rewritten: a route config, an execute, send or request object', () => {
    expect(fixedOf('uppercase')).toBe(
      [
        IMPORT,
        "export const a = { method: HTTP.Methods.PATCH, path: '/', responses };",
        "export const b = { configs: { method: HTTP.Methods.GET, path: '/' } };",
        "export const c = { method: HTTP.Methods.POST, path: '/', responses } satisfies IAuthRouteConfig;",
        'this.fetcher.send({ method: HTTP.Methods.PUT, url });',
        "client.request({ method: HTTP.Methods.DELETE, path: '/a' });",
        'source.execute({ method: isNew ? HTTP.Methods.POST : HTTP.Methods.PATCH, baseURL });',
      ].join('\n'),
    );
  });

  test.each(['connectors', 'ardor'])(
    'a repository execute with paths is rewritten | %s',
    (name) => {
      expect(fixedOf(name)).toContain('method: HTTP.Methods.PATCH, body: data');
    },
  );

  test('an object held under configs inside a fetch call is left as written', () => {
    expect(fixedOf('heldUnderConfigs')).toBe(CODES.heldUnderConfigs);
  });

  test('a send of a resource with the method in params is rewritten', () => {
    expect(fixedOf('resourceParams')).toContain('params: { method: HTTP.Methods.POST, body }');
  });

  test.each([
    ['a fetch call that names responses', 'fetchResponses'],
    ['a typed init of a new Request', 'typedInit'],
    ['params of a send with no resource', 'paramsNoResource'],
    ['params outside a send', 'paramsOutsideSend'],
    ['a fetch call', 'fetchCall'],
    ['a wrapped fetch', 'wrappedFetch'],
    ['a new Request', 'newRequest'],
    ['an init held on its own', 'heldInit'],
    ['a held method', 'heldMethod'],
    ['a default parameter', 'defaultParameter'],
    ['a bare request call', 'bareRequest'],
    ['a message with no target', 'noTarget'],
    ['a file that imports another HTTP client', 'otherClient'],
    ['a mixed spelling', 'mixedSpelling'],
  ])('an uppercase method is only reported: %s', (_label, name) => {
    expect(idsOf(name)).toEqual(['spelling']);
    expect(fixedOf(name)).toBe(CODES[name]);
  });

  test('no fix with source null, and none inside the package that owns HTTP', () => {
    const code = CODES.lowercaseGet ?? '';
    const [withoutSource] = LintFixture.batch({
      codes: [code],
      rules: { [NAME]: PreferHTTPMethodRule.build({ source: null }) },
      project: APP,
      fix: true,
      isolated: true,
    });
    const [inOwner] = LintFixture.batch({
      codes: [code],
      rules,
      project: manifestOf({
        name: '@venizia/ignis-helpers',
        dependsOn: '@venizia/ignis-inversion',
      }),
      fix: true,
      isolated: true,
    });

    expect(withoutSource?.fixed).toBe(code);
    expect(inOwner?.fixed).toBe(code);
    expect(
      inOwner?.findings.map((finding) => {
        return idOf(finding.message);
      }),
    ).toEqual(['constant']);
  });
});

describe('prefer-http-method: a large object', () => {
  test('a property that is not a method name does not read the keys of its object', () => {
    const entries = Array.from({ length: 30_000 }, (_, index) => {
      return `  key${index}: 'value',`;
    });
    const code = ['const messages = {', ...entries, "  method: 'get',", '  url,', '};'].join('\n');
    const started = performance.now();
    const [result] = LintFixture.batch({ codes: [code], rules, project: APP, isolated: true });
    const elapsed = performance.now() - started;

    expect(
      result?.findings.map((finding) => {
        return idOf(finding.message);
      }),
    ).toEqual(['constant']);
    // Linear takes well under a second; reading every key per property takes minutes.
    expect(elapsed).toBeLessThan(10_000);
  });
});

describe('prefer-http-method: where it applies', () => {
  test('a project without an IGNIS dependency is not checked', () => {
    const [result] = LintFixture.batch({
      codes: [CODES.withoutDependency ?? ''],
      rules,
      project: manifestOf({ name: 'plain', dependsOn: 'express' }),
      isolated: true,
    });

    expect(result?.findings).toEqual([]);
  });

  test('both presets turn it on as an error, and off in tests', () => {
    for (const preset of ['base', 'react'] as const) {
      const files = {
        'src/a.ts': CODES.lowercaseGet ?? '',
        'src/__tests__/a.test.ts': CODES.lowercaseGet ?? '',
      };
      const result = LintFixture.run({ files, project: APP, preset });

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
