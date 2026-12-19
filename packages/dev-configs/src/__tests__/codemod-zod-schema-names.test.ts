import { afterEach, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { ZodSchemaNamesCommand } from '../cli/codemod/zod-schema-names';
import { CLIOutput } from '../common/cli-output';

const Z = "import { z } from 'zod';";

const ZOD = dirname(Bun.resolveSync('zod/package.json', resolve(__dirname, '../../../helpers')));

const TSCONFIG = {
  compilerOptions: {
    strict: true,
    target: 'ESNext',
    module: 'ESNext',
    moduleResolution: 'bundler',
    noEmit: true,
    skipLibCheck: true,
    types: [],
    paths: { zod: [ZOD] },
  },
  include: ['src', 'packages'],
  exclude: ['**/__tests__/**'],
};

const lines = (...text: string[]) => {
  return `${text.join('\n')}\n`;
};

let root = '';

let output: string[] = [];

const put = (files: Record<string, string>) => {
  const fileEntries = Object.entries(files);

  for (const [path, text] of fileEntries) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
};

const read = (path: string) => {
  return readFileSync(join(root, path), 'utf8');
};

const project = (files: Record<string, string>) => {
  put({
    'package.json': JSON.stringify({ name: 'app', private: true }),
    'tsconfig.json': JSON.stringify(TSCONFIG),
    ...files,
  });
  execFileSync('git', ['add', '-A'], { cwd: root });
};

const run = (...args: string[]) => {
  return ZodSchemaNamesCommand.run({ root, args });
};

/**
 * The parsed `lib` and `zod` files, kept for the whole file. Every test checks a fresh scratch project, and parsing the same
 * declaration files again took 0.4 s a test; the first test paid 1 s more and timed out on a busy CI machine.
 */
const parsedOutsideScratch = new Map<string, ts.SourceFile | undefined>();

const scratchHost = (options: ts.CompilerOptions) => {
  const host = ts.createCompilerHost(options);
  const getSourceFile = host.getSourceFile.bind(host);

  host.getSourceFile = (fileName, languageVersionOrOptions, ...rest) => {
    if (fileName.startsWith(join(process.cwd(), 'app_data'))) {
      return getSourceFile(fileName, languageVersionOrOptions, ...rest);
    }

    if (!parsedOutsideScratch.has(fileName)) {
      parsedOutsideScratch.set(
        fileName,
        getSourceFile(fileName, languageVersionOrOptions, ...rest),
      );
    }

    return parsedOutsideScratch.get(fileName);
  };

  return host;
};

/** The type errors of the scratch project, test files included. */
const typeErrors = () => {
  const files = execFileSync('git', ['ls-files', '*.ts'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((path) => {
      return path !== '';
    })
    .map((path) => {
      return join(root, path);
    });
  const parsed = ts.parseJsonConfigFileContent(TSCONFIG, ts.sys, root);
  const program = ts.createProgram(files, parsed.options, scratchHost(parsed.options));

  return ts.getPreEmitDiagnostics(program).map((error) => {
    return ts.flattenDiagnosticMessageText(error.messageText, ' ');
  });
};

const printed = () => {
  return output.join('\n');
};

beforeAll(() => {
  // Pays the one-time parse of `lib` and `zod` here, outside any test's own time limit.
  const scratch = join(process.cwd(), 'app_data');
  mkdirSync(scratch, { recursive: true });
  root = mkdtempSync(join(scratch, 'zod-names-warm-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  project({ 'src/warm.ts': lines(Z, 'export const warm = z.string();') });
  typeErrors();
  rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  const scratch = join(process.cwd(), 'app_data');
  mkdirSync(scratch, { recursive: true });
  root = mkdtempSync(join(scratch, 'zod-names-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  output = [];

  const methods: Array<'log' | 'warn' | 'error'> = ['log', 'warn', 'error'];

  for (const method of methods) {
    spyOn(CLIOutput, method).mockImplementation((...args) => {
      output.push(args.join(' '));
    });
  }
});

afterEach(() => {
  mock.restore();
  rmSync(root, { recursive: true, force: true });
});

describe('devz codemod zod-schema-names: renames', () => {
  test('renames a schema and its type in every file, comments kept', async () => {
    project({
      'src/user.ts': lines(
        Z,
        '// the user',
        'export const userSchema = z.object({ id: z.string() /* key */ });',
        'export type User = z.infer<typeof userSchema>;',
        'export const registry = { userSchema };',
      ),
      'src/index.ts': lines("export { userSchema, type User } from './user';"),
      'src/use.ts': lines(
        "import { userSchema, type User } from './index';",
        "import { userSchema as direct, registry } from './user';",
        "import * as all from './user';",
        "export const one: User = userSchema.parse({ id: 'userSchema' });",
        'export const two = [direct, registry.userSchema, all.userSchema];',
        'export const three: all.User = one;',
        'export const four = { userSchema };',
      ),
      'src/__tests__/use.ts': lines(
        "import { userSchema } from '../user';",
        'export const user = userSchema;',
      ),
    });

    const result = await run('--write', '--all');
    expect(result).toBe(0);

    expect(read('src/user.ts')).toBe(
      lines(
        Z,
        '// the user',
        'export const UserSchema = z.object({ id: z.string() /* key */ });',
        'export type TUser = z.infer<typeof UserSchema>;',
        'export const registry = { userSchema: UserSchema };',
      ),
    );
    expect(read('src/index.ts')).toBe(lines("export { UserSchema, type TUser } from './user';"));
    expect(read('src/use.ts')).toBe(
      lines(
        "import { UserSchema, type TUser } from './index';",
        "import { UserSchema as direct, registry } from './user';",
        "import * as all from './user';",
        "export const one: TUser = UserSchema.parse({ id: 'userSchema' });",
        'export const two = [direct, registry.userSchema, all.UserSchema];',
        'export const three: all.TUser = one;',
        'export const four = { userSchema: UserSchema };',
      ),
    );
    expect(read('src/__tests__/use.ts')).toBe(
      lines("import { UserSchema } from '../user';", 'export const user = UserSchema;'),
    );
    expect(typeErrors()).toEqual([]);
  });

  test('splits a name that a const and its type share', async () => {
    project({
      'src/user.ts': lines(
        Z,
        'export const User = z.object({});',
        'export type User = z.infer<typeof User>;',
        'export const parse = (value: unknown): User => User.parse(value);',
      ),
      'src/index.ts': lines("export { User } from './user';"),
      'src/both.ts': lines(
        "import { User } from './index';",
        'export const value: User = User.parse({});',
      ),
      'src/types.ts': lines(
        "import type { User } from './user';",
        'export type TList = User[];',
        'export type TShape = typeof User;',
      ),
      'src/values.ts': lines("import { User } from './user';", 'export const list = [User];'),
      'src/own.ts': lines(
        Z,
        'const Role = z.string();',
        'type Role = z.infer<typeof Role>;',
        'export { Role };',
      ),
    });

    const result2 = await run('--write', '--all');
    expect(result2).toBe(0);

    expect(read('src/user.ts')).toBe(
      lines(
        Z,
        'export const UserSchema = z.object({});',
        'export type TUser = z.infer<typeof UserSchema>;',
        'export const parse = (value: unknown): TUser => UserSchema.parse(value);',
      ),
    );
    expect(read('src/index.ts')).toBe(lines("export { UserSchema, type TUser } from './user';"));
    expect(read('src/both.ts')).toBe(
      lines(
        "import { UserSchema, type TUser } from './index';",
        'export const value: TUser = UserSchema.parse({});',
      ),
    );
    expect(read('src/types.ts')).toBe(
      lines(
        "import type { UserSchema, TUser } from './user';",
        'export type TList = TUser[];',
        'export type TShape = typeof UserSchema;',
      ),
    );
    expect(read('src/values.ts')).toBe(
      lines("import { UserSchema } from './user';", 'export const list = [UserSchema];'),
    );
    expect(read('src/own.ts')).toBe(
      lines(
        Z,
        'const RoleSchema = z.string();',
        'type TRole = z.infer<typeof RoleSchema>;',
        'export { RoleSchema, type TRole };',
      ),
    );
    expect(typeErrors()).toEqual([]);
  });

  test('names the two types of one schema by their side', async () => {
    project({
      'src/a.ts': lines(
        Z,
        'export const sale_order = z.string();',
        'export type SaleOrder = z.infer<typeof sale_order>;',
        'export type SaleOrderBody = z.input<typeof sale_order>;',
      ),
    });

    const result3 = await run('--write', '--all');
    expect(result3).toBe(0);
    expect(read('src/a.ts')).toBe(
      lines(
        Z,
        'export const SaleOrderSchema = z.string();',
        'export type TSaleOrder = z.infer<typeof SaleOrderSchema>;',
        'export type TSaleOrderInput = z.input<typeof SaleOrderSchema>;',
      ),
    );
    expect(typeErrors()).toEqual([]);
  });

  test('keeps a public name an export alias or a default export gives', async () => {
    project({
      'src/a.ts': lines(
        Z,
        'const user = z.string();',
        'const role = z.string();',
        'export { user as account };',
        'export default role;',
        'export const load = () => { const local = z.string(); return { local }; };',
        "export const lazy = async () => { const { account } = await import('./a'); return account; };",
      ),
      'src/b.ts': lines(
        "import role, { account } from './a';",
        'export const both = [role, account];',
      ),
    });

    const result4 = await run('--write', '--all');
    expect(result4).toBe(0);
    expect(read('src/a.ts')).toContain('export { UserSchema as account };');
    expect(read('src/a.ts')).toContain('export default RoleSchema;');
    expect(read('src/a.ts')).toContain('return { local: LocalSchema };');
    // The default import took the const's name, so it follows it; the aliased name stays.
    expect(read('src/b.ts')).toContain("import RoleSchema, { account } from './a';");
    expect(typeErrors()).toEqual([]);
  });

  test('is a dry run, then --check, and a second --write changes nothing', async () => {
    const source = lines(Z, 'export const user = z.string();');
    project({ 'src/a.ts': source });

    const result5 = await run();
    expect(result5).toBe(0);
    expect(printed()).toContain('src/a.ts:2  user -> UserSchema');
    expect(read('src/a.ts')).toBe(source);
    const result6 = await run('--check');
    expect(result6).toBe(1);
    const result7 = await run('--write', '--all');
    expect(result7).toBe(0);
    const result8 = await run('--check');
    expect(result8).toBe(0);
    output = [];
    const result9 = await run('--write', '--all');
    expect(result9).toBe(0);
    expect(printed()).toContain('0 file(s) changed, 0 name(s) renamed');
  });

  test('renames what the paths declare, wherever it is used, and leaves ignored names', async () => {
    project({
      'src/dto/a.ts': lines(
        Z,
        'export const user = z.string();',
        'export const kept = z.string();',
      ),
      'src/other.ts': lines(
        Z,
        "import { user } from './dto/a';",
        'export const role = z.string();',
        'export const used = user;',
      ),
    });

    const result10 = await run('src/dto', '--write', '--ignore', 'kept');
    expect(result10).toBe(0);
    expect(read('src/dto/a.ts')).toContain('const UserSchema');
    expect(read('src/dto/a.ts')).toContain('const kept');
    expect(read('src/other.ts')).toContain('export const used = UserSchema;');
    expect(read('src/other.ts')).toContain('export const role');
  });

  test('reads the project through a solution-style tsconfig and its path aliases', async () => {
    project({
      'tsconfig.json': JSON.stringify({ files: [], references: [{ path: './tsconfig.app.json' }] }),
      'tsconfig.app.json': JSON.stringify({
        compilerOptions: { ...TSCONFIG.compilerOptions, paths: { zod: [ZOD], '@/*': ['./src/*'] } },
        include: ['src'],
      }),
      'src/a.ts': lines(Z, 'export const user = z.string();'),
      'src/b.ts': lines("import { user } from '@/a';", 'export const used = user;'),
    });

    const result11 = await run('--write', '--all');
    expect(result11).toBe(0);
    expect(read('src/b.ts')).toBe(
      lines("import { UserSchema } from '@/a';", 'export const used = UserSchema;'),
    );
  });
});

describe('devz codemod zod-schema-names: what the rule reports', () => {
  test('renames exactly those names, as the rule would have them', async () => {
    project({
      'src/base.ts': lines(Z, 'export const BaseSchema = z.object({ id: z.string() });'),
      'src/a.ts': lines(
        "import { BaseSchema } from './base';",
        Z,
        'export const BASE_COPY = BaseSchema.extend({});',
        'export const OLD_SCHEMA = z.string();',
        'export const parsed = z.string().parse(String(1));',
        'export let loose = z.string();',
        'export const first = () => { const item = z.string(); return item; };',
        'export const second = () => { const item = z.number(); return item; };',
        '/** See {@link OLD_SCHEMA}. */',
        'export const copy = OLD_SCHEMA;',
      ),
      'src/__tests__/b.ts': lines(Z, 'export const untouched = z.string();'),
    });

    const result = await run('--write', '--all');
    expect(result).toBe(0);

    const renamed = read('src/a.ts');
    expect(renamed).toContain('const BaseCopySchema = BaseSchema.extend');
    expect(renamed).toContain('const OldSchema = z.string()');
    expect(renamed).toContain('const parsed =');
    expect(renamed).toContain('let loose =');
    expect(renamed.match(/const ItemSchema = z/g)).toHaveLength(2);
    expect(renamed).toContain('{@link OldSchema}');
    expect(renamed).toContain('export const copy = OldSchema;');
    expect(read('src/__tests__/b.ts')).toContain('untouched');
    expect(typeErrors()).toEqual([]);
  });

  test('keeps a byte order mark and CRLF line ends', async () => {
    const mark = String.fromCharCode(0xfeff);
    project({ 'src/a.ts': `${mark}${Z}\r\nexport const user = z.string();\r\n` });

    const result2 = await run('--write', '--all');
    expect(result2).toBe(0);
    expect(read('src/a.ts')).toBe(`${mark}${Z}\r\nexport const UserSchema = z.string();\r\n`);
  });
});

describe('devz codemod zod-schema-names: type names', () => {
  test('writes OrderType, and OrderInputType, when the T name is taken', async () => {
    project({
      'src/a.ts': lines(
        Z,
        'export interface TOrder { id: string }',
        'export type TOrderInput = number;',
        'export const OrderSchema = z.string();',
        'export type Order = z.infer<typeof OrderSchema>;',
        'export type OrderBody = z.input<typeof OrderSchema>;',
      ),
      'src/b.ts': lines("import type { Order } from './a';", 'export type TList = Order[];'),
    });

    const first = await run('--write', '--all');
    expect(first).toBe(0);
    expect(read('src/a.ts')).toContain('export type OrderType = z.infer<typeof OrderSchema>;');
    expect(read('src/a.ts')).toContain('export type OrderInputType = z.input<typeof OrderSchema>;');
    expect(read('src/b.ts')).toContain('export type TList = OrderType[];');
    expect(typeErrors()).toEqual([]);
    const check = await run('--check');
    expect(check).toBe(0);
  });

  test('writes OrderType when a barrel already exports the T name', async () => {
    project({
      'src/a.ts': lines(
        Z,
        'export const OrderSchema = z.string();',
        'export type Order = z.infer<typeof OrderSchema>;',
      ),
      'src/b.ts': lines('export type TOrder = number;'),
      'src/index.ts': lines("export * from './a';", "export * from './b';"),
    });

    const result = await run('--write', '--all');
    expect(result).toBe(0);
    expect(read('src/a.ts')).toContain('export type OrderType = ');
    expect(typeErrors()).toEqual([]);
  });

  test('gives the T name to the first of two types a barrel would clash', async () => {
    project({
      'src/a.ts': lines(
        Z,
        'export const OrderSchema = z.string();',
        'export type Order = z.infer<typeof OrderSchema>;',
      ),
      'src/b.ts': lines(
        Z,
        'const OrderSchema = z.number();',
        'export type OrderNumber = z.infer<typeof OrderSchema>;',
      ),
      'src/index.ts': lines("export * from './a';", "export * from './b';"),
    });

    const result = await run('--write', '--all');
    expect(result).toBe(0);
    expect(read('src/a.ts')).toContain('export type TOrder = ');
    expect(read('src/b.ts')).toContain('export type OrderType = ');
    expect(typeErrors()).toEqual([]);
    const check = await run('--check');
    expect(check).toBe(0);
  });

  test('renames one of two types that want one name and lists the other, on every run', async () => {
    project({
      'src/a.ts': lines(
        Z,
        'export const UserSchema = z.string();',
        'export type User = z.infer<typeof UserSchema>;',
        'export type UserOut = z.output<typeof UserSchema>;',
      ),
    });
    const expected = lines(
      Z,
      'export const UserSchema = z.string();',
      'export type TUser = z.infer<typeof UserSchema>;',
      'export type UserOut = z.output<typeof UserSchema>;',
    );

    const first = await run('--write', '--all');
    expect(first).toBe(0);
    expect(read('src/a.ts')).toBe(expected);
    expect(printed()).toContain('UserOut: "TUser" is wanted by User (src/a.ts:3) too');
    execFileSync('git', ['add', '-A'], { cwd: root });
    const second = await run('--write', '--all');
    expect(second).toBe(0);
    expect(read('src/a.ts')).toBe(expected);
  });

  test('lists a rival with one line that names who takes the name and where', async () => {
    project({
      'src/a.ts': lines(
        Z,
        "import { UserSchema, type UserOut } from './b';",
        'export type User = z.infer<typeof UserSchema>;',
        'export type TList = UserOut[];',
      ),
      'src/b.ts': lines(
        Z,
        'export const UserSchema = z.string();',
        'export type UserOut = z.output<typeof UserSchema>;',
      ),
    });

    const result = await run('--write', '--all');
    expect(result).toBe(0);
    expect(read('src/a.ts')).toContain('export type TUser = ');
    expect(
      output.filter((line) => {
        return line.startsWith('listed');
      }),
    ).toEqual(['listed  src/b.ts:3  UserOut: "TUser" is wanted by User (src/a.ts:3) too']);
    expect(typeErrors()).toEqual([]);
  });

  for (const schema of ['schema', 'schema2', 'schema_2']) {
    test(`lists a type of "${schema}", which names nothing, and renames the rest of its file`, async () => {
      project({
        'src/a.ts': lines(
          Z,
          `export const ${schema} = z.string();`,
          `export type Odd = z.infer<typeof ${schema}>;`,
          'export const lateOrderSchema2 = z.string();',
          'export type LateOrder = z.infer<typeof lateOrderSchema2>;',
        ),
      });

      const result = await run('--write', '--all');

      expect(result).toBe(0);
      expect(read('src/a.ts')).toBe(
        lines(
          Z,
          `export const ${schema} = z.string();`,
          `export type Odd = z.infer<typeof ${schema}>;`,
          'export const LateOrder2Schema = z.string();',
          'export type TLateOrder2 = z.infer<typeof LateOrder2Schema>;',
        ),
      );
      expect(printed()).toContain(`Odd: name the schema "${schema}" first`);
      expect(typeErrors()).toEqual([]);
    });
  }

  test('keeps the digits of a numbered schema with its name', async () => {
    project({
      'src/a.ts': lines(
        Z,
        'export const lateOrderSchema2 = z.string();',
        'export const SALE_ORDER_SCHEMA_3 = z.string();',
        'export type LateOrder = z.infer<typeof lateOrderSchema2>;',
      ),
    });

    const result = await run('--write', '--all');
    expect(result).toBe(0);
    expect(read('src/a.ts')).toBe(
      lines(
        Z,
        'export const LateOrder2Schema = z.string();',
        'export const SaleOrder3Schema = z.string();',
        'export type TLateOrder2 = z.infer<typeof LateOrder2Schema>;',
      ),
    );
    const check = await run('--check');
    expect(check).toBe(0);
  });

  test('renames a type of a module that is read as a value', async () => {
    project({
      'src/shared.ts': lines(
        Z,
        'export const CategorySchema = z.string();',
        'export type Category = z.infer<typeof CategorySchema>;',
      ),
      'src/b.ts': lines(
        "import * as shared from './shared';",
        'export const { CategorySchema, ...rest } = shared;',
        'export const keys = Object.keys(shared);',
        "export type TUse = import('./shared').Category;",
      ),
      'src/c.cjs': lines("const all = require('./shared');", 'module.exports = all;'),
    });

    const result = await run('--write', '--all');
    expect(result).toBe(0);
    expect(read('src/shared.ts')).toContain('export type TCategory = ');
    expect(read('src/b.ts')).toContain("export type TUse = import('./shared').TCategory;");
    expect(typeErrors()).toEqual([]);
  });
});

describe('devz codemod zod-schema-names: listed, never changed', () => {
  const unchanged = async (files: Record<string, string>, ...notes: string[]) => {
    project(files);
    const result = await run('--write', '--all');
    expect(result).toBe(0);

    for (const note of notes) {
      expect(printed()).toContain(note);
    }

    const fileEntries = Object.entries(files);

    for (const [path, text] of fileEntries) {
      expect(read(path)).toBe(text);
    }
  };

  test('a name nothing can be derived from, which --check counts', async () => {
    await unchanged(
      { 'src/a.ts': lines(Z, 'export const schema = z.string();') },
      'no name to derive',
    );
    const code = await run('--check');
    expect(code).toBe(1);
  });

  test('a new name already visible', async () => {
    await unchanged(
      {
        'src/a.ts': lines(Z, 'export const UserSchema = 1;', 'export const user = z.string();'),
        'src/b.ts': lines(Z, 'export const role = z.string();'),
        'src/c.ts': lines(
          "import { role } from './b';",
          'export const f = (RoleSchema: number) => [role, RoleSchema];',
        ),
      },
      '"UserSchema" is already visible',
      '"RoleSchema" is already visible',
    );
  });

  test('two names that would become one', async () => {
    await unchanged(
      {
        'src/a.ts': lines(Z, 'export const user = z.string();', 'export const USER = z.string();'),
      },
      'user: "UserSchema" is wanted by USER (src/a.ts:3) too',
      'USER: "UserSchema" is wanted by user (src/a.ts:2) too',
    );
  });

  test('two barrel exports that would clash', async () => {
    await unchanged(
      {
        'src/a.ts': lines(Z, 'export const user = z.string();'),
        'src/b.ts': lines('export const UserSchema = 1;'),
        'src/index.ts': lines("export * from './a';", "export * from './b';"),
      },
      'does not type-check',
    );
  });

  test('an export of a package others can install', async () => {
    await unchanged(
      {
        'package.json': JSON.stringify({ name: 'lib', exports: { '.': './dist/index.js' } }),
        'src/a.ts': lines(Z, 'export const user = z.string();'),
      },
      'code outside this repository may import',
    );
  });

  test('an export a sibling package reads from the built output', async () => {
    await unchanged(
      {
        'packages/shared/package.json': JSON.stringify({
          name: '@app/shared',
          private: true,
          types: './types.d.ts',
        }),
        'packages/shared/src/a.ts': lines(Z, 'export const user = z.string();'),
        'packages/api/src/b.ts': lines(
          "import { user } from '@app/shared';",
          'export const used = user;',
        ),
      },
      'packages/api/src/b.ts',
    );
  });

  test('an export a JavaScript file imports', async () => {
    await unchanged(
      {
        'src/a.ts': lines(Z, 'export const user = z.string();'),
        'src/b.js': lines("import { user } from './a';", 'export const used = user;'),
      },
      'src/b.js',
    );
  });

  test.each([
    ['a namespace passed on', "import * as all from './a';\nexport const list = Object.keys(all);"],
    [
      'a namespace read by a key',
      "import * as all from './a';\nexport const get = (key: 'user') => all[key];",
    ],
    ['a namespace re-export', "export * as all from './a';"],
    ['a dynamic import passed on', "export const load = () => import('./a');"],
  ])('an export of a module read as %s', async (_, use) => {
    await unchanged(
      { 'src/a.ts': lines(Z, 'export const user = z.string();'), 'src/b.ts': lines(use) },
      'its keys are the export names',
    );
  });

  test('a name read by a string', async () => {
    await unchanged(
      {
        'src/a.ts': lines(Z, 'export const user = z.string();'),
        'src/b.ts': lines("import * as all from './a';", "export const used = all['user'];"),
      },
      'read by a string',
    );
  });

  test('a shared name imported under another one', async () => {
    await unchanged(
      {
        'src/a.ts': lines(
          Z,
          'export const User = z.string();',
          'export type User = z.infer<typeof User>;',
        ),
        'src/b.ts': lines("import { User as Account } from './a';", 'export const used = Account;'),
      },
      'under another name',
    );
  });

  test('an export a require call reads', async () => {
    await unchanged(
      {
        'src/a.ts': lines(Z, 'export const user = z.string();'),
        'src/b.cjs': lines("const all = require('./a');", 'module.exports = all;'),
      },
      'src/b.cjs',
    );
  });

  test('an export a template file imports', async () => {
    await unchanged(
      {
        'src/a.ts': lines(Z, 'export const user = z.string();'),
        'src/B.vue': lines('<script setup>', "import { user } from './a';", '</script>'),
      },
      'a template file is not rewritten',
    );
  });

  test('an export a barrel of an installable package passes on', async () => {
    await unchanged(
      {
        'packages/lib/package.json': JSON.stringify({ name: 'lib', main: './dist/index.js' }),
        'packages/lib/src/index.ts': lines("export * from '../../../src/a';"),
        'src/a.ts': lines(Z, 'export const user = z.string();'),
      },
      'exported by lib',
    );
  });

  test('refuses a rename that reaches a file with local changes, whole', async () => {
    project({ 'src/a.ts': lines(Z, 'export const user = z.string();') });
    put({ 'src/b.ts': lines("import { user } from './a';", 'export const used = user;') });

    const result2 = await run('--write', '--all');
    expect(result2).toBe(1);
    expect(printed()).toContain('src/b.ts has local changes');
    expect(read('src/a.ts')).toContain('const user ');
    expect(read('src/b.ts')).toContain('used = user;');
  });

  test('a second --write over its own changes lists what never changes, not local changes', async () => {
    project({
      'src/a.ts': lines(
        Z,
        'export const UserSchema = 1;',
        'export const user = z.string();',
        'export const role = z.string();',
      ),
    });

    const first = await run('--write', '--all');
    expect(first).toBe(0);
    output = [];
    const second = await run('--write', '--all');
    expect(second).toBe(0);
    expect(printed()).toContain('"UserSchema" is already visible');
    expect(printed()).not.toContain('local changes');
  });

  test('--write needs a path or --all, and an unknown flag is refused', async () => {
    const result3 = await run('--write');
    expect(result3).toBe(2);
    const result4 = await run('--reverse');
    expect(result4).toBe(2);
    const result5 = await run('--ignore');
    expect(result5).toBe(2);
    const result6 = await run('--help');
    expect(result6).toBe(0);
  });
});
