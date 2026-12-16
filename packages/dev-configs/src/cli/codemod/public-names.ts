import { ClassRenames, ClassRenamesCommand } from './class-renames';
import type { IClassRename, ICodemodRewrite, IFileCodemod } from './class-renames';
import { MemberMoves, MemberMoveTable } from './member-moves';
import { GUARD_MAPPINGS } from './namespace-functions/mappings/guards';
import { NamespaceFunctions } from './namespace-functions/rewriter';

const USAGE = `Usage: devz codemod public-names [paths...] [--write [--all] | --check]

One run for the public renames of types, type guards and static members:

  - ValueOf -> TValueOf, ValueOrPromise -> TValueOrPromise, TConstructor -> TClass,
    TAbstractConstructor -> TAbstractClass, imported from @venizia/ignis-inversion, @venizia/ignis-helpers
    (and /common) or @venizia/ignis. An aliased import keeps its alias.
  - IScopedCasbinPolicyFilter -> ICasbinPolicyFilter, imported from @venizia/ignis.
  - a type guard function becomes a static method of the same name, such as isPromiseLike(value) ->
    Execution.isPromiseLike(value). The table is in namespace-functions/mappings/guards.ts.
  - the members of ParseUtility, RecordUtility and ErrorUtility that stay move to Parser, such as
    ParseUtility.toNumber -> Parser.toNumber and, passed uncalled, RecordUtility.isRecord -> Parser.isRecord,
    through one import of Parser (IgnisParser when the file uses that name), and HrTimeUtility.getSeconds
    becomes PerformanceUtility.getSeconds. The table is in member-moves.ts.

A name your file declares itself, or imports from another package, is left alone. It reads .ts, .tsx, .mts and
.cts files. It lists, with the line, and leaves to you: a guard function used as a value (passed to filter, in
typeof), a re-export or a type-only import of it, a type whose name is declared again further down the file, an
"import x = require('...')" that reaches an old name through x, and, for the classes above, a member that did not
move (ParseUtility.toInt, toFloat, toCamel...), a re-export, a subclass, any other use of the class itself and an
import nothing uses (the file keeps its import of the class), and ModelUtility.snakeToCamel. It lists too a member
assigned or deleted (a member of Parser is read-only) and a class or a removed member taken out by destructuring.
It does not list, so run your typecheck and tests afterwards: .js files, import('pkg').Name, require() and mock.module(), a guard read
from a namespace import of a package that does not export its class, and a name that reaches a file through a
barrel of your own.

  --write    write the changed files (without it, nothing is written); it needs a path, or --all
  --all      with --write and no path: rewrite every source file under the working directory
  --check    dry run that exits 1 while a file would change or a line is left to you (for CI)
  --help     print this text and exit

There is no --reverse: TConstructor and TClass became one name.`;

/** The packages that export the renamed types; their sub-paths count. */
const TYPE_PACKAGES = ['@venizia/ignis-inversion', '@venizia/ignis-helpers', '@venizia/ignis'];

export class PublicNamesTable {
  static readonly TYPE_ROWS: ReadonlyArray<IClassRename> = [
    { oldName: 'ValueOf', newName: 'TValueOf', packages: TYPE_PACKAGES },
    { oldName: 'ValueOrPromise', newName: 'TValueOrPromise', packages: TYPE_PACKAGES },
    { oldName: 'TConstructor', newName: 'TClass', packages: TYPE_PACKAGES },
    { oldName: 'TAbstractConstructor', newName: 'TAbstractClass', packages: TYPE_PACKAGES },
    {
      oldName: 'IScopedCasbinPolicyFilter',
      newName: 'ICasbinPolicyFilter',
      packages: ['@venizia/ignis'],
    },
  ];
}

export class PublicNames {
  /** Whether `specifier` exports `name` as one of the old names this codemod moves. */
  private static isOldName(opts: { specifier: string; name: string }): boolean {
    const { specifier, name } = opts;

    return (
      GUARD_MAPPINGS.some((mapping) => {
        return mapping.oldName === name && mapping.modules.includes(specifier);
      }) ||
      PublicNamesTable.TYPE_ROWS.some((row) => {
        return (
          row.oldName === name &&
          row.packages.some((owner) => {
            return specifier === owner || specifier.startsWith(`${owner}/`);
          })
        );
      }) ||
      MemberMoveTable.ROWS.some((row) => {
        return row.target && row.className === name && row.modules.includes(specifier);
      })
    );
  }

  /** The `import x = require('...')` lines of a `.cts` file whose `x` reaches an old name: neither pass rewrites them. */
  private static findRequireImports(opts: {
    typescript: typeof import('typescript');
    fileName: string;
    source: string;
  }): ICodemodRewrite['manual'] {
    const { typescript: ts, fileName, source } = opts;
    const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
    const reached = new Map<string, Set<string>>();

    const walk = (node: import('typescript').Node): void => {
      const pair = ts.isPropertyAccessExpression(node)
        ? [node.expression, node.name]
        : ts.isQualifiedName(node)
          ? [node.left, node.right]
          : undefined;
      const [scope, member] = pair ?? [];

      if (scope && member && ts.isIdentifier(scope)) {
        reached.set(scope.text, (reached.get(scope.text) ?? new Set()).add(member.getText(file)));
      }

      ts.forEachChild(node, walk);
    };

    walk(file);

    return file.statements.flatMap((statement) => {
      if (
        !ts.isImportEqualsDeclaration(statement) ||
        !ts.isExternalModuleReference(statement.moduleReference) ||
        !ts.isStringLiteralLike(statement.moduleReference.expression)
      ) {
        return [];
      }

      const specifier = statement.moduleReference.expression.text;
      const names = [...(reached.get(statement.name.text) ?? [])].filter((name) => {
        return PublicNames.isOldName({ specifier, name });
      });

      if (names.length === 0) {
        return [];
      }

      const { line } = file.getLineAndCharacterOfPosition(statement.getStart(file));
      const uses = names
        .map((name) => {
          return `\`${statement.name.text}.${name}\``;
        })
        .join(', ');

      return [
        {
          line: line + 1,
          note: `\`import ${statement.name.text} = require('${specifier}')\` is not rewritten: change ${uses} to the new names by hand`,
        },
      ];
    });
  }

  /** The guards, the types, then the members: each pass reads the output of the one before, so all land in one write. */
  static rewrite(opts: {
    typescript: typeof import('typescript');
    fileName: string;
    source: string;
  }): ICodemodRewrite {
    const { typescript, fileName, source } = opts;
    const guards = NamespaceFunctions.rewrite({
      typescript,
      fileName,
      source,
      mappings: GUARD_MAPPINGS,
    });
    const types = ClassRenames.rewrite({
      typescript,
      fileName,
      source: guards.output,
      rows: PublicNamesTable.TYPE_ROWS,
    });
    const members = MemberMoves.rewrite({
      typescript,
      fileName,
      source: types.output,
      rows: MemberMoveTable.ROWS,
    });

    return {
      output: members.output,
      changed: members.output !== source,
      rewritten: guards.rewritten + types.rewritten + members.rewritten,
      manual: [
        ...PublicNames.findRequireImports(opts),
        ...guards.reports.map((report) => {
          return { line: report.line, note: report.reason };
        }),
        ...types.manual,
        ...members.manual,
      ],
    };
  }
}

const CODEMOD: IFileCodemod = {
  name: 'public-names',
  usage: USAGE,
  isReversible: false,
  marks: () => {
    return [
      ...PublicNamesTable.TYPE_ROWS.map((row) => {
        return row.oldName;
      }),
      ...GUARD_MAPPINGS.map((mapping) => {
        return mapping.oldName;
      }),
      ...MemberMoveTable.ROWS.map((row) => {
        return row.className;
      }),
    ];
  },
  rewrite: (input) => {
    return PublicNames.rewrite(input);
  },
};

/** `devz codemod public-names [paths...]`: the type, type guard and member renames, with the file handling of `class-renames`. */
export class PublicNamesCommand {
  static readonly USAGE = USAGE;

  static async run(opts: { root: string; args: string[] }): Promise<number> {
    return ClassRenamesCommand.run({ ...opts, codemod: CODEMOD });
  }
}
