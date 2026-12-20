import type { Linter as ESLinter } from 'eslint';
import { relative } from 'node:path';
import type TypeScript from 'typescript';
import { houseEslintPlugin, ZodSchemaConventionRule } from '../../../linters/house';
import { ZodNameSyntax } from './syntax';
import type { IZodListedName, IZodNameFinding, TTypeScript } from './types';

/** The names `@venizia/zod-schema-convention` reports, found by the rule itself, with the name each one becomes. */
export class ZodNameDetector {
  static async detect(opts: {
    typescript: TTypeScript;
    root: string;
    files: ReadonlyArray<string>;
    ignore: ReadonlyArray<string>;
    read: (file: string) => string | undefined;
  }): Promise<{ findings: IZodNameFinding[]; listed: IZodListedName[] }> {
    const { typescript: ts, root, files, ignore, read } = opts;
    const [{ Linter }, { default: tseslint }] = await Promise.all([
      import('eslint'),
      import('typescript-eslint'),
    ]);
    const linter = new Linter({ cwd: root });
    const config: ESLinter.Config[] = [
      {
        files: ['**/*.{ts,tsx,mts,cts}'],
        languageOptions: { parser: tseslint.parser },
        plugins: { '@venizia': houseEslintPlugin },
        rules: {
          [ZodSchemaConventionRule.NAME]: ZodSchemaConventionRule.build({
            strictCall: false,
            noPassthrough: false,
            ignore,
          }),
        },
      },
    ];
    const findings: IZodNameFinding[] = [];
    const listed: IZodListedName[] = [];

    for (const file of files) {
      const text = read(file);

      if (text === undefined || !/zod|Schema|SCHEMA/.test(text)) {
        continue;
      }

      const messages = linter.verify(text, config, { filename: relative(root, file) });
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

      for (const message of messages) {
        if (message.fatal) {
          listed.push({ file, line: message.line, name: '-', reason: 'the file does not parse' });
          continue;
        }

        if (message.ruleId !== ZodSchemaConventionRule.NAME) {
          continue;
        }

        const position = source.getPositionOfLineAndCharacter(message.line - 1, message.column - 1);
        const isType = message.messageId === 'typeName';
        const found = isType
          ? ZodNameDetector.typeAt({ typescript: ts, source, position })
          : ZodNameDetector.constAt({ typescript: ts, source, position });

        if (found && 'reason' in found) {
          listed.push({ file, line: message.line, name: found.oldName, reason: found.reason });
          continue;
        }

        if (found === undefined) {
          listed.push({
            file,
            line: message.line,
            name: '-',
            reason: `the codemod cannot find the declaration of: ${message.message}`,
          });
          continue;
        }

        findings.push({ ...found, file, isType });
      }
    }

    return { findings, listed };
  }

  private static constAt(opts: {
    typescript: TTypeScript;
    source: TypeScript.SourceFile;
    position: number;
  }): { position: number; oldName: string; newName: string } | undefined {
    const { typescript: ts, source, position } = opts;

    const visit = (node: TypeScript.Node): TypeScript.Identifier | undefined => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.getStart(source) === position
      ) {
        return node.name;
      }

      return ts.forEachChild(node, visit);
    };

    const name = visit(source);

    return name === undefined
      ? undefined
      : {
          position,
          oldName: name.text,
          newName: ZodSchemaConventionRule.schemaNameOf({ name: name.text }),
        };
  }

  /**
   * The type alias at `position`. It becomes `TX`; the input type of a schema that also has an output type in the file
   * becomes `TXInput`. `XType` (`XInputType`) is the name left to it when that one is held.
   */
  private static typeAt(opts: {
    typescript: TTypeScript;
    source: TypeScript.SourceFile;
    position: number;
  }): Omit<IZodNameFinding, 'file' | 'isType'> | { oldName: string; reason: string } | undefined {
    const { typescript: ts, source, position } = opts;
    const inferred: Array<{
      alias: TypeScript.TypeAliasDeclaration;
      side: string;
      schema: string;
    }> = [];

    const visit = (node: TypeScript.Node): void => {
      const inference = ZodNameSyntax.inferenceOf({ typescript: ts, node });

      if (inference && ts.isTypeAliasDeclaration(node)) {
        inferred.push({ alias: node, ...inference });
      }

      ts.forEachChild(node, visit);
    };

    visit(source);

    const found = inferred
      .filter(({ alias }) => {
        return alias.getStart(source) <= position && position < alias.getEnd();
      })
      .at(-1);

    if (found === undefined) {
      return undefined;
    }

    // A const the same run renames gives the type the base of its new name.
    const schema = ZodSchemaConventionRule.isSchemaName({ name: found.schema })
      ? found.schema
      : ZodSchemaConventionRule.schemaNameOf({ name: found.schema });

    // A const with no word, such as `schema2`, gives its type no name that parses.
    if (!ZodSchemaConventionRule.isSchemaName({ name: schema })) {
      return {
        oldName: found.alias.name.text,
        reason: `name the schema "${found.schema}" first: its type is named after it`,
      };
    }

    const hasOutput = inferred.some((other) => {
      return other.schema === found.schema && other.side !== 'input';
    });
    const side = found.side === 'input' && hasOutput ? 'Input' : '';

    const base = `${ZodSchemaConventionRule.typeBaseOf({ schema })}${side}`;

    return {
      position: found.alias.name.getStart(source),
      oldName: found.alias.name.text,
      newName: `T${base}`,
      schema: found.schema,
      fallbackName: `${base}Type`,
    };
  }
}
