import { describe, expect, test } from 'bun:test';
import type { IZodSchemaConventionOptions } from '../linters/house';
import { ZodSchemaConventionRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = ZodSchemaConventionRule.NAME;

interface IZodResult {
  messages: string[];
  fixed: string;
}

/** Many snippets in one lint run: the messages and the fixed text of each, in the order of the snippets. */
const lintMany = (opts: {
  codes: string[];
  options?: IZodSchemaConventionOptions;
  directory?: string;
}): IZodResult[] => {
  const results = LintFixture.batch({
    codes: opts.codes,
    rules: { [NAME]: ZodSchemaConventionRule.build(opts.options ?? {}) },
    isolated: true,
    fix: true,
    directory: opts.directory,
  });

  return results.map((result) => {
    return {
      messages: result.findings
        .filter((finding) => {
          return finding.rule === NAME;
        })
        .map((finding) => {
          return finding.message;
        }),
      fixed: result.fixed,
    };
  });
};

const lintOne = (opts: {
  code: string;
  options?: IZodSchemaConventionOptions;
  directory?: string;
}): IZodResult => {
  return lintMany({ ...opts, codes: [opts.code] })[0] ?? { messages: [], fixed: '' };
};

/** A table of rows, each lint-checked in one run: `[label, row, result]` for `test.each`. */
const table = (opts: {
  rows: string[][];
  code: (row: string[]) => string;
  options?: IZodSchemaConventionOptions;
  directory?: string;
}) => {
  const results = lintMany({
    codes: opts.rows.map((row) => {
      return opts.code(row);
    }),
    options: opts.options,
    directory: opts.directory,
  });

  return opts.rows.map((row, index) => {
    return [row[0] ?? '', row, results[index] ?? { messages: [], fixed: '' }] as const;
  });
};

const cell = (row: string[], index: number) => {
  return row[index] ?? '';
};

const Z = "import { z } from 'zod';\n";

const withZ = (row: string[]) => {
  return Z + cell(row, 1);
};

const named = (name: string, expected: string) => {
  return `A const that holds a zod schema is PascalCase and ends in \`Schema\`: \`${name} → ${expected}\`.`;
};

describe('@venizia/zod-schema-convention: schema names', () => {
  const REPORTED = table({
    rows: [
      ['camelCase', 'const user = z.object({});', 'user', 'UserSchema'],
      ['camelCase with the suffix', 'const userSchema = z.object({});', 'userSchema', 'UserSchema'],
      ['upper case', 'const SALE_ORDER = z.string();', 'SALE_ORDER', 'SaleOrderSchema'],
      ['the old suffix', 'const USER_SCHEMA = z.string();', 'USER_SCHEMA', 'UserSchema'],
      ['PascalCase without the suffix', 'const User = z.string();', 'User', 'UserSchema'],
      [
        'a local const',
        'function f() { const user = z.string(); return user; }',
        'user',
        'UserSchema',
      ],
      ['a bare name', 'const schema = z.string();', 'schema', '<What>Schema'],
      [
        'a numbered name',
        'const lateOrderSchema2 = z.string();',
        'lateOrderSchema2',
        'LateOrder2Schema',
      ],
      [
        'a numbered upper-case name',
        'const SALE_ORDER_SCHEMA_2 = z.string();',
        'SALE_ORDER_SCHEMA_2',
        'SaleOrder2Schema',
      ],
      ['a number alone', 'const schema2 = z.string();', 'schema2', '<What>2Schema'],
    ],
    code: withZ,
  });

  test.each(REPORTED)('reports %s', (_label, row, result) => {
    expect(result.messages).toEqual([named(cell(row, 2), cell(row, 3))]);
  });

  const FOLLOWED = table({
    rows: [
      ['another const of the file', 'const ASchema = z.object({}); const b = ASchema.extend({});'],
      ['a chain of consts', 'const ASchema = z.object({}); const b = ASchema.pick({});'],
      [
        'any method of a local schema',
        'const ASchema = z.object({}); const b = ASchema.nullable();',
      ],
      ['an array of a local schema', 'const ASchema = z.string(); const b = ASchema.array();'],
      [
        "an imported schema's extend",
        "import { BaseSchema } from './base';\nconst b = BaseSchema.extend({});",
      ],
      [
        'an imported upper-case schema',
        "import { BASE_SCHEMA } from './base';\nconst b = BASE_SCHEMA.omit({});",
      ],
    ],
    code: withZ,
  });

  test.each(FOLLOWED)('follows %s', (_label, _row, result) => {
    expect(result.messages).toEqual([named('b', 'BSchema')]);
  });

  const KNOWN = table({
    rows: [
      ['z of hono', "import { z } from '@hono/zod-openapi';\nconst b = z.object({}).openapi({});"],
      [
        'a refined z of hono',
        "import { z } from '@hono/zod-openapi';\nconst b = z.string().refine(isDate);",
      ],
      ['zod/mini', "import * as z from 'zod/mini';\nconst b = z.object({});"],
      ['an alias', "import { z as s } from 'zod/v4';\nconst b = s.object({});"],
    ],
    code: (row) => {
      return cell(row, 1);
    },
  });

  test.each(KNOWN)('knows %s', (_label, _row, result) => {
    expect(result.messages).toEqual([named('b', 'BSchema')]);
  });

  const SILENT = table({
    rows: [
      ['the form it asks for', 'const UserSchema = z.object({});'],
      ['a parsed value', "const user = z.string().parse('a');"],
      [
        'a value parsed by a local schema',
        'const ASchema = z.string(); const a = ASchema.parse(1);',
      ],
      ['a part of a schema', 'const shape = z.object({}).shape;'],
      ['a let', 'let user = z.string();'],
      [
        'another call on an import',
        "import { BaseSchema } from './base';\nconst a = BaseSchema.describeIt();",
      ],
      [
        'an import under another name',
        "import { base } from './base';\nconst a = base.extend({});",
      ],
      ['a member', 'const a = this.schema.extend({});'],
      [
        'a route of hono',
        "import { createRoute } from '@hono/zod-openapi';\nconst route = createRoute({});",
      ],
      ['a const that refers to itself', 'const a = a.extend({});'],
      ['an implemented function', 'const f = z.function({ input: [] }).implement(() => 1);'],
      ['an asynchronously implemented function', 'const f = z.function({}).implementAsync(run);'],
      ['the values of an enum', "const values = z.enum(['a']).enum;"],
      ['the metadata read back', 'const ASchema = z.string(); const info = ASchema.meta();'],
      ['a regex of zod', 'const isEmail = z.regexes.email.test(text);'],
      ["a class of zod's", "import { ZodError } from 'zod';\nconst error = ZodError.create([]);"],
      ["a class of zod's through z", 'const error = z.ZodError.create([]);'],
      [
        'a bare Schema of another library',
        "import { Schema } from 'effect';\nconst joined = Schema.extend(A, B);",
      ],
      [
        'what a function answers',
        "import { getSchema } from './base';\nconst a = getSchema().extend({});",
      ],
      [
        'a derivation after another call',
        "import { BaseSchema } from './base';\nconst a = BaseSchema.build().extend({});",
      ],
    ],
    code: withZ,
  });

  test.each(SILENT)('says nothing on %s', (_label, _row, result) => {
    expect(result.messages).toEqual([]);
  });

  const STILL = table({
    rows: [
      ['an enum', "const b = z.enum(['a']);"],
      ['metadata set on a schema', "const b = z.string().meta({ id: 'b' });"],
    ],
    code: withZ,
  });

  test.each(STILL)('still follows %s', (_label, _row, result) => {
    expect(result.messages).toEqual([named('b', 'BSchema')]);
  });

  test('is off with schemaName: false, and skips an ignored name', () => {
    const code = `${Z}const user = z.string();`;

    expect(lintOne({ code, options: { schemaName: false } }).messages).toEqual([]);
    expect(lintOne({ code, options: { ignore: ['user'] } }).messages).toEqual([]);
  });

  test('skips tests unless told otherwise', () => {
    const code = `${Z}const user = z.string();`;

    expect(lintOne({ code, directory: 'src/__tests__' }).messages).toEqual([]);
    expect(
      lintOne({ code, options: { ignoreTests: false }, directory: 'src/__tests__' }).messages,
    ).toHaveLength(1);
  });
});

describe('@venizia/zod-schema-convention: inferred types', () => {
  const typedCode = (opts: { name: string; kind: string; schema?: string }) => {
    return `${Z}type ${opts.name} = z.${opts.kind}<typeof ${opts.schema ?? 'SaleOrderReplySchema'}>;`;
  };

  const ACCEPTED = table({
    rows: [
      ['TSaleOrderReply', 'infer'],
      ['SaleOrderReplyType', 'output'],
      ['TSaleOrderReplyInput', 'input'],
      ['SaleOrderReplyInputType', 'input'],
      ['TSaleOrderReplyOutput', 'infer'],
      ['SaleOrderReplyOutputType', 'output'],
    ],
    code: (row) => {
      return typedCode({ name: cell(row, 0), kind: cell(row, 1) });
    },
  });

  test.each(ACCEPTED)('accepts %s from z.infer, input or output', (_label, _row, result) => {
    expect(result.messages).toEqual([]);
  });

  const REJECTED = table({
    rows: [
      ['SaleOrderReply', 'infer'],
      ['TReply', 'infer'],
      ['TSaleOrderReplySchema', 'infer'],
      ['TSaleOrderReplyOutput', 'input'],
      ['TSaleOrderReplyInput', 'infer'],
    ],
    code: (row) => {
      return typedCode({ name: cell(row, 0), kind: cell(row, 1) });
    },
  });

  test.each(REJECTED)('reports %s', (name, _row, result) => {
    expect(result.messages).toEqual([
      `A type inferred from \`SaleOrderReplySchema\` is named \`TSaleOrderReply\` or \`SaleOrderReplyType\`, not \`${name}\`.`,
    ]);
  });

  test('keeps the digits of a numbered schema in the base name', () => {
    const [first, second, third, fourth] = lintMany({
      codes: [
        typedCode({ name: 'TLateOrder2', kind: 'infer', schema: 'LateOrderSchema2' }),
        typedCode({ name: 'TLateOrder2', kind: 'infer', schema: 'LateOrder2Schema' }),
        typedCode({ name: 'TLateOrderSchema2', kind: 'infer', schema: 'LateOrderSchema2' }),
        typedCode({ name: 'Late', kind: 'infer', schema: 'Schema2' }),
      ],
    });

    expect(first?.messages).toEqual([]);
    expect(second?.messages).toEqual([]);
    expect(third?.messages).toHaveLength(1);
    expect(fourth?.messages).toEqual([]);
  });

  test('accepts a doubled suffix around a number, which already ends in Schema', () => {
    const [constant, type] = lintMany({
      codes: [
        `${Z}const LateOrderSchema2Schema = z.string();`,
        typedCode({ name: 'TLateOrderSchema2', kind: 'infer', schema: 'LateOrderSchema2Schema' }),
      ],
    });

    expect(constant?.messages).toEqual([]);
    expect(type?.messages).toEqual([]);
  });

  test('reads an upper-case schema, and a type import of z', () => {
    const [upper, typeImport] = lintMany({
      codes: [
        typedCode({ name: 'TSaleOrder', kind: 'infer', schema: 'SALE_ORDER_SCHEMA' }),
        "import type { z } from 'zod';\ntype A = z.infer<typeof UserSchema>;",
      ],
    });

    expect(upper?.messages).toEqual([]);
    expect(typeImport?.messages).toHaveLength(1);
  });

  test('says nothing on another namespace, or with typeName: false', () => {
    const other = lintOne({
      code: "import { y } from './y';\ntype A = y.infer<typeof UserSchema>;",
    });
    const off = lintOne({
      code: `${Z}type A = z.infer<typeof UserSchema>;`,
      options: { typeName: false },
    });

    expect(other.messages).toEqual([]);
    expect(off.messages).toEqual([]);
  });
});

describe('@venizia/zod-schema-convention: strict objects and any', () => {
  const options = { strictPaths: ['src/dto/**'], noAnyPaths: ['src/dto/**'] };
  const inside = 'src/dto';
  const strict = 'An object schema here is strict: `z.strictObject({ ... })`.';

  test('rewrites .strict() to z.strictObject', () => {
    const result = lintOne({
      code: `${Z}const ASchema = z.object({ a: z.string() }).strict();`,
      options,
      directory: inside,
    });

    expect(result.messages).toEqual([strict]);
    expect(result.fixed).toBe(`${Z}const ASchema = z.strictObject({ a: z.string() });`);
  });

  const WITHOUT_FIX = table({
    rows: [
      ['a plain object', 'const ASchema = z.object({});'],
      ['.strict() with an argument', "const ASchema = z.object({}).strict('no');"],
      ['a comment before .strict()', 'const ASchema = z.object({}) /* why */.strict();'],
    ],
    code: withZ,
    options,
    directory: inside,
  });

  test.each(WITHOUT_FIX)('reports %s without a fix', (_label, row, result) => {
    expect(result.messages).toEqual([strict]);
    expect(result.fixed).toBe(withZ(row));
  });

  test('reports z.any()', () => {
    const result = lintOne({
      code: `${Z}const ASchema = z.array(z.any());`,
      options,
      directory: inside,
    });

    expect(result.messages).toEqual([
      '`z.any()` accepts everything: describe the value, or use `z.unknown()` and narrow it.',
    ]);
  });

  test('says nothing outside the paths, or with no path', () => {
    const code = `${Z}const ASchema = z.object({ a: z.any() });`;

    expect(lintOne({ code, options }).messages).toEqual([]);
    expect(lintOne({ code, directory: inside }).messages).toEqual([]);
  });

  test('says nothing on a strict object or on another object()', () => {
    const code = `${Z}const ASchema = z.strictObject({});\nconst b = other.object({});`;

    expect(lintOne({ code, options, directory: inside }).messages).toEqual([]);
  });
});

describe('@venizia/zod-schema-convention: strict calls, passthrough and coerce', () => {
  const strictCall =
    '`z.object(...).strict()` is `z.strictObject(...)`: write the strict object directly.';
  const passthrough =
    '`.passthrough()` is deprecated: write `z.looseObject({ ... })`, or `.loose()` on a schema you did not declare here.';
  const coerce =
    '`z.coerce` accepts what it can convert, `"abc"` as `NaN` included: declare both sides with `z.codec`.';

  test('rewrites .strict() to z.strictObject in any file', () => {
    const result = lintOne({
      code: `${Z}const ASchema = z.object({ a: z.string() }).strict().optional();`,
    });

    expect(result.messages).toEqual([strictCall]);
    expect(result.fixed).toBe(`${Z}const ASchema = z.strictObject({ a: z.string() }).optional();`);
  });

  const NO_REWRITE = table({
    rows: [
      ['.strict() with an argument', "const ASchema = z.object({}).strict('no');"],
      ['a comment before .strict()', 'const ASchema = z.object({}) /* why */.strict();'],
    ],
    code: withZ,
  });

  test.each(NO_REWRITE)('reports %s and rewrites nothing', (_label, row, result) => {
    expect(result.messages).toEqual([strictCall]);
    expect(result.fixed).toBe(withZ(row));
  });

  test('reports a strict call once where objects are strict', () => {
    const result = lintOne({
      code: `${Z}const ASchema = z.object({}).strict();`,
      options: { strictPaths: ['src/**'] },
    });

    expect(result.messages).toHaveLength(1);
  });

  const QUIET = table({
    rows: [
      ['a plain object outside the strict paths', 'const ASchema = z.object({});'],
      [
        'a loose object',
        'const ASchema = z.looseObject({}); const BSchema = z.object({}).loose();',
      ],
      ['strict() of something else', 'const ASchema = z.string(); other.object({}).strict();'],
      ['passthrough() of something else', 'const a = stream.passthrough();'],
      [
        'passthrough() after a derivation of an import named like a schema',
        "import { UserSchema } from './user';\nUserSchema.extend({}).passthrough();",
      ],
      ['passthrough() of a local value', 'const user = build(); const a = user.passthrough();'],
      [
        'passthrough() of an import named like a schema',
        "import { UserSchema } from './user';\nUserSchema.passthrough();",
      ],
      [
        'passthrough() of a const derived from such an import',
        "import { UserSchema } from './user';\nconst ASchema = UserSchema.pick({}); ASchema.passthrough();",
      ],
      ['strict() on a z that is not zod', 'function f(z: Lib) { return z.object({}).strict(); }'],
    ],
    code: withZ,
  });

  test.each(QUIET)('says nothing on %s', (_label, _row, result) => {
    expect(result.messages).toEqual([]);
  });

  const PASSTHROUGH = table({
    rows: [
      ['an object', 'const ASchema = z.object({}).passthrough();'],
      [
        'a derivation of a local const',
        'const ASchema = z.object({}); ASchema.extend({}).passthrough();',
      ],
      ['a local schema', 'const ASchema = z.object({}); const BSchema = ASchema.passthrough();'],
      [
        'a chain of local consts',
        'const ASchema = z.object({}); const BSchema = ASchema.extend({}); BSchema.passthrough();',
      ],
    ],
    code: withZ,
  });

  test.each(PASSTHROUGH)('reports passthrough() on %s', (_label, row, result) => {
    expect(result.messages).toEqual([passthrough]);
    expect(result.fixed).toBe(withZ(row));
  });

  const COERCE = [
    ['z.coerce', `${Z}const ASchema = z.coerce.number();`],
    ['an imported coerce', "import { coerce } from 'zod';\nconst ASchema = coerce.date();"],
  ] as const;

  test.each(COERCE)('reports %s in the listed files only', (_label, code) => {
    const options = { noCoercePaths: ['src/dto/**'] };

    expect(lintOne({ code, options, directory: 'src/dto' }).messages).toEqual([coerce]);
    expect(lintOne({ code, options }).messages).toEqual([]);
  });

  test('says nothing on a coerce that is not zod', () => {
    const code = `${Z}const a = other.coerce.number();`;

    expect(lintOne({ code, options: { noCoercePaths: ['src/**'] } }).messages).toEqual([]);
  });

  test('reports object().strict() of an imported object() and rewrites nothing', () => {
    const code = "import { object } from 'zod';\nconst ASchema = object({}).strict();";
    const result = lintOne({ code });

    expect(result.messages).toEqual([strictCall]);
    expect(result.fixed).toBe(code);
  });

  test('each check switches off', () => {
    const code = `${Z}const ASchema = z.object({}).strict(); const BSchema = z.object({}).passthrough();`;

    expect(
      lintOne({ code, options: { strictCall: false, noPassthrough: false } }).messages,
    ).toEqual([]);
  });
});

describe('the presets', () => {
  test('carry the zod rule at error', () => {
    for (const preset of ['base', 'react'] as const) {
      const file = 'src/a.ts';
      const result = LintFixture.run({
        files: { [file]: `${Z}const user = z.string();\n` },
        preset,
      });
      const levels = (result.findings[file] ?? [])
        .filter((finding) => {
          return finding.rule === NAME;
        })
        .map((finding) => {
          return finding.severity;
        });

      expect(levels, preset).toEqual(['error']);
    }
  });
});
