import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { type ClassElement, parseSync, type Statement } from 'oxc-parser';

const REPOSITORY_ROOT = join(__dirname, '../../../..');

/** Only a class whose name ends in "s" can give a finding, so a file without one is not parsed. */
const PLURAL_CLASS_TEXT = /\bclass\s+[\w$]*s(?![\w$])/;

/** A word that ends in "s" without being a plural. */
const ABBREVIATIONS = new Set(['Rls', 'Cors', 'Alias']);

/** A word ending in "us", "ss" or "is" is singular (Bus, Status, Class, Analysis). */
const SINGULAR_ENDING = /(us|ss|is)$/;

const lastWord = (opts: { name: string }): string => {
  const words = opts.name.match(/[A-Z][a-z0-9]*/g) ?? [opts.name];

  return words[words.length - 1];
};

const isPluralName = (opts: { name: string }): boolean => {
  const word = lastWord(opts);

  return word.endsWith('s') && !SINGULAR_ENDING.test(word) && !ABBREVIATIONS.has(word);
};

const isStatic = (opts: { member: ClassElement }): boolean => {
  return opts.member.type !== 'StaticBlock' && opts.member.static;
};

const isFunctionValue = (opts: { member: ClassElement }): boolean => {
  const { member } = opts;

  if (member.type === 'MethodDefinition') {
    return true;
  }

  return (
    member.type === 'PropertyDefinition' &&
    (member.value?.type === 'ArrowFunctionExpression' ||
      member.value?.type === 'FunctionExpression')
  );
};

/** The class an export statement declares, when it declares a named one. */
const exportedClass = (statement: Statement) => {
  const isExport =
    statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration';

  return isExport && statement.declaration?.type === 'ClassDeclaration'
    ? statement.declaration
    : undefined;
};

/** The exported classes in a file with a plural name that hold static functions and no static data. */
const pluralFunctionClassesIn = (opts: { path: string; text: string }): string[] => {
  const found: string[] = [];

  const { body } = parseSync(opts.path, opts.text).program;

  for (const statement of body) {
    const declared = exportedClass(statement);
    const name = declared?.id?.name;

    if (!declared || !name || !isPluralName({ name })) {
      continue;
    }

    const staticMembers = declared.body.body.filter((member) => {
      return isStatic({ member });
    });
    const hasFunction = staticMembers.some((member) => {
      return isFunctionValue({ member });
    });
    const hasData = staticMembers.some((member) => {
      return member.type === 'PropertyDefinition' && !isFunctionValue({ member });
    });

    if (hasFunction && !hasData) {
      found.push(`${opts.path}: ${name}`);
    }
  }

  return found;
};

/** Exported classes with a plural name that hold static functions and no static data: the shape of a class of functions, which takes a singular noun. A constants list keeps its plural. */
const findPluralFunctionClasses = async (): Promise<string[]> => {
  const found: string[] = [];
  const glob = new Bun.Glob('{packages,examples}/*/src/**/*.{ts,tsx}');

  const scan = glob.scan({ cwd: REPOSITORY_ROOT });

  for await (const relativePath of scan) {
    if (relativePath.includes('__tests__') || relativePath.includes('node_modules')) {
      continue;
    }

    const text = await Bun.file(join(REPOSITORY_ROOT, relativePath)).text();

    if (!PLURAL_CLASS_TEXT.test(text)) {
      continue;
    }

    found.push(...pluralFunctionClassesIn({ path: relativePath, text }));
  }

  return found.sort();
};

describe('class names', () => {
  test('a class of static functions has a singular name; only a constants list is plural', async () => {
    const result = await findPluralFunctionClasses();
    expect(result).toEqual([]);
  });

  test('the scan reports a plural class of functions and leaves a constants list and a mixed class alone', () => {
    const text = [
      'export class Helpers { static one() {} }',
      'export class Colors { static RED = 1; }',
      'export class Mixed { static one = () => 1; static NAME = 2; }',
      'export default class Utilities { static two = function () {}; }',
      'class Hidden { static one() {} }',
      'export class Parser { static one() {} }',
    ].join('\n');

    expect(pluralFunctionClassesIn({ path: 'x.ts', text })).toEqual([
      'x.ts: Helpers',
      'x.ts: Utilities',
    ]);
  });

  test('isPluralName tells plurals from singular words', () => {
    for (const name of ['HttpHeaders', 'OpenApiSchemas', 'UniqueKeys', 'HttpBodies']) {
      expect(isPluralName({ name })).toBe(true);
    }

    for (const name of [
      'EventBus',
      'HttpStatus',
      'SupabaseRLS',
      'Retry',
      'Parser',
      'Address',
      'AnyAlias',
      'Cors',
    ]) {
      expect(isPluralName({ name })).toBe(false);
    }
  });
});
