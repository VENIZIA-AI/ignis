import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { CodemodCommand } from '../cli/codemod';
import { ClassRename, ClassRenameTable } from '../cli/codemod/class-renames';
import { CLIOutput } from '../common/cli-output';
import { GitFixture } from './git-fixture';

const rewrite = (source: string, reverse = false) => {
  return ClassRename.rewrite({
    typescript: ts,
    fileName: source.includes('<div') ? 'file.tsx' : 'file.ts',
    source,
    reverse,
  });
};

describe('devz codemod class-renames: the rewrite', () => {
  test('the import and every use are renamed, in code and in types', () => {
    const result = rewrite(
      [
        `import { RejectionHelper, other } from '@venizia/dev-configs/testing';`,
        `const error = await RejectionHelper.rejectionOf({ task });`,
        `type T = typeof RejectionHelper;`,
        '',
      ].join('\n'),
    );

    expect(result.output).toBe(
      [
        `import { Rejection, other } from '@venizia/dev-configs/testing';`,
        `const error = await Rejection.of({ task });`,
        `type T = typeof Rejection;`,
        '',
      ].join('\n'),
    );
    expect(result.rewritten).toBe(4);
  });

  test('every row of the table renames from its own package, sub-paths included', () => {
    for (const row of ClassRenameTable.ROWS) {
      const specifier = `${row.packages[0]}/core`;
      const result = rewrite(
        `import { ${row.oldName} } from '${specifier}';\n${row.oldName}.x();\n`,
      );

      expect(result.output).toBe(
        `import { ${row.newName} } from '${specifier}';\n${row.newName}.x();\n`,
      );
    }
  });

  /** A downgrade takes 0.5.1 back to 0.5.0: a name 0.5.0 already exported must stay. */
  test('--reverse leaves the names 0.5.0 introduced as they are', () => {
    const names = [
      ['trackableHeaders', 'TrackableHeadersSchema'],
      ['countableHeaders', 'CountableHeadersSchema'],
      ['defaultRequestHeaders', 'DefaultRequestHeadersSchema'],
      ['TErrorResponse', 'TErrorOutput'],
      ['IWebSocketServerOptions', 'TWebSocketServerOptions'],
    ];

    for (const [oldName, newName] of names) {
      const row = ClassRenameTable.ROWS.find((candidate) => {
        return candidate.newName === newName;
      });
      const source = `import { ${newName} } from '${row?.packages[0]}';\n${newName}.x();\n`;

      expect(row?.oldName).toBe(oldName);
      expect(rewrite(source, true).output).toBe(source);
      expect(rewrite(source, true).changed).toBe(false);
    }
  });

  test('--reverse gives every new name back as the name 0.5.0 exported', () => {
    const seen = new Set<string>();

    for (const row of ClassRenameTable.ROWS) {
      if (seen.has(row.newName) || row.keptByReverse) {
        continue;
      }

      seen.add(row.newName);

      const specifier = `${row.packages[0]}/core`;
      const result = rewrite(
        `import { ${row.newName} } from '${specifier}';\n${row.newName}.x();\n`,
        true,
      );
      const first = ClassRenameTable.ROWS.find((candidate) => {
        return candidate.newName === row.newName;
      });

      expect(result.output).toContain(`import { ${first?.oldName} } from`);
    }
  });

  test('an aliased import of an acronym name keeps its alias', () => {
    const result = rewrite(
      [
        "import { UrlBuilder as Builder, type TJsonValue } from '@venizia/ignis-helpers';",
        'Builder.x();',
      ].join('\n'),
    );

    expect(result.output).toContain('URLBuilder as Builder');
    expect(result.output).toContain('type TJSONValue');
    expect(result.output).toContain('Builder.x();');
  });

  test('RetryUtility becomes Retry and its four renamed members follow', () => {
    const result = rewrite(
      [
        `import { RetryUtility } from '@venizia/ignis-helpers';`,
        `await RetryUtility.executeWithRetry({ operation: 'a', execution });`,
        `await RetryUtility.executeWithRetryUntil({ operation: 'b', execution, until });`,
        `RetryUtility.computeBackoffDelayMs({ attempt: 1 });`,
        `RetryUtility.isRetryTimeoutError(error);`,
        '',
      ].join('\n'),
    );

    expect(result.output).toBe(
      [
        `import { Retry } from '@venizia/ignis-helpers';`,
        `await Retry.run({ operation: 'a', execution });`,
        `await Retry.until({ operation: 'b', execution, until });`,
        `Retry.delayOf({ attempt: 1 });`,
        `Retry.isTimeout(error);`,
        '',
      ].join('\n'),
    );
  });

  test('the core-server classes become their role names, from the package and from a sub-path', () => {
    const result = rewrite(
      [
        `import { DrizzleResultUtility, MailTypeUtility } from '@venizia/ignis';`,
        `import { StaticAssetCommitTokenUtility } from '@venizia/ignis/static-asset';`,
        `const rows = DrizzleResultUtility.readResultRows({ result });`,
        `MailTypeUtility.isTransport(transport);`,
        `StaticAssetCommitTokenUtility.build({ claims });`,
        '',
      ].join('\n'),
    );

    expect(result.output).toBe(
      [
        `import { DrizzleResult, MailGuard } from '@venizia/ignis';`,
        `import { StaticAssetCommitToken } from '@venizia/ignis/static-asset';`,
        `const rows = DrizzleResult.rows({ result });`,
        `MailGuard.isTransport(transport);`,
        `StaticAssetCommitToken.build({ claims });`,
        '',
      ].join('\n'),
    );
  });

  test('QueryStringUtility and RedisUtility come from the helpers', () => {
    const result = rewrite(
      `import { QueryStringUtility, RedisUtility } from '@venizia/ignis-helpers';\nQueryStringUtility.toQueryString({ params });\nRedisUtility.waitForReady({ client });\n`,
    );

    expect(result.output).toBe(
      `import { QueryString, RedisConnection } from '@venizia/ignis-helpers';\nQueryString.toQueryString({ params });\nRedisConnection.waitForReady({ client });\n`,
    );
  });

  test('the utility classes become Echo, RequestReader, Multipart, Modular and Timing with their members', () => {
    const result = rewrite(
      [
        `import { EchoUtility, FormBodyUtility, RequestUtility, ModuleUtility, PerformanceUtility } from '@venizia/ignis-helpers';`,
        `EchoUtility.toSafeEcho({ value });`,
        `EchoUtility.toSafeText({ value });`,
        `await FormBodyUtility.readFormBody({ req });`,
        `await RequestUtility.parseMultipartBody({ context });`,
        `RequestUtility.buildContentDispositionHeader({ filename, type });`,
        `ModuleUtility.setProjectRoot({ projectRoot });`,
        `ModuleUtility.getProjectRoot();`,
        `await PerformanceUtility.executeWithMeasure({ scope, task });`,
        `PerformanceUtility.getSeconds();`,
        '',
      ].join('\n'),
    );

    expect(result.output).toBe(
      [
        `import { Echo, RequestReader, Multipart, Modular, Timing } from '@venizia/ignis-helpers';`,
        `Echo.safe({ value });`,
        `Echo.text({ value });`,
        `await RequestReader.readForm({ req });`,
        `await Multipart.read({ context });`,
        `Multipart.contentDisposition({ filename, type });`,
        `Modular.setRoot({ projectRoot });`,
        `Modular.root();`,
        `await Timing.measure({ scope, task });`,
        `Timing.seconds();`,
        '',
      ].join('\n'),
    );
  });

  test('--reverse gives back the names 0.5.0 exports, not an older one', () => {
    const result = rewrite(
      [
        `import { Echo, Multipart, Cancellation, Timing, TSecretRegistration } from '@venizia/ignis-helpers';`,
        `Echo.safe({ value });`,
        `await Multipart.read({ context });`,
        `Timing.measure({ scope, task });`,
        `type A = TSecretRegistration;`,
        '',
      ].join('\n'),
      true,
    );

    expect(result.output).toBe(
      [
        `import { EchoUtility, RequestUtility, AbortSignals, PerformanceUtility, TSecretsRegistration } from '@venizia/ignis-helpers';`,
        `EchoUtility.toSafeEcho({ value });`,
        `await RequestUtility.parseMultipartBody({ context });`,
        `PerformanceUtility.executeWithMeasure({ scope, task });`,
        `type A = TSecretsRegistration;`,
        '',
      ].join('\n'),
    );
  });

  test('the secrets types lose the plural: ISecretsRegistration and TSecretsRegistration both become TSecretRegistration', () => {
    const result = rewrite(
      [
        `import type { ISecretsRegistration, TSecretsRegistration, ISecretsHelper } from '@venizia/ignis-helpers';`,
        `type A = ISecretsRegistration | TSecretsRegistration | ISecretsHelper;`,
        '',
      ].join('\n'),
    );

    expect(result.output).toContain('TSecretRegistration, TSecretRegistration, ISecretHelper');
    expect(result.output).toContain(
      'type A = TSecretRegistration | TSecretRegistration | ISecretHelper;',
    );
  });

  test('an aliased import keeps its alias and changes only the imported name', () => {
    const result = rewrite(
      `import { RetryHelper as Backoff } from '@venizia/ignis-helpers';\nBackoff.executeWithRetry();\n`,
    );

    expect(result.output).toBe(
      `import { Retry as Backoff } from '@venizia/ignis-helpers';\nBackoff.run();\n`,
    );
  });

  test('a namespace member and a re-export are renamed', () => {
    const result = rewrite(
      [
        `import * as helpers from '@venizia/ignis-helpers';`,
        `export { RetryHelper } from '@venizia/ignis-helpers';`,
        `helpers.RetryHelper.executeWithRetry();`,
        `type S = helpers.RetryHelper;`,
        '',
      ].join('\n'),
    );

    expect(result.output).toBe(
      [
        `import * as helpers from '@venizia/ignis-helpers';`,
        `export { Retry } from '@venizia/ignis-helpers';`,
        `helpers.Retry.run();`,
        `type S = helpers.Retry;`,
        '',
      ].join('\n'),
    );
  });

  test('the same name from another package, and a property of that name, are left alone', () => {
    const source = [
      `import { CredentialHelper } from 'somewhere-else';`,
      `import { RetryHelper } from '@venizia/ignis-helpers';`,
      `const config = { RetryHelper: 1 };`,
      `config.RetryHelper;`,
      '',
    ].join('\n');
    const result = rewrite(source);

    expect(result.output).toBe(
      [
        `import { CredentialHelper } from 'somewhere-else';`,
        `import { Retry } from '@venizia/ignis-helpers';`,
        `const config = { RetryHelper: 1 };`,
        `config.RetryHelper;`,
        '',
      ].join('\n'),
    );
  });

  test('a local export of the imported name follows the rename (the barrel shape)', () => {
    const result = rewrite(
      `import { RetryHelper } from '@venizia/ignis-helpers';\nexport { RetryHelper };\n`,
    );

    expect(result.output).toBe(
      `import { Retry } from '@venizia/ignis-helpers';\nexport { Retry };\n`,
    );
  });

  test('a shorthand property keeps its key, and property-name positions are left alone', () => {
    const result = rewrite(
      [
        `import { RetryHelper } from '@venizia/ignis-helpers';`,
        `const registry = { RetryHelper };`,
        `const { RetryHelper: retry } = registry;`,
        `class K { get RetryHelper() { return 1; } set RetryHelper(value: number) {} }`,
        `enum E { RetryHelper }`,
        `const element = <div RetryHelper="x" />;`,
        '',
      ].join('\n'),
    );

    expect(result.output).toBe(
      [
        `import { Retry } from '@venizia/ignis-helpers';`,
        `const registry = { RetryHelper: Retry };`,
        `const { RetryHelper: retry } = registry;`,
        `class K { get RetryHelper() { return 1; } set RetryHelper(value: number) {} }`,
        `enum E { RetryHelper }`,
        `const element = <div RetryHelper="x" />;`,
        '',
      ].join('\n'),
    );
  });

  test('a destructuring shorthand keeps its key: the local follows the rename, the property does not', () => {
    const result = rewrite(
      `import { RetryHelper } from '@venizia/ignis-helpers';\nconst { RetryHelper } = registry;\nRetryHelper.x();\n`,
    );

    expect(result.output).toBe(
      `import { Retry } from '@venizia/ignis-helpers';\nconst { RetryHelper: Retry } = registry;\nRetry.x();\n`,
    );
  });

  test('a type-only import is renamed, a string literal is not', () => {
    const result = rewrite(
      `import type { RetryHelper } from '@venizia/ignis-helpers';\nconst name = 'RetryHelper';\ntype T = RetryHelper;\n`,
    );

    expect(result.output).toBe(
      `import type { Retry } from '@venizia/ignis-helpers';\nconst name = 'RetryHelper';\ntype T = Retry;\n`,
    );
  });

  test('it is idempotent: the output is not changed by a second run', () => {
    const first = rewrite(
      `import { RejectionHelper } from '@venizia/dev-configs/testing';\nRejectionHelper.rejectionOf({ task });\nexport { RejectionHelper };\n`,
    );
    const second = rewrite(first.output);

    expect(second).toEqual({ output: first.output, changed: false, rewritten: 0, manual: [] });
  });

  test('a file with no import of a renamed class is not changed', () => {
    const source = `const RetryHelper = 1;\nexport { RetryHelper };\n`;

    expect(rewrite(source)).toEqual({ output: source, changed: false, rewritten: 0, manual: [] });
  });

  test('--reverse renames the new names back', () => {
    const result = rewrite(
      `import { Spawn } from '@venizia/dev-configs/testing';\nSpawn.syncBounded({ cmd: [] });\n`,
      true,
    );

    expect(result.output).toBe(
      `import { SpawnUtility } from '@venizia/dev-configs/testing';\nSpawnUtility.spawnSyncBounded({ cmd: [] });\n`,
    );
  });
});

/** [old, new, package, old member, new member]: the rows that dropped the word Utility, one member each where a member was renamed. */
const UTILITY_RENAMES: ReadonlyArray<[string, string, string, string, string]> = [
  ['ObjectUtility', 'Value', '@venizia/ignis-inversion', 'isEmpty', 'isEmpty'],
  ['ResolverUtility', 'Resolver', '@venizia/ignis-helpers', 'isClass', 'isClass'],
  ['DataRangeUtility', 'DataRange', '@venizia/ignis-kernel', 'buildDataRange', 'build'],
  ['ContextUtility', 'TypedContext', '@venizia/ignis', 'asTypedContext', 'as'],
  ['ModelUtility', 'EntityId', '@venizia/ignis-kernel', 'toEntityId', 'from'],
  [
    'InjectableUtility',
    'InjectableConfig',
    '@venizia/ignis-kernel',
    'pickRegistrationOptions',
    'pickRegistrationOptions',
  ],
  ['RedactUtility', 'Redact', '@venizia/ignis-helpers', 'redactSecrets', 'secrets'],
  ['RedactUtility', 'Redact', '@venizia/ignis-helpers', 'redactUrlCredentials', 'urlCredentials'],
  ['CredentialUtility', 'CredentialHash', '@venizia/ignis-helpers', 'hash', 'create'],
  ['CredentialHelper', 'CredentialHash', '@venizia/ignis-helpers', 'hash', 'create'],
  ['HookUtility', 'QueueHook', '@venizia/ignis-helpers', 'invoke', 'invoke'],
  ['LoggerConfigUtility', 'LoggerConfig', '@venizia/ignis-helpers', 'resolveLevel', 'resolveLevel'],
  ['LogFormatUtility', 'LogFormat', '@venizia/ignis-helpers', 'formatMessage', 'message'],
  [
    'StorageUtility',
    'StorageResult',
    '@venizia/ignis-helpers',
    'isNotFoundError',
    'isNotFoundError',
  ],
  ['JsonPathUtility', 'JSONPath', '@venizia/ignis-connectors', 'isJsonPath', 'is'],
  ['JsonPathUtility', 'JSONPath', '@venizia/ignis-connectors', 'parseJsonPath', 'parse'],
  [
    'JsonPathUtility',
    'JSONPath',
    '@venizia/ignis-connectors',
    'validateJsonPathComponents',
    'validateComponents',
  ],
  [
    'RelationalEntityUtility',
    'RelationalEntity',
    '@venizia/ignis-connectors',
    'getIdType',
    'getIdType',
  ],
  [
    'ScopeFilterUtility',
    'ScopeFilter',
    '@venizia/ignis-connectors',
    'assertScopeFilterSupported',
    'assertSupported',
  ],
  [
    'SearchQueryParamsUtility',
    'SearchQuery',
    '@venizia/ignis-connectors',
    'toSearchQueryParams',
    'from',
  ],
  ['SearchSettingsUtility', 'SearchConfig', '@venizia/ignis-connectors', 'merge', 'merge'],
  [
    'SearchControllerOptionsUtility',
    'SearchControllerConfig',
    '@venizia/ignis-connectors',
    'resolve',
    'resolve',
  ],
  ['SearchResponseUtility', 'SearchResponse', '@venizia/ignis-connectors', 'isResponse', 'is'],
  ['GrpcStatusUtility', 'GRPCStatus', '@venizia/ignis', 'fromHttp', 'fromHTTP'],
  ['RedactUtility', 'Redact', '@venizia/ignis-helpers', 'toJsonSafe', 'toJSONSafe'],
  ['FilterKeys', 'FilterKey', '@venizia/ignis-filter', 'parseJsonPath', 'parseJSONPath'],
  ['UrlPolicy', 'URLPolicy', '@venizia/ignis-helpers', 'assertSafeUrl', 'assertSafeURL'],
  ['HttpHeaders', 'HTTPHeader', '@venizia/ignis-helpers', 'withJsonDefault', 'withJSONDefault'],
  ['HttpResponseReader', 'HTTPResponseReader', '@venizia/ignis-helpers', 'readJson', 'readJSON'],
  ['OpenApiResponses', 'OpenAPIResponse', '@venizia/ignis-kernel', 'htmlResponse', 'html'],
  ['OpenApiResponses', 'OpenAPIResponse', '@venizia/ignis-kernel', 'errorResponses', 'errors'],
  [
    'PlatformaticKafkaPlugins',
    'PlatformaticKafkaPlugin',
    '@venizia/ignis-helpers',
    'buildWasmPlugin',
    'buildWASM',
  ],
  [
    'RelationDeclarations',
    'RelationDeclaration',
    '@venizia/ignis-connectors',
    'toRelationConfigs',
    'toConfigs',
  ],
  ['GrpcHeaderUtility', 'GRPCHeader', '@venizia/ignis', 'fromNode', 'fromNode'],
  ['RejectionHelper', 'Rejection', '@venizia/dev-configs/testing', 'rejectionOf', 'of'],
  ['RejectionUtility', 'Rejection', '@venizia/dev-configs/testing', 'expectRejection', 'expect'],
  ['SpawnUtility', 'Spawn', '@venizia/dev-configs/testing', 'spawnSyncBounded', 'syncBounded'],
];

describe('devz codemod class-renames: the classes that dropped the word Utility', () => {
  test.each(UTILITY_RENAMES)(
    '%s becomes %s from %s, with %s renamed %s',
    (oldName, newName, from, oldMember, newMember) => {
      const result = rewrite(
        `import { ${oldName} } from '${from}';\n${oldName}.${oldMember}({ x: 1 });\n`,
      );

      expect(result.output).toBe(
        `import { ${newName} } from '${from}';\n${newName}.${newMember}({ x: 1 });\n`,
      );
    },
  );

  test('--reverse gives the 0.5.0 name and member back, the Utility name where an older Helper name also maps to the class', () => {
    const forward = rewrite(
      [
        `import { CredentialHash } from '@venizia/ignis-helpers';`,
        `import { Rejection, Spawn } from '@venizia/dev-configs/testing';`,
        `CredentialHash.create({ password });`,
        `Rejection.of({ task });`,
        `Spawn.syncBounded({ cmd: [] });`,
        '',
      ].join('\n'),
      true,
    );

    expect(forward.output).toBe(
      [
        `import { CredentialUtility } from '@venizia/ignis-helpers';`,
        `import { RejectionUtility, SpawnUtility } from '@venizia/dev-configs/testing';`,
        `CredentialUtility.hash({ password });`,
        `RejectionUtility.rejectionOf({ task });`,
        `SpawnUtility.spawnSyncBounded({ cmd: [] });`,
        '',
      ].join('\n'),
    );
  });

  test.each(
    UTILITY_RENAMES.filter(([oldName]) => {
      return oldName.endsWith('Utility');
    }),
  )('--reverse puts %s back for %s', (oldName, newName, from, oldMember, newMember) => {
    const result = rewrite(
      `import { ${newName} } from '${from}';\n${newName}.${newMember}({ x: 1 });\n`,
      true,
    );

    expect(result.output).toBe(
      `import { ${oldName} } from '${from}';\n${oldName}.${oldMember}({ x: 1 });\n`,
    );
  });
});

describe('devz codemod class-renames: plural names and HTTP in capitals', () => {
  test('a lint config that imports OxlintConfigs and the oxlint type gets BaseLintConfig, and the type stays', () => {
    const result = rewrite(
      [
        `import type { OxlintConfig } from 'oxlint';`,
        `import { OxlintConfigs } from '@venizia/dev-configs';`,
        `const config: OxlintConfig = OxlintConfigs.create({ rules });`,
        '',
      ].join('\n'),
    );

    expect(result.output).toBe(
      [
        `import type { OxlintConfig } from 'oxlint';`,
        `import { BaseLintConfig } from '@venizia/dev-configs';`,
        `const config: OxlintConfig = BaseLintConfig.create({ rules });`,
        '',
      ].join('\n'),
    );
  });

  test('an aliased import keeps its alias and a namespace member is renamed', () => {
    const result = rewrite(
      [
        `import { HttpHeaders as Headers } from '@venizia/ignis-helpers';`,
        `import * as kernel from '@venizia/ignis-kernel';`,
        `Headers.merge({ headers });`,
        `kernel.OpenApiResponses.htmlResponse({ x: 1 });`,
        '',
      ].join('\n'),
    );

    expect(result.output).toContain(
      `import { HTTPHeader as Headers } from '@venizia/ignis-helpers';`,
    );
  });

  test('--reverse gives the plural names and the 0.5.0 member names back', () => {
    const result = rewrite(
      [
        `import { HTTPHeader, HTTPStatus } from '@venizia/ignis-helpers';`,
        `import { OpenAPIResponse } from '@venizia/ignis-kernel';`,
        `OpenAPIResponse.html({ x: 1 });`,
        '',
      ].join('\n'),
      true,
    );

    expect(result.output).toBe(
      [
        `import { HttpHeaders, HttpStatus } from '@venizia/ignis-helpers';`,
        `import { OpenApiResponses } from '@venizia/ignis-kernel';`,
        `OpenApiResponses.htmlResponse({ x: 1 });`,
        '',
      ].join('\n'),
    );
  });
});

describe('devz codemod class-renames: SlugHelper keeps its name', () => {
  test.each(['SlugHelper', 'SlugUtility'])('%s is not renamed, forward or back', (name) => {
    const source = [
      `import { ${name} } from '@venizia/ignis-helpers';`,
      `import * as helpers from '@venizia/ignis-helpers';`,
      `export { ${name} as Slug } from '@venizia/ignis-helpers/core';`,
      `export const slugs = [${name}.slugify({ value }), helpers.${name}.slugify({ value })];`,
      '',
    ].join('\n');

    for (const reverse of [false, true]) {
      expect(rewrite(source, reverse).output).toBe(source);
    }
  });

  test('--reverse renames the classes beside it and leaves it', () => {
    expect(
      rewrite(`import { Retry, SlugHelper } from '@venizia/ignis-helpers';\n`, true).output,
    ).toBe(`import { RetryUtility, SlugHelper } from '@venizia/ignis-helpers';\n`);
  });
});

describe('devz codemod class-renames: the command', () => {
  let directory: string;
  let log: ReturnType<typeof spyOn>;
  let warn: ReturnType<typeof spyOn>;

  beforeEach(() => {
    directory = mkdtempSync(join(process.env.TMPDIR ?? '.', 'class-renames-'));
    GitFixture.init({ root: directory });
    // A commit starts git's maintenance in the background, which can write into .git while the folder is removed.
    execFileSync('git', ['config', 'maintenance.auto', 'false'], { cwd: directory });
    execFileSync('git', ['config', 'gc.auto', '0'], { cwd: directory });
    mkdirSync(join(directory, 'src'));
    writeFileSync(
      join(directory, 'src', 'a.ts'),
      `import { RetryHelper } from '@venizia/ignis-helpers';\nRetryHelper.executeWithRetry();\n`,
    );
    execFileSync('git', ['add', '-A'], { cwd: directory });
    execFileSync(
      'git',
      [
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-q',
        '-m',
        'fixture',
      ],
      { cwd: directory },
    );
    log = spyOn(CLIOutput, 'log').mockImplementation(() => {});
    warn = spyOn(CLIOutput, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    log.mockRestore();
    warn.mockRestore();
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  });

  test('a dry run writes nothing, --check exits 1, --write changes the file', async () => {
    const file = join(directory, 'src', 'a.ts');
    const before = readFileSync(file, 'utf8');

    const result = await CodemodCommand.run({ root: directory, args: ['class-renames', 'src'] });
    expect(result).toBe(0);
    expect(readFileSync(file, 'utf8')).toBe(before);
    const result2 = await CodemodCommand.run({
      root: directory,
      args: ['class-renames', 'src', '--check'],
    });
    expect(result2).toBe(1);
    const result3 = await CodemodCommand.run({
      root: directory,
      args: ['class-renames', 'src', '--write'],
    });
    expect(result3).toBe(0);
    expect(readFileSync(file, 'utf8')).toContain('Retry.run');
  });

  test('after --write a second run changes nothing: --check exits 0 and an unchanged file is not rewritten', async () => {
    const other = join(directory, 'src', 'b.ts');
    writeFileSync(other, 'export const value = 1;\n');
    execFileSync('git', ['add', '-A'], { cwd: directory });
    execFileSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'b'],
      { cwd: directory },
    );
    const before = statSync(other).mtimeMs;

    const result5 = await CodemodCommand.run({
      root: directory,
      args: ['class-renames', 'src', '--write'],
    });
    expect(result5).toBe(0);
    execFileSync('git', ['add', '-A'], { cwd: directory });
    execFileSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'after'],
      { cwd: directory },
    );

    const result6 = await CodemodCommand.run({
      root: directory,
      args: ['class-renames', 'src', '--check'],
    });
    expect(result6).toBe(0);
    expect(statSync(other).mtimeMs).toBe(before);
  });

  test('--write with no path is refused', async () => {
    const error = spyOn(CLIOutput, 'error').mockImplementation(() => {});

    const result4 = await CodemodCommand.run({
      root: directory,
      args: ['class-renames', '--write'],
    });
    expect(result4).toBe(2);

    error.mockRestore();
  });
});
