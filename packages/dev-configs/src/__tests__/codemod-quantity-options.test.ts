import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { CodemodCommand } from '../cli/codemod';
import { QuantityOptionTable, QuantityOptionsCodemod } from '../cli/codemod/quantity-options';

/** A stand-in for the IGNIS option types: its declarations live under node_modules/@venizia, where the codemod looks. */
const HELPERS_STUB = `
export declare class DurationUnits {
  static readonly MILLISECOND = 'millisecond';
  static readonly SECOND = 'second';
  static readonly MINUTE = 'minute';
  static readonly HOUR = 'hour';
}
export declare class SizeUnits { static readonly BYTE = 'byte'; static readonly KILOBYTE = 'kilobyte'; }
export declare class HTTP { static readonly OK = 200; }
export interface IDuration { value: number; unit: 'millisecond' | 'second' | 'minute' | 'hour' }
export interface ISize { value: number; unit: 'byte' | 'kilobyte' }
export interface IOptions {
  timeout?: IDuration;
  /** Renamed timeout: refused at compile time only. */
  timeoutMs?: never;
  shutdownTimeout?: IDuration;
  idleTimeout?: IDuration;
  autocommit?: boolean | IDuration;
  expiresIn?: IDuration;
  maxSize?: ISize;
  maxBytes?: never;
  schedule?: readonly IDuration[];
  scheduleMs?: never;
  getDelay?: () => IDuration;
  getDelayMs?: never;
  tokenLength?: number;
  tokenBytes?: never;
  oldAndGone?: never;
  baseURL?: string;
  baseUrl?: never;
  /** A key that takes a number or an object. */
  delay?: number | IDuration;
}
export interface IRestore { timeout: IDuration; seconds?: never }
export interface IExpire { expiresIn: IDuration; seconds?: never }
export interface ISleep { duration: IDuration; ms?: never }
export declare function configure(opts: IOptions): void;
export declare function restore(opts: IRestore): void;
export declare function expire(opts: IExpire): void;
export declare function sleep(opts: ISleep): void;
export declare function compute(opts: IOptions): number;
export interface IMixed { cacheTTL?: IDuration; cacheTTLSeconds?: never; cacheTTLMs?: never }
export declare function mixed(opts: IMixed): void;
export declare function anyOf(opts: IRestore | IExpire): void;
export interface IA { timeout?: IDuration; ttl?: IDuration }
export interface IB { timeout?: IDuration; ttl?: IDuration }
export declare function unionOf(opts: IA | IB): void;
`;

/** A type of the project itself with the same key names: it must stay untouched. */
const OWN_TYPES = `
export interface IOwn { timeoutMs?: number; shutdownTimeout?: number }
export declare function own(opts: IOwn): void;
export declare function either(opts: import('@venizia/ignis-helpers').IOptions | IOwn): void;
`;

const FILE = '/virtual/src/file.ts';

/** A folder of the project that is called like an IGNIS one: it is not IGNIS. */
const LOOKALIKE = `
export interface ILook { timeout?: { value: number; unit: 'millisecond' }; timeoutMs?: never }
export declare function look(opts: ILook): void;
`;

const FILES = new Map<string, string>([
  ['/virtual/packages/helpers/index.d.ts', LOOKALIKE],
  ['/virtual/node_modules/@venizia/ignis-helpers/index.d.ts', HELPERS_STUB],
  ['/virtual/src/own.d.ts', OWN_TYPES],
]);

/** The parsed lib and stub files, shared by every program: parsing them again for each case is what costs the time. */
const PARSED = new Map<string, ts.SourceFile>();

/** A program over `source` and the stub packages: the checker answers what the contextual type of an object is. */
const programOf = (source: string) => {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    strict: true,
    noEmit: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const files = new Map(FILES).set(FILE, source);
  const originalGetSourceFile = host.getSourceFile.bind(host);

  host.fileExists = (name) => {
    return files.has(name) || ts.sys.fileExists(name);
  };

  host.readFile = (name) => {
    return files.get(name) ?? ts.sys.readFile(name);
  };

  host.getSourceFile = (name, languageVersion, ...rest) => {
    if (name === FILE) {
      return ts.createSourceFile(name, source, languageVersion, true);
    }

    const known = PARSED.get(name);

    if (known) {
      return known;
    }

    const text = files.get(name);
    const parsed =
      text === undefined
        ? originalGetSourceFile(name, languageVersion, ...rest)
        : ts.createSourceFile(name, text, languageVersion, true);

    if (parsed) {
      PARSED.set(name, parsed);
    }

    return parsed;
  };

  host.resolveModuleNameLiterals = (literals) => {
    return literals.map(({ text: name }) => {
      const resolvedFileName = name.startsWith('@venizia/')
        ? '/virtual/node_modules/@venizia/ignis-helpers/index.d.ts'
        : name === './own'
          ? '/virtual/src/own.d.ts'
          : name === './lookalike'
            ? '/virtual/packages/helpers/index.d.ts'
            : undefined;

      return {
        resolvedModule:
          resolvedFileName === undefined
            ? undefined
            : { resolvedFileName, extension: ts.Extension.Dts, isExternalLibraryImport: false },
      };
    });
  };

  const program = ts.createProgram({ rootNames: [FILE], options, host });
  const sourceFile = program.getSourceFile(FILE);

  if (!sourceFile) {
    throw new Error('the fixture file is not in the program');
  }

  return { sourceFile, checker: program.getTypeChecker() };
};

const rewrite = (source: string) => {
  return QuantityOptionsCodemod.rewrite({ typescript: ts, source, program: programOf(source) });
};

const IMPORT =
  "import { anyOf, compute, configure, expire, mixed, restore, sleep, unionOf } from '@venizia/ignis-helpers';\nimport { either, own } from './own';\nimport { look } from './lookalike';\n";

const DURATION_IMPORT = "import { DurationUnits } from '@venizia/ignis-helpers/common';\n";

const SIZE_IMPORT = "import { SizeUnits } from '@venizia/ignis-helpers/common';\n";

describe('devz codemod quantity-options: renamed keys', () => {
  test('a renamed key moves and its value is wrapped in the unit of the old name, with the import added', () => {
    const result = rewrite(`${IMPORT}configure({ timeoutMs: 5000 });\n`);

    expect(result.output).toBe(
      `${IMPORT}${DURATION_IMPORT}configure({ timeout: { value: 5000, unit: DurationUnits.MILLISECOND } });\n`,
    );
    expect(result.rewritten).toBe(1);
    expect(result.manual).toEqual([]);
  });

  test('a size key is wrapped in bytes', () => {
    const result = rewrite(`${IMPORT}configure({ maxBytes: 1024 });\n`);

    expect(result.output).toBe(
      `${IMPORT}${SIZE_IMPORT}configure({ maxSize: { value: 1024, unit: SizeUnits.BYTE } });\n`,
    );
  });

  test('a shorthand key keeps its variable as the value', () => {
    const result = rewrite(`${IMPORT}const ms = 250;\nsleep({ ms });\n`);

    expect(result.output).toBe(
      `${IMPORT}${DURATION_IMPORT}const ms = 250;\nsleep({ duration: { value: ms, unit: DurationUnits.MILLISECOND } });\n`,
    );
  });

  test('a number expression that is not a literal is wrapped too: the old name fixes its unit', () => {
    const result = rewrite(`${IMPORT}const base = 100;\nconfigure({ timeoutMs: base * 2 });\n`);

    expect(result.output).toContain(
      'timeout: { value: base * 2, unit: DurationUnits.MILLISECOND }',
    );
  });

  test('a value that can be undefined is listed and left', () => {
    const source = `${IMPORT}declare const maybe: number | undefined;\nconfigure({ timeoutMs: maybe });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toHaveLength(1);
    expect(result.manual[0].reason).toContain('"timeoutMs" is now "timeout"');
  });

  test('a list of numbers becomes a list of objects', () => {
    const result = rewrite(`${IMPORT}configure({ scheduleMs: [100, 200] });\n`);

    expect(result.output).toContain(
      'schedule: [{ value: 100, unit: DurationUnits.MILLISECOND }, { value: 200, unit: DurationUnits.MILLISECOND }]',
    );
  });

  test('a list with a spread is listed and left', () => {
    const source = `${IMPORT}declare const more: number[];\nconfigure({ scheduleMs: [100, ...more] });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toHaveLength(1);
  });

  test('a function value is listed and left', () => {
    const source = `${IMPORT}configure({ getDelayMs: () => 5 });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual[0].reason).toContain('"getDelayMs" is now "getDelay"');
  });

  test('a rename that keeps a plain number is only renamed, with no import', () => {
    const result = rewrite(`${IMPORT}configure({ tokenBytes: 32 });\n`);

    expect(result.output).toBe(`${IMPORT}configure({ tokenLength: 32 });\n`);
  });

  test('"seconds" goes to the key its option has: timeout here, expiresIn there', () => {
    const result = rewrite(`${IMPORT}restore({ seconds: 5 });\nexpire({ seconds: 60 });\n`);

    expect(result.output).toContain(
      'restore({ timeout: { value: 5, unit: DurationUnits.SECOND } })',
    );
    expect(result.output).toContain(
      'expire({ expiresIn: { value: 60, unit: DurationUnits.SECOND } })',
    );
  });

  test('an old key the table has no row for is listed and left', () => {
    const source = `${IMPORT}configure({ oldAndGone: undefined });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual[0].reason).toContain('"oldAndGone" is an old option name');
  });

  test('the line for a key with no row is right for a plain string too', () => {
    const result = rewrite(`${IMPORT}configure({ baseUrl: 'https://api.example.com' });\n`);

    expect(result.manual[0].reason).toContain('"baseUrl" is an old option name');
    expect(result.manual[0].reason).not.toContain('give the new key a { value, unit } by hand');
    expect(result.manual[0].reason).toContain('only if the new option is a quantity');
  });

  test('an option inside the value is rewritten in the same pass', () => {
    const result = rewrite(`${IMPORT}configure({ timeoutMs: compute({ maxBytes: 10 }) });\n`);

    expect(result.output).toContain(
      'timeout: { value: compute({ maxSize: { value: 10, unit: SizeUnits.BYTE } }), unit: DurationUnits.MILLISECOND }',
    );
    expect(result.output).toContain(
      "import { DurationUnits, SizeUnits } from '@venizia/ignis-helpers/common';",
    );
  });
});

describe('devz codemod quantity-options: keys that kept their name', () => {
  test('a number literal is wrapped in the unit that key had', () => {
    const result = rewrite(
      `${IMPORT}configure({ shutdownTimeout: 15_000, idleTimeout: 30, maxSize: 1048576 });\n`,
    );

    expect(result.output).toContain(
      'shutdownTimeout: { value: 15_000, unit: DurationUnits.MILLISECOND }',
    );
    expect(result.output).toContain('idleTimeout: { value: 30, unit: DurationUnits.SECOND }');
    expect(result.output).toContain('maxSize: { value: 1048576, unit: SizeUnits.BYTE }');
  });

  test('a variable is listed and left: its unit is not in the code', () => {
    const source = `${IMPORT}declare const wait: number;\nconfigure({ shutdownTimeout: wait });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toHaveLength(1);
    expect(result.manual[0].reason).toContain('"shutdownTimeout" now takes a { value, unit }');
  });

  test('a key whose old unit varied is listed, never guessed', () => {
    const source = `${IMPORT}configure({ expiresIn: 3600 });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual[0].reason).toContain('had no one unit');
  });

  test('a boolean, an object already in the new shape and a key that still takes a number are left alone', () => {
    const source = `${IMPORT}configure({ autocommit: true, shutdownTimeout: { value: 1, unit: 'second' }, delay: 5 });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toEqual([]);
  });

  test('a number where a boolean or an object is allowed is wrapped', () => {
    const result = rewrite(`${IMPORT}configure({ autocommit: 5000 });\n`);

    expect(result.output).toContain('autocommit: { value: 5000, unit: DurationUnits.MILLISECOND }');
  });
});

describe('devz codemod quantity-options: what it leaves alone', () => {
  test('an option type of the project, with the same key names, is not touched', () => {
    const source = `${IMPORT}own({ timeoutMs: 5000, shutdownTimeout: 15000 });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.changed).toBe(false);
    expect(result.manual).toEqual([]);
  });

  test('an object with no contextual type is not touched', () => {
    const source = 'const config = { timeoutMs: 5000, maxBytes: 1 };\nexport { config };\n';

    expect(rewrite(source).output).toBe(source);
  });

  test('three levels of nested options give one consistent edit and nothing is listed on the second run', () => {
    const first = rewrite(
      `${IMPORT}configure({ timeoutMs: compute({ timeoutMs: compute({ maxBytes: 1, shutdownTimeout: 2 }), maxBytes: 3 }) });\n`,
    );

    expect(first.output).toContain(
      'timeout: { value: compute({ timeout: { value: compute({ maxSize: { value: 1, unit: SizeUnits.BYTE }, shutdownTimeout: { value: 2, unit: DurationUnits.MILLISECOND } }), unit: DurationUnits.MILLISECOND }, maxSize: { value: 3, unit: SizeUnits.BYTE } }), unit: DurationUnits.MILLISECOND }',
    );

    const second = rewrite(first.output);

    expect(second.changed).toBe(false);
    expect(second.manual).toEqual([]);
  });

  test('a second run on a file with a rewritten and a listed option lists only the one left', () => {
    const first = rewrite(
      `${IMPORT}declare const wait: number;\nconfigure({ timeoutMs: 5, shutdownTimeout: wait });\n`,
    );
    const second = rewrite(first.output);

    expect(first.manual).toHaveLength(1);
    expect(second.changed).toBe(false);
    expect(second.manual).toHaveLength(1);
  });

  test('a second run changes nothing', () => {
    const first = rewrite(
      `${IMPORT}configure({ timeoutMs: 5, maxBytes: 9, shutdownTimeout: 1000, scheduleMs: [1] });\nsleep({ ms: 3 });\n`,
    );
    const second = rewrite(first.output);

    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);
    expect(second.output).toBe(first.output);
    expect(second.manual).toEqual([]);
  });
});

describe('devz codemod quantity-options: review findings', () => {
  test('a key renamed by hand keeps the unit of the old key', () => {
    const result = rewrite(`${IMPORT}restore({ timeout: 5 });\n`);

    expect(result.output).toContain('timeout: { value: 5, unit: DurationUnits.SECOND }');
  });

  test('a key that replaces old keys of different units is listed and left', () => {
    const source = `${IMPORT}mixed({ cacheTTL: 60 });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual[0].reason).toContain('replaces old keys of different units');
  });

  test('an object that may be a type of the project is left alone', () => {
    const source = `${IMPORT}either({ timeoutMs: 5, shutdownTimeout: 1000 });\n`;

    expect(rewrite(source).output).toBe(source);
  });

  test('an object checked against two IGNIS types is listed, not guessed', () => {
    const source = `${IMPORT}anyOf({ seconds: 60 });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual[0].reason).toContain('more than one IGNIS option type');
  });

  test('a folder of the project called like an IGNIS package is not IGNIS', () => {
    const source = `${IMPORT}look({ timeoutMs: 5 });\n`;

    expect(rewrite(source).output).toBe(source);
  });

  test('a comment between the key and the value, and one inside a list, stay', () => {
    const result = rewrite(
      `${IMPORT}configure({ timeoutMs: /* five seconds */ 5000 });\nconfigure({ scheduleMs: [\n  100, // first\n  200,\n] });\n`,
    );

    expect(result.output).toContain('timeout: /* five seconds */ { value: 5000');
    expect(result.output).toContain('unit: DurationUnits.MILLISECOND }, // first');
  });

  test('a key the object already has is not written twice', () => {
    const source = `${IMPORT}configure({ timeout: { value: 1, unit: 'second' }, timeoutMs: 5 });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual[0].reason).toContain('merge them by hand');
  });

  test('a shorthand and a value that can be undefined at a key that kept its name are listed', () => {
    const source = `${IMPORT}declare const wait: number;\ndeclare const maybe: number | undefined;\nconfigure({ shutdownTimeout: wait, idleTimeout: maybe });\nconst shutdownTimeout = 5;\nconfigure({ shutdownTimeout });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toHaveLength(3);
  });

  test('the count holds the options inside the value too', () => {
    const result = rewrite(`${IMPORT}configure({ timeoutMs: compute({ maxBytes: 10 }) });\n`);

    expect(result.rewritten).toBe(2);
  });

  test('with no import in the file, the new one goes after a directive and before the code', () => {
    const result = rewrite(
      "'use client';\ndeclare function configure(opts: import('@venizia/ignis-helpers').IOptions): void;\nconfigure({ timeoutMs: 5 });\n",
    );

    expect(
      result.output.startsWith(
        "'use client';\nimport { DurationUnits } from '@venizia/ignis-helpers/common';\n\ndeclare function",
      ),
    ).toBe(true);
  });
});

describe('devz codemod quantity-options: second review', () => {
  test('a union of two IGNIS types lists a number, and leaves a { value, unit } alone', () => {
    const quiet = `${IMPORT}unionOf({ timeout: { value: 5, unit: 'second' } });\n`;
    const loud = `${IMPORT}unionOf({ timeout: 5, ttl: 7 });\n`;

    expect(rewrite(quiet).manual).toHaveLength(0);
    expect(rewrite(loud).manual).toHaveLength(2);
    expect(rewrite(loud).output).toBe(loud);
  });

  test('a negative number is listed, never wrapped', () => {
    const source = `${IMPORT}configure({ timeoutMs: -1, shutdownTimeout: -5, scheduleMs: [10, -1] });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toHaveLength(3);
  });

  test('a method or an accessor at an old key is listed', () => {
    const source = `${IMPORT}configure({ getDelayMs() { return 500; }, get timeoutMs() { return 5; } });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toHaveLength(2);
  });

  test('an accessor at a key that is not a quantity gets advice that fits it', () => {
    const source = `${IMPORT}configure({ get baseUrl() { return 'https://api.example.com'; } });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual[0].reason).toContain('only if the new option is a quantity');
    expect(result.manual[0].reason).not.toContain('takes a { value, unit } now');
  });

  test('a list renamed by hand is listed', () => {
    const source = `${IMPORT}configure({ schedule: [100, 200] });\n`;
    const result = rewrite(source);

    expect(result.output).toBe(source);
    expect(result.manual).toHaveLength(1);
  });
});

describe('devz codemod quantity-options: imports', () => {
  test('an existing import of the unit class is used, under its alias', () => {
    const result = rewrite(
      `${IMPORT}import { DurationUnits as Time } from '@venizia/ignis-helpers/common';\nconfigure({ timeoutMs: 5 });\n`,
    );

    expect(result.output).toContain('unit: Time.MILLISECOND');
    expect(result.output.match(/import \{[^}]*DurationUnits/g)).toHaveLength(1);
  });

  test('a value import from the common entry gets the unit class in its braces', () => {
    const result = rewrite(
      `${IMPORT}import { HTTP } from '@venizia/ignis-helpers/common';\nconfigure({ timeoutMs: 5 });\n`,
    );

    expect(result.output).toContain(
      "import { HTTP, DurationUnits } from '@venizia/ignis-helpers/common';",
    );
  });

  test('both unit classes arrive in one new import', () => {
    const result = rewrite(`${IMPORT}configure({ timeoutMs: 5, maxBytes: 9 });\n`);

    expect(result.output).toContain(
      "import { DurationUnits, SizeUnits } from '@venizia/ignis-helpers/common';",
    );
  });

  test('a file with no change gets no import', () => {
    const source = `${IMPORT}configure({ tokenBytes: 1 });\n`;

    expect(rewrite(source).output).not.toContain('DurationUnits');
  });
});

describe('devz codemod quantity-options: the table', () => {
  /** Every key IGNIS retired with a "Renamed x" note in its type has a row, so the codemod and the types cannot drift. */
  test('has a row for every retired quantity key the IGNIS types document', () => {
    let root = process.cwd();

    while (!existsSync(join(root, 'packages', 'helpers')) && dirname(root) !== root) {
      root = dirname(root);
    }

    const packages = join(root, 'packages');
    const sources = new Bun.Glob('*/src/**/*.ts').scanSync({ cwd: packages, absolute: true });
    const retired: Array<{ oldKey: string; newKey: string }> = [];

    for (const file of sources) {
      if (/__tests__|\.test\.ts$/.test(file)) {
        continue;
      }

      const text = readFileSync(file, 'utf8');
      const declarations = text.matchAll(/(\w+)\??: never;/g);

      for (const declaration of declarations) {
        const before = text.slice(0, declaration.index);
        const note = before.slice(before.lastIndexOf('/**'));
        const renamed = /Renamed `(\w+)`/.exec(note);

        if (renamed && !note.includes('*/\n\n')) {
          retired.push({ oldKey: declaration[1], newKey: renamed[1] });
        }
      }
    }

    const missing = retired.filter(({ oldKey, newKey }) => {
      return !QuantityOptionTable.RENAMED.some((row) => {
        return row.oldKey === oldKey && row.newKey === newKey;
      });
    });

    expect(retired.length).toBeGreaterThan(10);
    expect(missing).toEqual([]);
  });

  test('keeps a key out of the kept table when two options had it in different units', () => {
    for (const key of ['expiresIn', 'ttl', 'interval', 'duration', 'cacheTTL']) {
      expect(QuantityOptionTable.KEPT.has(key)).toBe(false);
    }
  });
});

describe('devz codemod quantity-options: the command', () => {
  test('is listed and is not reversible', async () => {
    const code = await CodemodCommand.run({
      root: process.cwd(),
      args: ['quantity-options', '--reverse'],
    });

    expect(code).toBe(2);
  });

  test('--write with --check, an unknown option and --all with a path are refused', async () => {
    const both = await CodemodCommand.run({
      root: process.cwd(),
      args: ['quantity-options', '--write', '--check', 'src'],
    });
    const unknown = await CodemodCommand.run({
      root: process.cwd(),
      args: ['quantity-options', '--nope'],
    });
    const all = await CodemodCommand.run({
      root: process.cwd(),
      args: ['quantity-options', '--write', '--all', 'src'],
    });

    expect([both, unknown, all]).toEqual([2, 2, 2]);
  });

  test('--write without a path is refused', async () => {
    const code = await CodemodCommand.run({
      root: process.cwd(),
      args: ['quantity-options', '--write'],
    });

    expect(code).toBe(2);
  });
});
