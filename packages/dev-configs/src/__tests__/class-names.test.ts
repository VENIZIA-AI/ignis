import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import ts from 'typescript';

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

const isStatic = (opts: { member: ts.ClassElement }): boolean => {
  const { member } = opts;

  return (
    ts.canHaveModifiers(member) &&
    !!ts.getModifiers(member)?.some((modifier) => {
      return modifier.kind === ts.SyntaxKind.StaticKeyword;
    })
  );
};

const isFunctionValue = (opts: { member: ts.ClassElement }): boolean => {
  const { member } = opts;

  if (ts.isMethodDeclaration(member)) {
    return true;
  }

  return (
    ts.isPropertyDeclaration(member) &&
    !!member.initializer &&
    (ts.isArrowFunction(member.initializer) || ts.isFunctionExpression(member.initializer))
  );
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

    const sourceFile = ts.createSourceFile(relativePath, text, ts.ScriptTarget.Latest, true);

    for (const statement of sourceFile.statements) {
      const isExportedClass =
        ts.isClassDeclaration(statement) &&
        !!statement.name &&
        !!ts.getModifiers(statement)?.some((modifier) => {
          return modifier.kind === ts.SyntaxKind.ExportKeyword;
        });

      if (!isExportedClass || !statement.name || !isPluralName({ name: statement.name.text })) {
        continue;
      }

      const staticMembers = statement.members.filter((member) => {
        return isStatic({ member });
      });
      const hasFunction = staticMembers.some((member) => {
        return isFunctionValue({ member });
      });
      const hasData = staticMembers.some((member) => {
        return ts.isPropertyDeclaration(member) && !isFunctionValue({ member });
      });

      if (hasFunction && !hasData) {
        found.push(`${relativePath}: ${statement.name.text}`);
      }
    }
  }

  return found.sort();
};

describe('class names', () => {
  test('a class of static functions has a singular name; only a constants list is plural', async () => {
    const result = await findPluralFunctionClasses();
    expect(result).toEqual([]);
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
