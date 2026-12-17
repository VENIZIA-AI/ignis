import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { CodemodCommand } from '../cli/codemod';
import { EnvGet } from '../cli/codemod/env-get';
import { NamespaceFunctions } from '../cli/codemod/namespace-functions/rewriter';
import { GUARD_MAPPINGS } from '../cli/codemod/namespace-functions/mappings/guards';
import { PublicNames, PublicNamesTable } from '../cli/codemod/public-names';
import { CliOutput } from '../common/cli-output';

const rewrite = (...lines: string[]) => {
  return PublicNames.rewrite({ typescript: ts, fileName: 'file.ts', source: lines.join('\n') });
};

const lines = (...text: string[]) => {
  return text.join('\n');
};

/** Every specifier a type name is importable from. */
const TYPE_SPECIFIERS = [
  '@venizia/ignis-inversion',
  '@venizia/ignis-helpers',
  '@venizia/ignis-helpers/common',
  '@venizia/ignis',
];

const TYPE_RENAMES = [
  ['ValueOf', 'TValueOf'],
  ['ValueOrPromise', 'TValueOrPromise'],
  ['TConstructor', 'TClass'],
  ['TAbstractConstructor', 'TAbstractClass'],
];

/** Renamed types that only `@venizia/ignis` exports. */
const SERVER_TYPE_RENAMES = [['IScopedCasbinPolicyFilter', 'ICasbinPolicyFilter']];

/** Each guard, the class that holds it now, and every specifier that exported the function. */
const GUARDS: Array<[string, string, string[]]> = [
  [
    'isClass',
    'ResolverUtility',
    [
      '@venizia/ignis-inversion',
      '@venizia/ignis-kernel',
      '@venizia/ignis',
      '@venizia/ignis-helpers',
      '@venizia/ignis-helpers/common',
    ],
  ],
  [
    'isClassProvider',
    'Binding',
    ['@venizia/ignis-inversion', '@venizia/ignis-kernel', '@venizia/ignis'],
  ],
  [
    'isApplicationError',
    'ApplicationError',
    ['@venizia/ignis-inversion', '@venizia/ignis-helpers', '@venizia/ignis-helpers/core'],
  ],
  ['isPromiseLike', 'Execution', ['@venizia/ignis-helpers']],
  ['isRedisHelper', 'AbstractRedisHelper', ['@venizia/ignis-helpers']],
  ['isDataSourceClass', 'DataSourceRoot', ['@venizia/ignis-kernel', '@venizia/ignis']],
  [
    'isRelationalTransaction',
    'AbstractRelationalDataSource',
    ['@venizia/ignis-connectors', '@venizia/ignis-connectors/relational'],
  ],
  [
    'isDatabaseTransaction',
    'AbstractPostgresDataSource',
    ['@venizia/ignis-connectors/postgres', '@venizia/ignis'],
  ],
];

describe('devz codemod public-names: types', () => {
  test('the table holds exactly the renamed types', () => {
    expect(
      PublicNamesTable.TYPE_ROWS.map((row) => {
        return [row.oldName, row.newName];
      }),
    ).toEqual([...TYPE_RENAMES, ...SERVER_TYPE_RENAMES]);
  });

  test.each(SERVER_TYPE_RENAMES)('%s becomes %s from @venizia/ignis', (oldName, newName) => {
    const result = rewrite(
      `import type { ${oldName} } from '@venizia/ignis';`,
      `export type TUse = ${oldName};`,
    );

    expect(result.output).toBe(
      lines(`import type { ${newName} } from '@venizia/ignis';`, `export type TUse = ${newName};`),
    );
  });

  test('both casbin filter names imported together become one import', () => {
    const result = rewrite(
      `import type { ICasbinPolicyFilter, IScopedCasbinPolicyFilter } from '@venizia/ignis';`,
      `export type TUse = ICasbinPolicyFilter | IScopedCasbinPolicyFilter;`,
    );

    expect(result.output).toBe(
      lines(
        `import type { ICasbinPolicyFilter } from '@venizia/ignis';`,
        `export type TUse = ICasbinPolicyFilter | ICasbinPolicyFilter;`,
      ),
    );
  });

  for (const specifier of TYPE_SPECIFIERS) {
    test.each(TYPE_RENAMES)(`%s becomes %s from ${specifier}`, (oldName, newName) => {
      const result = rewrite(
        `import type { ${oldName} } from '${specifier}';`,
        `export type TUse = ${oldName}<string>;`,
      );

      expect(result.output).toBe(
        lines(
          `import type { ${newName} } from '${specifier}';`,
          `export type TUse = ${newName}<string>;`,
        ),
      );
      expect(result.manual).toEqual([]);
    });
  }

  test('an aliased import keeps its alias', () => {
    const result = rewrite(
      `import { type ValueOrPromise as Maybe } from '@venizia/ignis-helpers';`,
      `export type TUse = Maybe<string>;`,
    );

    expect(result.output).toBe(
      lines(
        `import { type TValueOrPromise as Maybe } from '@venizia/ignis-helpers';`,
        `export type TUse = Maybe<string>;`,
      ),
    );
  });

  test('a local declaration and the same name from another package are left alone', () => {
    const local = lines(
      `import { BaseHelper } from '@venizia/ignis-helpers';`,
      `type ValueOf<T> = T[keyof T];`,
      `export type TUse = ValueOf<typeof BaseHelper>;`,
    );
    const foreign = lines(
      `import type { ValueOf } from 'type-fest';`,
      `export type TUse = ValueOf<object>;`,
    );

    expect(rewrite(local).output).toBe(local);
    expect(rewrite(foreign).output).toBe(foreign);
  });

  test('a file that declares the new name imports it under an Ignis alias', () => {
    const result = rewrite(
      `import type { ValueOrPromise } from '@venizia/ignis-helpers';`,
      `type TValueOrPromise = string;`,
      `export type TUse = ValueOrPromise<TValueOrPromise>;`,
    );

    expect(result.output).toBe(
      lines(
        `import type { TValueOrPromise as IgnisTValueOrPromise } from '@venizia/ignis-helpers';`,
        `type TValueOrPromise = string;`,
        `export type TUse = IgnisTValueOrPromise<TValueOrPromise>;`,
      ),
    );
  });

  test.each([
    ['TConstructor', 'TClass'],
    ['TAbstractConstructor', 'TAbstractClass'],
  ])('%s merges into an import of %s that is already there', (oldName, newName) => {
    const same = rewrite(
      `import type { ${oldName}, ${newName} } from '@venizia/ignis-helpers';`,
      `export type TUse = ${oldName}<A> | ${newName}<B>;`,
    );
    const split = rewrite(
      `import type { ${newName} } from '@venizia/ignis-helpers';`,
      `import type { ${oldName} } from '@venizia/ignis-inversion';`,
      `export type TUse = ${oldName}<A> | ${newName}<B>;`,
    );

    expect(same.output).toBe(
      lines(
        `import type { ${newName} } from '@venizia/ignis-helpers';`,
        `export type TUse = ${newName}<A> | ${newName}<B>;`,
      ),
    );
    expect(split.output).toBe(
      lines(
        `import type { ${newName} } from '@venizia/ignis-helpers';`,
        `export type TUse = ${newName}<A> | ${newName}<B>;`,
      ),
    );
  });

  test('a value-position use is not merged into a type-only import of the new name', () => {
    const result = rewrite(
      `import type { TClass } from '@venizia/ignis-helpers';`,
      `import { TConstructor } from '@venizia/ignis-inversion';`,
      `export type TUse = TConstructor<A> | TClass<B>;`,
    );

    expect(result.output).toContain(`export type TUse = TClass<A> | TClass<B>;`);
    expect(result.output).not.toContain('TConstructor');
  });

  test('a name declared again inside the file is left for a person', () => {
    const source = lines(
      `import type { ValueOf } from '@venizia/ignis-helpers';`,
      `export type TUse = ValueOf<object>;`,
      `export const make = <ValueOf>(value: ValueOf) => value;`,
    );
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([3]);
  });
});

describe('devz codemod public-names: type guards', () => {
  test('the mapping table holds exactly these guards at these specifiers', () => {
    expect(
      GUARD_MAPPINGS.map((entry) => {
        return [entry.oldName, entry.className, [...entry.modules].sort()];
      }),
    ).toEqual(
      expect.arrayContaining(
        GUARDS.map(([oldName, className, modules]) => {
          return [oldName, className, [...modules].sort()];
        }),
      ),
    );
    expect(GUARD_MAPPINGS).toHaveLength(GUARDS.length);
  });

  for (const [oldName, className, modules] of GUARDS) {
    test.each(modules)(`${oldName} becomes ${className}.${oldName} from %s`, (specifier) => {
      const result = rewrite(
        `import { ${oldName} } from '${specifier}';`,
        `export const is = (value: unknown) => ${oldName}(value);`,
      );

      expect(result.output).toBe(
        lines(
          `import { ${className} } from '${specifier}';`,
          `export const is = (value: unknown) => ${className}.${oldName}(value);`,
        ),
      );
      expect(result.manual).toEqual([]);
    });
  }

  test('an aliased import and a type argument are handled', () => {
    const result = rewrite(
      `import { isClass as isCtor } from '@venizia/ignis-inversion';`,
      `export const is = (value: unknown) => isCtor<Foo>(value);`,
    );

    expect(result.output).toBe(
      lines(
        `import { ResolverUtility } from '@venizia/ignis-inversion';`,
        `export const is = (value: unknown) => ResolverUtility.isClass<Foo>(value);`,
      ),
    );
  });

  test('a type import of the class turns into a value import', () => {
    const result = rewrite(
      `import { isApplicationError, type ApplicationError } from '@venizia/ignis-helpers/core';`,
      `export const read = (error: unknown): ApplicationError | undefined =>`,
      `  isApplicationError(error) ? error : undefined;`,
    );

    expect(result.output).toBe(
      lines(
        `import { ApplicationError } from '@venizia/ignis-helpers/core';`,
        `export const read = (error: unknown): ApplicationError | undefined =>`,
        `  ApplicationError.isApplicationError(error) ? error : undefined;`,
      ),
    );
    expect(result.manual).toEqual([]);
  });

  test('an `import type` of the class moves to the value import', () => {
    const result = rewrite(
      `import { isApplicationError, UrlBuilder } from '@venizia/ignis-helpers/core';`,
      `import type { ApplicationError } from '@venizia/ignis-helpers/core';`,
      `export const read = (error: unknown): ApplicationError | undefined =>`,
      `  isApplicationError(error) ? error : UrlBuilder.fail();`,
    );

    expect(result.output).toBe(
      lines(
        `import { ApplicationError, UrlBuilder } from '@venizia/ignis-helpers/core';`,
        `export const read = (error: unknown): ApplicationError | undefined =>`,
        `  ApplicationError.isApplicationError(error) ? error : UrlBuilder.fail();`,
      ),
    );
    expect(result.manual).toEqual([]);
  });

  test('a local function of a guard name, and one from another package, are left alone', () => {
    const local = lines(
      `const isClass = (value: unknown) => Boolean(value);`,
      `export const use = isClass(1);`,
    );
    const foreign = lines(
      `import { isPromiseLike } from 'somewhere-else';`,
      `export const use = isPromiseLike(1);`,
    );

    expect(rewrite(local).output).toBe(local);
    expect(rewrite(foreign).output).toBe(foreign);
  });

  test('a guard passed as a value, or re-exported, is listed with its line', () => {
    const source = lines(
      `import { isRedisHelper } from '@venizia/ignis-helpers';`,
      `export { isPromiseLike } from '@venizia/ignis-helpers';`,
      `export const all = [1].filter(isRedisHelper);`,
    );
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([2, 3]);
  });

  test.each([
    [
      'isApplicationError',
      'ApplicationError',
      '@venizia/ignis-helpers',
      '@venizia/ignis-helpers/core',
    ],
    ['isClass', 'ResolverUtility', '@venizia/ignis-kernel', '@venizia/ignis-inversion'],
  ])(
    '%s imported from two entry points: both imports go, one class stays',
    (name, owner, one, two) => {
      const result = rewrite(
        `import { ${name} } from '${one}';`,
        `import { ${name} as other } from '${two}';`,
        `export const use = (value: unknown) => [${name}(value), other(value)];`,
      );

      expect(result.output).toBe(
        lines(
          `import { ${owner} } from '${one}';`,
          `export const use = (value: unknown) => [${owner}.${name}(value), ${owner}.${name}(value)];`,
        ),
      );
      expect(result.manual).toEqual([]);
    },
  );

  test('an aliased import of one entry point is rewritten beside a class imported from another', () => {
    const result = rewrite(
      `import { ApplicationError } from '@venizia/ignis-helpers';`,
      `import { isApplicationError } from '@venizia/ignis-helpers/core';`,
      `export const use = (value: unknown) => isApplicationError(value) && ApplicationError;`,
    );

    expect(result.output).toBe(
      lines(
        `import { ApplicationError } from '@venizia/ignis-helpers';`,
        `export const use = (value: unknown) => ApplicationError.isApplicationError(value) && ApplicationError;`,
      ),
    );
    expect(result.manual).toEqual([]);
  });

  test.each([
    ['@venizia/ignis-helpers', 'isPromiseLike(value)'],
    ['@venizia/ignis-kernel', 'isClass(value)'],
    ['@venizia/ignis-helpers/common', 'ValueOrPromise<string>'],
  ])('an import = require of %s that reaches an old name is listed', (specifier, use) => {
    const source = lines(
      `import ignis = require('${specifier}');`,
      use.startsWith('Value')
        ? `export type TUse = ignis.${use};`
        : `export const use = (value: unknown) => ignis.${use};`,
    );
    const result = PublicNames.rewrite({ typescript: ts, fileName: 'file.cts', source });

    expect(result.output).toBe(source);
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([1]);
  });

  test('an import = require that reaches no old name, or another package, is not listed', () => {
    const source = lines(
      `import ignis = require('@venizia/ignis-helpers');`,
      `import other = require('type-fest');`,
      `export type TUse = other.ValueOf<ignis.TNullable<string>>;`,
    );

    expect(PublicNames.rewrite({ typescript: ts, fileName: 'file.cts', source }).manual).toEqual(
      [],
    );
  });

  test('types and guards of one file are rewritten in one run', () => {
    const result = rewrite(
      `import { isPromiseLike, type ValueOrPromise } from '@venizia/ignis-helpers';`,
      `export const is = (value: ValueOrPromise<number>) => isPromiseLike(value);`,
    );

    expect(result.output).toBe(
      lines(
        `import { Execution, type TValueOrPromise } from '@venizia/ignis-helpers';`,
        `export const is = (value: TValueOrPromise<number>) => Execution.isPromiseLike(value);`,
      ),
    );
  });

  test('a second run changes nothing', () => {
    const first = rewrite(
      `import { isClass, type TConstructor } from '@venizia/ignis-inversion';`,
      `export const is = (value: TConstructor<A>) => isClass(value);`,
    );

    expect(rewrite(first.output).changed).toBe(false);
  });

  test('the namespace-functions command carries the same guard rows', () => {
    const result = NamespaceFunctions.rewrite({
      typescript: ts,
      fileName: 'file.ts',
      source: lines(`import { isClass } from '@venizia/ignis';`, `isClass(1);`),
      mappings: GUARD_MAPPINGS,
    });

    expect(result.output).toContain('ResolverUtility.isClass(1);');
  });
});

describe('devz codemod public-names: members that moved to Parser', () => {
  /** A source where every line but the import holds one old use, and what the import and the uses become. */
  const KEPT: Array<[string, string[]]> = [
    ['ParseUtility', ['toNumber', 'toBoolean', 'toDelimitedArray', 'blankToUndefined']],
    ['RecordUtility', ['isObjectLike', 'isRecord', 'isPlainRecord', 'isPlainObject', 'read']],
    ['ErrorUtility', ['toError']],
  ];

  const LISTED = [
    'toInt',
    'toFloat',
    'keysToCamel',
    'toCamel',
    'isInt',
    'isFloat',
    'parseArrayToMapWithKey',
    'toTrimmed',
    'getDeepProperty',
    'getUID',
  ];

  /** The text of each line the codemod leaves to a person: it stays the same when the lines move. */
  const manualLines = (opts: { source: string; manual: Array<{ line: number }> }) => {
    return opts.manual.map((entry) => {
      return opts.source.split('\n')[entry.line - 1];
    });
  };

  test.each(
    KEPT.flatMap(([owner, members]) => {
      return members.map((member) => {
        return [owner, member];
      });
    }),
  )('%s.%s becomes the same member of Parser', (owner, member) => {
    for (const specifier of ['@venizia/ignis-helpers', '@venizia/ignis-helpers/core']) {
      const result = rewrite(
        `import { ${owner} } from '${specifier}';`,
        `export const use = ${owner}.${member}(value);`,
      );

      expect(result.output).toBe(
        lines(
          `import { Parser } from '${specifier}';`,
          `export const use = Parser.${member}(value);`,
        ),
      );
      expect(result.manual).toEqual([]);
    }
  });

  test.each(LISTED)('ParseUtility.%s is listed and the file is not changed', (member) => {
    const source = lines(
      `import { ParseUtility } from '@venizia/ignis-helpers';`,
      `export const use = ParseUtility.${member}({ input });`,
    );
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toEqual([
      { line: 2, note: expect.stringContaining(`ParseUtility.${member}`) },
    ]);
  });

  test('the three classes of one file become one Parser import', () => {
    const result = rewrite(
      `import {`,
      `  ErrorUtility,`,
      `  getError,`,
      `  ParseUtility,`,
      `  RecordUtility,`,
      `} from '@venizia/ignis-helpers';`,
      `export const a = ParseUtility.toNumber({ input });`,
      `export const b = RecordUtility.isRecord(input) ? getError({ message }) : undefined;`,
      `export const c = ErrorUtility.toError({ error });`,
    );

    expect(result.output).toBe(
      lines(
        `import {`,
        `  Parser,`,
        `  getError,`,
        `} from '@venizia/ignis-helpers';`,
        `export const a = Parser.toNumber({ input });`,
        `export const b = Parser.isRecord(input) ? getError({ message }) : undefined;`,
        `export const c = Parser.toError({ error });`,
      ),
    );
    expect(result.manual).toEqual([]);
  });

  test('classes imported from two entry points become one Parser import', () => {
    const result = rewrite(
      `import { ErrorUtility } from '@venizia/ignis-helpers';`,
      `import { RecordUtility, UrlBuilder } from '@venizia/ignis-helpers/core';`,
      `export const use = [ErrorUtility.toError({ error }), RecordUtility.isRecord(1), UrlBuilder];`,
    );

    expect(result.output).toBe(
      lines(
        `import { Parser } from '@venizia/ignis-helpers';`,
        `import { UrlBuilder } from '@venizia/ignis-helpers/core';`,
        `export const use = [Parser.toError({ error }), Parser.isRecord(1), UrlBuilder];`,
      ),
    );
  });

  test('a guard passed uncalled, an alias, an optional chain and a member read by its name are rewritten', () => {
    const result = rewrite(
      `import { ParseUtility as PU, RecordUtility as RU } from '@venizia/ignis-helpers/core';`,
      `export const all = values.filter(RU.isRecord).map(RU?.isPlainObject);`,
      `export const a = PU['toNumber']({ input });`,
      `export type TRead = ReturnType<typeof RU.read>;`,
    );

    expect(result.output).toBe(
      lines(
        `import { Parser } from '@venizia/ignis-helpers/core';`,
        `export const all = values.filter(Parser.isRecord).map(Parser?.isPlainObject);`,
        `export const a = Parser['toNumber']({ input });`,
        `export type TRead = ReturnType<typeof Parser.read>;`,
      ),
    );
    expect(result.manual).toEqual([]);
  });

  test.each([
    ['import type { ErrorUtility }', 'import type { Parser }', '@venizia/ignis'],
    ['import { type ErrorUtility }', 'import { type Parser }', '@venizia/ignis-helpers'],
    ['import { ErrorUtility }', 'import { Parser }', '@venizia/ignis'],
  ])('a type-only use keeps its import as it is: %s becomes %s from %s', (before, after, from) => {
    const result = rewrite(
      `${before} from '${from}';`,
      `export type TToError = typeof ErrorUtility.toError;`,
    );

    expect(result.output).toBe(
      lines(`${after} from '${from}';`, `export type TToError = typeof Parser.toError;`),
    );
  });

  test('a value use and a type-only use share one value import', () => {
    const result = rewrite(
      `import type { ErrorUtility } from '@venizia/ignis';`,
      `import { ParseUtility } from '@venizia/ignis-helpers';`,
      `export type TToError = typeof ErrorUtility.toError;`,
      `export const a = ParseUtility.toNumber({ input });`,
    );

    expect(result.output).toBe(
      lines(
        `import { Parser } from '@venizia/ignis-helpers';`,
        `export type TToError = typeof Parser.toError;`,
        `export const a = Parser.toNumber({ input });`,
      ),
    );
  });

  test('a namespace import follows, and its other uses are listed', () => {
    const result = rewrite(
      `import * as helpers from '@venizia/ignis-helpers';`,
      `export const a = values.filter(helpers.RecordUtility.isRecord);`,
      `export type TRead = typeof helpers.RecordUtility.read;`,
      `export const b = helpers.ParseUtility.toInt({ input });`,
      `export const c = helpers['ParseUtility'].toNumber({ input });`,
      `export const d = helpers.getError({ message });`,
    );

    expect(result.output).toBe(
      lines(
        `import * as helpers from '@venizia/ignis-helpers';`,
        `export const a = values.filter(helpers.Parser.isRecord);`,
        `export type TRead = typeof helpers.Parser.read;`,
        `export const b = helpers.ParseUtility.toInt({ input });`,
        `export const c = helpers['ParseUtility'].toNumber({ input });`,
        `export const d = helpers.getError({ message });`,
      ),
    );
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([4, 5]);
  });

  test('a file that keeps a listed member keeps the old import, and a second run lists the same lines', () => {
    const source = lines(
      `import {`,
      `  ParseUtility,`,
      `  RecordUtility,`,
      `  ErrorUtility,`,
      `} from '@venizia/ignis-helpers';`,
      `export const a = ParseUtility.toNumber({ input: ParseUtility.toInt({ input }) });`,
      `export const b = RecordUtility.isRecord(a) || ErrorUtility.toError({ error });`,
    );
    const first = rewrite(source);
    const second = rewrite(first.output);

    expect(first.output).toBe(
      lines(
        `import {`,
        `  ParseUtility,`,
        `  Parser,`,
        `} from '@venizia/ignis-helpers';`,
        `export const a = Parser.toNumber({ input: ParseUtility.toInt({ input }) });`,
        `export const b = Parser.isRecord(a) || Parser.toError({ error });`,
      ),
    );
    expect(first.manual).toHaveLength(1);
    expect(manualLines({ source, manual: first.manual })[0]).toContain('toInt');
    expect(second.changed).toBe(false);
    expect(
      second.manual.map((entry) => {
        return entry.note;
      }),
    ).toEqual(
      first.manual.map((entry) => {
        return entry.note;
      }),
    );
    expect(manualLines({ source: first.output, manual: second.manual })).toEqual([
      `export const a = Parser.toNumber({ input: ParseUtility.toInt({ input }) });`,
    ]);
  });

  test.each([
    ['a subclass', `export class Mine extends RecordUtility {}`],
    ['a re-export of the import', `export { RecordUtility };`],
    ['the class passed as a value', `spyOn(RecordUtility, 'read');`],
    ['a shorthand property', `export const all = { RecordUtility };`],
    ['a destructuring', `const { read } = RecordUtility;`],
    ['the class as a type', `export type TOwner = typeof RecordUtility;`],
    ['a computed member', `export const read = RecordUtility[name];`],
    ['an assigned member', `RecordUtility.read = () => 1;`],
    ['a member no table names', `RecordUtility.other();`],
  ])('%s is listed and keeps the import, while the other uses move', (_label, use) => {
    const result = rewrite(
      `import { RecordUtility } from '@venizia/ignis-helpers';`,
      use,
      `export const is = RecordUtility.isRecord(1);`,
    );

    expect(result.output).toBe(
      lines(
        `import { RecordUtility, Parser } from '@venizia/ignis-helpers';`,
        use,
        `export const is = Parser.isRecord(1);`,
      ),
    );
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([2]);

    const second = rewrite(result.output);

    expect(second.changed).toBe(false);
    expect(second.manual).toEqual(result.manual);
  });

  test('a re-export from the package and an import with no use are listed', () => {
    const source = lines(
      `import { ErrorUtility } from '@venizia/ignis-helpers';`,
      `export { RecordUtility, ParseUtility as Parse } from '@venizia/ignis-helpers/core';`,
      `export type { HrTimeUtility } from '@venizia/ignis';`,
    );
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(
      result.manual
        .map((entry) => {
          return entry.line;
        })
        .sort(),
    ).toEqual([1, 2, 2, 3]);
  });

  test('a comment in the braces keeps the old name there, listed on every run', () => {
    const source = lines(
      `import { ParseUtility /* numbers */ } from '@venizia/ignis-helpers';`,
      `export const a = ParseUtility.toNumber({ input });`,
    );
    const first = rewrite(source);
    const second = rewrite(first.output);

    expect(first.output).toBe(
      lines(
        `import { ParseUtility, Parser /* numbers */ } from '@venizia/ignis-helpers';`,
        `export const a = Parser.toNumber({ input });`,
      ),
    );
    expect(
      first.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([1]);
    expect(second.changed).toBe(false);
    expect(
      second.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([1]);
  });

  test('a parameter or local of the old name is not the class', () => {
    const result = rewrite(
      `import { ParseUtility } from '@venizia/ignis-helpers';`,
      `export const a = ParseUtility.toNumber({ input });`,
      `export const b = (ParseUtility: ILocal) => ParseUtility.toNumber({ input });`,
      `export const c = () => {`,
      `  const ParseUtility = own;`,
      `  return ParseUtility.toInt({ input });`,
      `};`,
    );

    expect(result.output).toBe(
      lines(
        `import { Parser } from '@venizia/ignis-helpers';`,
        `export const a = Parser.toNumber({ input });`,
        `export const b = (ParseUtility: ILocal) => ParseUtility.toNumber({ input });`,
        `export const c = () => {`,
        `  const ParseUtility = own;`,
        `  return ParseUtility.toInt({ input });`,
        `};`,
      ),
    );
    expect(result.manual).toEqual([]);
  });

  test.each([
    ['an import', `import { Parser } from 'htmlparser2';`],
    ['a type-only import', `import type { Parser } from '@venizia/ignis-helpers';`],
    ['a type-only export of the same name', `import { Parser } from '@venizia/ignis';`],
    ['a class', `class Parser {}`],
    ['a type', `type Parser = string;`],
    ['a local', `const read = (Parser: string) => Parser;`],
    ['a global', `export const own = new Parser();`],
  ])('the import is aliased where the file uses the name Parser for %s', (_label, own) => {
    const result = rewrite(
      `import { ParseUtility } from '@venizia/ignis-helpers';`,
      own,
      `export const a = ParseUtility.toNumber({ input });`,
    );

    expect(result.output).toBe(
      lines(
        `import { Parser as IgnisParser } from '@venizia/ignis-helpers';`,
        own,
        `export const a = IgnisParser.toNumber({ input });`,
      ),
    );
  });

  test('a name that is also taken gets another prefix, and a property called Parser takes none', () => {
    expect(
      rewrite(
        `import { ParseUtility } from '@venizia/ignis-helpers';`,
        `const [Parser, IgnisParser] = own;`,
        `export const a = ParseUtility.toNumber({ input });`,
      ).output,
    ).toContain(`import { Parser as IgnisIgnisParser } from '@venizia/ignis-helpers';`);
    expect(
      rewrite(
        `import { ParseUtility } from '@venizia/ignis-helpers';`,
        `export const own = { Parser: pdf.Parser };`,
        `export const a = ParseUtility.toNumber({ input });`,
      ).output,
    ).toContain(`import { Parser } from '@venizia/ignis-helpers';`);
  });

  test.each([
    ['Parser', 'Parser', ''],
    ['Parser as Read', 'Read', ''],
    ['Parser as IgnisParser', 'IgnisParser', `class Parser {}`],
  ])('an import of %s that is already there is used', (specifier, local, own) => {
    const result = rewrite(
      `import { ${specifier} } from '@venizia/ignis-helpers/core';`,
      `import { ErrorUtility } from '@venizia/ignis-helpers';`,
      own,
      `export const a = [${local}.isRecord(1), ErrorUtility.toError({ error })];`,
    );

    expect(result.output).toBe(
      lines(
        `import { ${specifier} } from '@venizia/ignis-helpers/core';`,
        own,
        `export const a = [${local}.isRecord(1), ${local}.toError({ error })];`,
      ),
    );
  });

  test('an import of Parser that a local hides is not used', () => {
    const result = rewrite(
      `import { ErrorUtility, Parser } from '@venizia/ignis-helpers';`,
      `export const a = (Parser: string) => ErrorUtility.toError({ error: Parser });`,
    );

    expect(result.output).toBe(
      lines(
        `import { Parser as IgnisParser, Parser } from '@venizia/ignis-helpers';`,
        `export const a = (Parser: string) => IgnisParser.toError({ error: Parser });`,
      ),
    );
  });

  test.each([
    [`class ParseUtility { static toNumber() {} }`, `ParseUtility.toNumber();`],
    [`import { RecordUtility } from './record.utility';`, `RecordUtility.isRecord(1);`],
    [`import { ErrorUtility } from 'somewhere-else';`, `ErrorUtility.toError({ error });`],
    [`import * as own from '@venizia/ignis-helpers-own';`, `own.ErrorUtility.toError({ error });`],
    [`import { getError } from '@venizia/ignis-helpers';`, `own.ParseUtility.toInt({ input });`],
    [
      `import { getError } from '@venizia/ignis-helpers'; // ParseUtility.toNumber`,
      `/** {@link RecordUtility.read} */ export const name = 'ErrorUtility.toError';`,
    ],
  ])('what is not the class is left alone: %s', (declaration, use) => {
    const source = lines(declaration, use);
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toEqual([]);
  });

  test('a project class whose name contains one of the names is left alone beside an IGNIS import', () => {
    const local = `import { ServerErrorUtility } from '@/utilities/server-error.utility';`;
    const use = `export const isHidden = ServerErrorUtility.isHidden({ error });`;
    const alone = lines(`import { getError } from '@venizia/ignis-helpers';`, local, use);

    expect(rewrite(alone).output).toBe(alone);
    expect(rewrite(alone).manual).toEqual([]);

    const beside = rewrite(
      `import { ErrorUtility } from '@venizia/ignis-helpers';`,
      local,
      use,
      `export const toServerError = ServerErrorUtility.toError({ error });`,
      `export const toError = ErrorUtility.toError({ error });`,
    );

    expect(beside.output).toBe(
      lines(
        `import { Parser } from '@venizia/ignis-helpers';`,
        local,
        use,
        `export const toServerError = ServerErrorUtility.toError({ error });`,
        `export const toError = Parser.toError({ error });`,
      ),
    );
    expect(beside.manual).toEqual([]);
  });

  test('a guard passed uncalled as a property value is rewritten', () => {
    const result = rewrite(
      `import * as helpers from '@venizia/ignis-helpers';`,
      `import { RecordUtility } from '@venizia/ignis-helpers/core';`,
      `export const options = { guard: RecordUtility.isRecord, isRecord: helpers.RecordUtility.isRecord };`,
    );

    expect(result.output).toBe(
      lines(
        `import * as helpers from '@venizia/ignis-helpers';`,
        `import { Parser } from '@venizia/ignis-helpers/core';`,
        `export const options = { guard: Parser.isRecord, isRecord: helpers.Parser.isRecord };`,
      ),
    );
    expect(result.manual).toEqual([]);
  });

  test('comments and strings of a rewritten file do not change', () => {
    const result = rewrite(
      `import { RecordUtility } from '@venizia/ignis-helpers';`,
      `// RecordUtility.isRecord narrows`,
      `export const name = 'RecordUtility.isRecord';`,
      `export const is = RecordUtility./* why */ isRecord(1);`,
    );

    expect(result.output).toBe(
      lines(
        `import { Parser } from '@venizia/ignis-helpers';`,
        `// RecordUtility.isRecord narrows`,
        `export const name = 'RecordUtility.isRecord';`,
        `export const is = Parser./* why */ isRecord(1);`,
      ),
    );
  });

  test('HrTimeUtility.getSeconds becomes PerformanceUtility.getSeconds, in the import that is there', () => {
    const result = rewrite(
      `import { HrTimeUtility, PerformanceUtility } from '@venizia/ignis-helpers';`,
      `export const took = HrTimeUtility.getSeconds() - PerformanceUtility.getCheckpoint();`,
    );

    expect(result.output).toBe(
      lines(
        `import { PerformanceUtility } from '@venizia/ignis-helpers';`,
        `export const took = PerformanceUtility.getSeconds() - PerformanceUtility.getCheckpoint();`,
      ),
    );
    expect(
      rewrite(
        `import { HrTimeUtility } from '@venizia/ignis-helpers';`,
        `export const now = HrTimeUtility.getSeconds;`,
      ).output,
    ).toBe(
      lines(
        `import { PerformanceUtility } from '@venizia/ignis-helpers';`,
        `export const now = PerformanceUtility.getSeconds;`,
      ),
    );
  });

  test('runWithTimeout is listed under every name of the class, so the order of the two codemods does not matter', () => {
    const source = lines(
      `import { Retry } from '@venizia/ignis-helpers';`,
      `export const a = Retry.run({ operation, execution });`,
      `export const b = Retry.runWithTimeout({ operation, timeoutMs, execution });`,
    );
    const result = rewrite(source);

    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([3]);
  });

  test('only runWithTimeout of RetryUtility is listed, the other members are renamed by class-renames', () => {
    const source = lines(
      `import { RetryUtility } from '@venizia/ignis-helpers';`,
      `export const a = RetryUtility.executeWithRetry({ operation, execution });`,
      `export const b = RetryUtility.runWithTimeout({ operation, timeoutMs, execution });`,
    );
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([3]);
  });

  test.each(['@venizia/ignis', '@venizia/ignis/mail'])(
    'the members folded into MailMessage are listed for the three old mail classes from %s',
    (specifier) => {
      const source = lines(
        `import { MailAddressUtility, MailHeaderUtility, MailBodyUtility } from '${specifier}';`,
        `export const a = MailAddressUtility.splitList({ value });`,
        `export const b = MailHeaderUtility.assert({ message });`,
        `export const c = MailBodyUtility.assertIsText({ message });`,
      );
      const result = rewrite(source);

      expect(result.output).toBe(source);
      expect(
        result.manual.map((entry) => {
          return entry.line;
        }),
      ).toEqual([2, 3, 4]);
    },
  );

  test.each(['@venizia/ignis-kernel', '@venizia/ignis'])(
    'only snakeToCamel of ModelUtility from %s is listed',
    (specifier) => {
      const source = lines(
        `import { ModelUtility } from '${specifier}';`,
        `import * as ignis from '${specifier}';`,
        `export const a = ModelUtility.toEntityId({ id });`,
        `export const b = ModelUtility.snakeToCamel({ shape });`,
        `export const c = ignis.ModelUtility.snakeToCamel({ shape });`,
        `export class Mine extends ModelUtility {}`,
        `export { ModelUtility } from '${specifier}';`,
      );
      const result = rewrite(source);

      expect(result.output).toBe(source);
      expect(
        result.manual.map((entry) => {
          return entry.line;
        }),
      ).toEqual([4, 5]);
    },
  );

  test('an import = require that reaches one of the classes is listed', () => {
    const source = lines(
      `import helpers = require('@venizia/ignis-helpers');`,
      `export const a = helpers.ParseUtility.toNumber({ input });`,
    );
    const result = PublicNames.rewrite({ typescript: ts, fileName: 'file.cts', source });

    expect(result.output).toBe(source);
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([1]);
  });

  test('a .tsx file is read as one', () => {
    const result = PublicNames.rewrite({
      typescript: ts,
      fileName: 'file.tsx',
      source: lines(
        `import { ParseUtility } from '@venizia/ignis-helpers/core';`,
        `export const View = () => <b title="ParseUtility">{ParseUtility.toNumber({ input })}</b>;`,
      ),
    });

    expect(result.output).toBe(
      lines(
        `import { Parser } from '@venizia/ignis-helpers/core';`,
        `export const View = () => <b title="ParseUtility">{Parser.toNumber({ input })}</b>;`,
      ),
    );
  });

  test.each([
    ['Parser', ''],
    ['Parser as IgnisParser', `class Parser {}`],
  ])('with env-get --numbers, in either order, one import of %s is written', (specifier, own) => {
    const source = lines(
      `import { AppEnvs, ParseUtility } from '@venizia/ignis-helpers';`,
      own,
      `export const a = AppEnvs.get<number>(KEY);`,
      `export const b = ParseUtility.toBoolean({ input });`,
    );

    const envGet = (text: string) => {
      return EnvGet.rewrite({ typescript: ts, fileName: 'file.ts', source: text, numbers: true })
        .output;
    };

    const local = specifier.split(' ').at(-1);

    const outputs = [envGet(rewrite(source).output), rewrite(envGet(source)).output];

    for (const output of outputs) {
      expect(output.match(/\bParser\b.* from /g)).toHaveLength(1);
      expect(output).toContain(specifier);
      expect(output).toContain(`=> ${local}.toNumber({ input: raw, orElse: ({ result }) =>`);
      expect(output).toContain(`= ${local}.toBoolean({ input });`);
      expect(output).not.toContain('ParseUtility');
    }
  });
});

describe('devz codemod public-names: the command', () => {
  let directory: string;
  let log: ReturnType<typeof spyOn>;

  beforeEach(() => {
    directory = mkdtempSync(join(process.env.TMPDIR ?? '.', 'public-names-'));
    execFileSync('git', ['init', '-q'], { cwd: directory });
    log = spyOn(CliOutput, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    log.mockRestore();
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  });

  const run = (...args: string[]) => {
    return CodemodCommand.run({ root: directory, args: ['public-names', '.', ...args] });
  };

  test.each(['RecordUtility.isRecord', 'ErrorUtility.toError', 'HrTimeUtility.getSeconds'])(
    'a file that only uses %s is read, written once, and then passes --check',
    async (use) => {
      const path = join(directory, 'a.ts');
      const [owner] = use.split('.');
      writeFileSync(
        path,
        `import { ${owner} } from '@venizia/ignis-helpers';\nexport const a = ${use};\n`,
      );
      execFileSync('git', ['add', '-A'], { cwd: directory });

      const result = await run('--check');
      expect(result).toBe(1);
      const result2 = await run('--write');
      expect(result2).toBe(0);
      expect(readFileSync(path, 'utf8')).not.toContain(owner);
      const result3 = await run('--check');
      expect(result3).toBe(0);
    },
  );

  test.each([
    ['ParseUtility', '@venizia/ignis-helpers', 'toInt'],
    ['ModelUtility', '@venizia/ignis-kernel', 'snakeToCamel'],
  ])(
    'a listed %s from %s keeps --check at 1, and the same line is printed',
    async (owner, from, member) => {
      const path = join(directory, 'a.ts');
      const source = `import { ${owner} } from '${from}';\nexport const a = ${owner}.${member}({});\n`;
      writeFileSync(path, source);
      execFileSync('git', ['add', '-A'], { cwd: directory });

      const result4 = await run('--check');
      expect(result4).toBe(1);
      const printed = log.mock.calls.filter((call: unknown[]) => {
        return String(call[0]).startsWith('manual  a.ts:2');
      });
      expect(printed).toHaveLength(1);

      const result5 = await run('--write');
      expect(result5).toBe(0);
      expect(readFileSync(path, 'utf8')).toBe(source);

      log.mockClear();
      const result6 = await run('--check');
      expect(result6).toBe(1);
      expect(log.mock.calls).toContainEqual(printed[0]);
    },
  );
});

describe('devz codemod public-names: members, further shapes', () => {
  const helpers = '@venizia/ignis-helpers';

  test.each([
    ['assigned with ||=', `ParseUtility.toNumber ||= other;`],
    ['deleted', `delete ParseUtility.toNumber;`],
    ['assigned in parentheses', `(ParseUtility.toNumber) = other;`],
  ])('a member %s is listed and not moved', (_title, use) => {
    const source = lines(`import { ParseUtility } from '${helpers}';`, use);
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([2]);
  });

  test.each([
    [
      'a class taken out of a namespace import',
      `import * as ignis from '${helpers}';`,
      `const { ParseUtility } = ignis;`,
    ],
    [
      'snakeToCamel taken out of ModelUtility',
      `import { ModelUtility } from '@venizia/ignis-kernel';`,
      `const { snakeToCamel } = ModelUtility;`,
    ],
  ])('%s is listed', (_title, first, second) => {
    const source = lines(first, second);
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(
      result.manual.map((entry) => {
        return entry.line;
      }),
    ).toEqual([2]);
  });

  test('export * as a name from a module that has the classes is left alone', () => {
    const source = `export * as helpers from '${helpers}';`;
    const result = rewrite(source);

    expect([result.output, result.manual]).toEqual([source, []]);
  });

  test('an inline type Parser beside a value gains no second import', () => {
    const result = rewrite(
      lines(
        `import { ParseUtility, type Parser } from '${helpers}';`,
        `export const a: typeof Parser.toNumber = ParseUtility.toNumber;`,
      ),
    );

    expect(result.output.match(/\bParser\b[^\n]* from /g)).toHaveLength(1);
    expect(result.output).not.toContain('ParseUtility');
  });

  test('a name taken by an import of something else is aliased', () => {
    const result = rewrite(
      lines(
        `import { X as Parser } from 'elsewhere';`,
        `import { ParseUtility } from '${helpers}';`,
        `export const a = [Parser, ParseUtility.toNumber({ input })];`,
      ),
    );

    expect(result.output).toContain('Parser as IgnisParser');
    expect(result.output).toContain('IgnisParser.toNumber({ input })');
  });

  test.each([
    ['a namespace import', `import * as ignis from '@venizia/ignis';`, 'file.ts'],
    ['an import = require', `import ignis = require('@venizia/ignis');`, 'file.cts'],
  ])('ModelUtility.toEntityId through %s is not listed as removed', (_title, first, fileName) => {
    const source = lines(first, `export const a = ignis.ModelUtility.toEntityId({ id });`);
    const result = PublicNames.rewrite({ typescript: ts, fileName, source });

    expect(result.output).toBe(source);
    expect(
      result.manual.filter((entry) => {
        return entry.note.includes('removed');
      }),
    ).toEqual([]);
  });

  test('a ModelUtility import that nothing uses is left alone', () => {
    const source = `import { ModelUtility } from '@venizia/ignis-kernel';`;
    const result = rewrite(source);

    expect([result.output, result.manual]).toEqual([source, []]);
  });

  test('a type-only Parser import already there serves a use in types', () => {
    const result = rewrite(
      lines(
        `import type { Parser } from '@venizia/ignis';`,
        `import type { ParseUtility } from '@venizia/ignis';`,
        `export type TRead = typeof ParseUtility.toNumber;`,
      ),
    );

    expect(result.output.match(/\bParser\b[^\n]* from /g)).toHaveLength(1);
    expect(result.output).toContain('typeof Parser.toNumber');
  });
});
