import { getError, type TConstValue } from '@venizia/ignis-helpers';
import { ConstClass } from '@venizia/ignis-helpers/common';
import {
  type Class,
  type Expression,
  type ModuleExportName,
  type ObjectExpression,
  type ObjectPropertyKind,
  parseSync,
  type Program,
  type VariableDeclarator,
} from 'oxc-parser';

/** A parsed source file: its text, where it came from, and the tree. */
export interface IParsedSource {
  filePath: string;
  text: string;
  program: Program;
  /** A `.d.ts` file: it declares, and carries no value. */
  isDeclarationFile: boolean;
}

/** A class declared at the top of a file, with how the file exports it. */
export interface ITopLevelClass {
  node: Class;
  isExported: boolean;
  isDefault: boolean;
}

/** One name a module imports by name: `import { imported as local } from 'specifier'`. */
export interface INamedImport {
  specifier: string;
  imported: string;
  local: string;
}

/** The three shapes of an `export` statement that declares nothing. */
export class ExportClauseKinds extends ConstClass {
  static readonly ALL = 'all';
  static readonly NAMESPACE = 'namespace';
  static readonly NAMED = 'named';
}

/** One of the `ExportClauseKinds` values. */
export type TExportClauseKind = TConstValue<typeof ExportClauseKinds>;

/** One `export ...` statement that has no declaration of its own: `export *`, `export * as ns`, `export { a as b }`. */
export interface IExportClause {
  isTypeOnly: boolean;
  /** The module it re-exports from; undefined for `export { a }` of a local name. */
  source?: string;
  kind: TExportClauseKind;
  names: Array<{ exported: string; local: string; isTypeOnly: boolean }>;
}

/** The one place that parses a source file and reads its statements, so the scanner and the plugin share one idea of a class, an import and an export. */
export class SourceSyntax {
  private static readonly DECLARATION_FILE = /\.d\.[cm]?ts$/;
  private static readonly SCRIPT_FILE = /\.[cm]?js$/;
  private static readonly LINE_BREAK = /\r\n|[\n\r\u{2028}\u{2029}]/gu;

  /** Parses `text` as the language its `filePath` names. A file the parser cannot read at all is an error that names it; a tree with recoverable errors is read as far as it goes. */
  static parse(opts: { filePath: string; text: string }): IParsedSource {
    const { filePath, text } = opts;
    // TypeScript reads JSX in a .js file, so the parser is told to as well.
    const { program, errors } = parseSync(
      filePath,
      text,
      SourceSyntax.SCRIPT_FILE.test(filePath) ? { lang: 'jsx' } : undefined,
    );

    if (errors.length > 0 && program.body.length === 0 && text.trim().length > 0) {
      const [first] = errors;
      const line = SourceSyntax.lineOf({ text, offset: first.labels[0]?.start ?? 0 });

      throw getError({
        message: `[SourceSyntax] ${filePath}:${line} | syntax error: ${first.message}`,
      });
    }

    return {
      filePath,
      text,
      program,
      isDeclarationFile: SourceSyntax.DECLARATION_FILE.test(filePath),
    };
  }

  /** The 1-based line of an offset, counting a line the way an editor does. */
  static lineOf(opts: { text: string; offset: number }): number {
    return opts.text.slice(0, opts.offset).split(SourceSyntax.LINE_BREAK).length;
  }

  /** The value of a string literal, or of a template with no substitution when `isTemplateAllowed`; otherwise undefined. */
  static stringOf(opts: { node: unknown; isTemplateAllowed?: boolean }): string | undefined {
    const { node, isTemplateAllowed = false } = opts;

    if (SourceSyntax.isNode(node) && node.type === 'Literal') {
      return typeof node.value === 'string' ? node.value : undefined;
    }

    if (isTemplateAllowed && SourceSyntax.isNode(node) && node.type === 'TemplateLiteral') {
      return node.expressions.length === 0 ? (node.quasis[0].value.cooked ?? undefined) : undefined;
    }

    return undefined;
  }

  /** The name an identifier or a string-named export carries. */
  static nameOf(node: ModuleExportName): string {
    return node.type === 'Identifier' ? node.name : node.value;
  }

  /** The name of a property written as `name: ...`, `name` or `name() {}`; undefined for a spread, a computed key and a string key. */
  static keyOf(entry: ObjectPropertyKind): string | undefined {
    return entry.type === 'Property' && !entry.computed && entry.key.type === 'Identifier'
      ? entry.key.name
      : undefined;
  }

  /** The value of the property `name: value` of an object, when it is written as a plain assignment (not shorthand, a method or an accessor). */
  static assignmentOf(opts: { object: ObjectExpression; name: string }): Expression | undefined {
    for (const entry of opts.object.properties) {
      if (
        entry.type === 'Property' &&
        entry.kind === 'init' &&
        !entry.method &&
        !entry.shorthand &&
        SourceSyntax.keyOf(entry) === opts.name
      ) {
        return entry.value;
      }
    }

    return undefined;
  }

  /** Every `import { a as b } from 'x'` element of the file, in order. */
  static namedImports(opts: { program: Program }): INamedImport[] {
    return opts.program.body.flatMap((statement) => {
      if (statement.type !== 'ImportDeclaration') {
        return [];
      }

      return statement.specifiers.flatMap((element) => {
        return element.type === 'ImportSpecifier'
          ? [
              {
                specifier: statement.source.value,
                imported: SourceSyntax.nameOf(element.imported),
                local: element.local.name,
              },
            ]
          : [];
      });
    });
  }

  /** The classes declared at the top of the file, exported or not. */
  static classes(opts: { program: Program }): ITopLevelClass[] {
    return opts.program.body.flatMap((statement): ITopLevelClass[] => {
      if (statement.type === 'ClassDeclaration') {
        return [{ node: statement, isExported: false, isDefault: false }];
      }

      if (
        statement.type === 'ExportNamedDeclaration' &&
        statement.declaration?.type === 'ClassDeclaration'
      ) {
        return [{ node: statement.declaration, isExported: true, isDefault: false }];
      }

      if (
        statement.type === 'ExportDefaultDeclaration' &&
        statement.declaration.type === 'ClassDeclaration'
      ) {
        return [{ node: statement.declaration, isExported: true, isDefault: true }];
      }

      return [];
    });
  }

  /** The variables declared at the top of the file, exported or not. */
  static variables(opts: { program: Program }): VariableDeclarator[] {
    return opts.program.body.flatMap((statement) => {
      if (statement.type === 'VariableDeclaration') {
        return statement.declarations;
      }

      return statement.type === 'ExportNamedDeclaration' &&
        statement.declaration?.type === 'VariableDeclaration'
        ? statement.declaration.declarations
        : [];
    });
  }

  /** The `export *`, `export * as ns` and `export { ... }` statements, in order. */
  static exportClauses(opts: { program: Program }): IExportClause[] {
    return opts.program.body.flatMap((statement): IExportClause[] => {
      if (statement.type === 'ExportAllDeclaration') {
        return [
          {
            isTypeOnly: statement.exportKind === 'type',
            source: statement.source.value,
            kind: statement.exported ? ExportClauseKinds.NAMESPACE : ExportClauseKinds.ALL,
            names: [],
          },
        ];
      }

      if (statement.type !== 'ExportNamedDeclaration' || statement.declaration) {
        return [];
      }

      return [
        {
          isTypeOnly: statement.exportKind === 'type',
          source: statement.source?.value,
          kind: ExportClauseKinds.NAMED,
          names: statement.specifiers.map((element) => {
            return {
              exported: SourceSyntax.nameOf(element.exported),
              local: SourceSyntax.nameOf(element.local),
              isTypeOnly: element.exportKind === 'type',
            };
          }),
        },
      ];
    });
  }

  /** Where the arguments of a call with none begin: right after its opening parenthesis. */
  static argumentsStart(opts: { text: string; callEnd: number }): number {
    const close = opts.callEnd - 1;
    let open = close;

    while (open > 0 && /\s/.test(opts.text[open - 1])) {
      open -= 1;
    }

    return opts.text[open - 1] === '(' ? open : close;
  }

  private static isNode(value: unknown): value is Expression {
    return typeof value === 'object' && value !== null && 'type' in value;
  }
}
