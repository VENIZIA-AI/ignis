import type ts from 'typescript';
import type { ICodemodRewrite } from './class-renames';
import { FunctionToArrow } from './function-to-arrow';
import { ImportNames } from './import-names';
import { NamespaceFunctions } from './namespace-functions/rewriter';

type TTypeScript = typeof ts;

/** A class whose static members moved, or lost some of them. */
export interface IMemberMove {
  className: string;
  /** The modules that export the class. */
  modules: ReadonlyArray<string>;
  /** The export that holds `members` now; without it the class stays. */
  target?: string;
  /** With a `target`, the members that moved: any other use is listed. Without one, the removed members: only they are listed. */
  members: ReadonlyArray<string>;
}

/** The entries of the helpers package that export `Parser` and `PerformanceUtility` (before `class-renames` runs) as values. */
const VALUE_MODULES = ['@venizia/ignis-helpers', '@venizia/ignis-helpers/core'];
/** `@venizia/ignis` re-exports the helpers as types only. */
const MODULES = [...VALUE_MODULES, '@venizia/ignis'];

/** Core-server's mail component, whole package or its sub-path. */
const MAIL_MODULES = ['@venizia/ignis', '@venizia/ignis/mail'];

export class MemberMoveTable {
  static readonly VALUE_MODULES: ReadonlyArray<string> = VALUE_MODULES;

  static readonly ROWS: ReadonlyArray<IMemberMove> = [
    {
      className: 'ParseUtility',
      modules: MODULES,
      target: 'Parser',
      members: ['toNumber', 'toBoolean', 'toDelimitedArray', 'blankToUndefined'],
    },
    {
      className: 'RecordUtility',
      modules: MODULES,
      target: 'Parser',
      members: ['isObjectLike', 'isRecord', 'isPlainRecord', 'isPlainObject', 'read'],
    },
    { className: 'ErrorUtility', modules: MODULES, target: 'Parser', members: ['toError'] },
    {
      className: 'HrTimeUtility',
      modules: MODULES,
      target: 'PerformanceUtility',
      members: ['getSeconds'],
    },
    // `Retry.run` and `Retry.until` keep one private timeout: a caller of the removed `runWithTimeout` moves to `Execution.withTimeout`.
    // Every name the class has had, so the list works before or after `class-renames` ran.
    { className: 'RetryHelper', modules: MODULES, members: ['runWithTimeout'] },
    { className: 'RetryUtility', modules: MODULES, members: ['runWithTimeout'] },
    { className: 'Retry', modules: MODULES, members: ['runWithTimeout'] },
    // `MailMessage` holds what these three classes had; their members have new names, so every use is listed.
    { className: 'MailAddressUtility', modules: MAIL_MODULES, members: ['splitList'] },
    { className: 'MailHeaderUtility', modules: MAIL_MODULES, members: ['assert', 'assertValue'] },
    { className: 'MailBodyUtility', modules: MAIL_MODULES, members: ['assertIsText'] },
    // Removed with no replacement. Both names are listed, so the list works before or after `class-renames` ran.
    {
      className: 'PerformanceUtility',
      modules: VALUE_MODULES,
      members: ['getCheckpoint', 'getExecuted'],
    },
    { className: 'Timing', modules: VALUE_MODULES, members: ['getCheckpoint', 'getExecuted'] },
    { className: 'ModuleUtility', modules: VALUE_MODULES, members: ['preload'] },
    { className: 'Modular', modules: VALUE_MODULES, members: ['preload'] },
    { className: 'RequestUtility', modules: VALUE_MODULES, members: ['encodeRfc5987'] },
    { className: 'Multipart', modules: VALUE_MODULES, members: ['encodeRfc5987'] },
    {
      className: 'ModelUtility',
      modules: ['@venizia/ignis-kernel', '@venizia/ignis'],
      members: ['snakeToCamel'],
    },
    {
      className: 'EntityId',
      modules: ['@venizia/ignis-kernel', '@venizia/ignis'],
      members: ['snakeToCamel'],
    },
  ];
}

/** The uses that move and come through one import of the class. */
interface IMovedUses {
  declaration: ts.ImportDeclaration;
  specifier: ts.ImportSpecifier;
  nodes: ts.Node[];
}

/** Moves `Old.member` to `New.member` where a file imports the class, and lists every other use of it. */
export class MemberMoves {
  /** The member read from `node`: `node.member`, in code or in a type, or `node['member']`. */
  private static memberOf(opts: {
    typescript: TTypeScript;
    node: ts.Node;
  }): { access: ts.Node; name: ts.Node; text: string } | undefined {
    const { typescript, node } = opts;
    const access = node.parent;

    if (typescript.isPropertyAccessExpression(access) && access.expression === node) {
      return { access, name: access.name, text: access.name.text };
    }

    if (typescript.isQualifiedName(access) && access.left === node) {
      return { access, name: access.right, text: access.right.text };
    }

    if (
      typescript.isElementAccessExpression(access) &&
      access.expression === node &&
      typescript.isStringLiteralLike(access.argumentExpression)
    ) {
      const name = access.argumentExpression;

      return { access, name, text: name.text };
    }

    return undefined;
  }

  /** The names `const { a, b: c } = node` takes out of `node`. */
  private static destructuredFrom(opts: { typescript: TTypeScript; node: ts.Node }): string[] {
    const { typescript, node } = opts;
    const { parent } = node;

    if (
      !typescript.isVariableDeclaration(parent) ||
      parent.initializer !== node ||
      !typescript.isObjectBindingPattern(parent.name)
    ) {
      return [];
    }

    return parent.name.elements.map(({ propertyName, name }) => {
      return (propertyName ?? name).getText();
    });
  }

  /** Whether the member is written to or deleted, parentheses around it or not. */
  private static isWritten(opts: { typescript: TTypeScript; access: ts.Node }): boolean {
    const { typescript } = opts;
    let { access } = opts;

    while (typescript.isParenthesizedExpression(access.parent)) {
      access = access.parent;
    }

    const { parent } = access;

    if (typescript.isDeleteExpression(parent)) {
      return true;
    }

    return (
      typescript.isBinaryExpression(parent) &&
      parent.left === access &&
      parent.operatorToken.kind >= typescript.SyntaxKind.FirstAssignment &&
      parent.operatorToken.kind <= typescript.SyntaxKind.LastAssignment
    );
  }

  /** Why a use of the class stays, or `undefined` when it moves with its member. */
  private static findReason(opts: {
    typescript: TTypeScript;
    node: ts.Node;
    row: IMemberMove;
  }): string | undefined {
    const { typescript, node, row } = opts;
    const member = MemberMoves.memberOf({ typescript, node });

    if (!member) {
      return `\`${row.className}\` is used on its own (a value, a type, a base class or a re-export): change it by hand, its members are in \`${row.target}\` now`;
    }

    if (!row.target || !row.members.includes(member.text)) {
      return `\`${row.className}.${member.text}\` was removed, or its result changed: change it by hand, as the changelog says`;
    }

    return MemberMoves.isWritten({ typescript, access: member.access })
      ? `\`${row.className}.${member.text}\` is assigned or deleted: change it by hand. A member of \`Parser\` is read-only; to replace one in a test, use \`spyOn\``
      : undefined;
  }

  static rewrite(opts: {
    typescript: TTypeScript;
    fileName: string;
    source: string;
    rows: ReadonlyArray<IMemberMove>;
  }): ICodemodRewrite {
    const { typescript, fileName, source, rows } = opts;
    const { sourceFile, checker } = FunctionToArrow.parse({ typescript, fileName, source });
    const references = FunctionToArrow.references({ typescript, sourceFile, checker });
    const manual: ICodemodRewrite['manual'] = [];
    const edits: Array<{ start: number; end: number; text: string }> = [];
    const removals = new Set<ts.ImportSpecifier>();
    /** The imports to edit, and what each one gains. */
    const imports = new Map<ts.ImportDeclaration, string[]>();
    /** The uses that move, by the export that holds the members now. */
    const moves = new Map<string, IMovedUses[]>();

    const list = (listOpts: { node: ts.Node; reason: string }) => {
      const { line } = sourceFile.getLineAndCharacterOfPosition(listOpts.node.getStart(sourceFile));
      manual.push({ line: line + 1, note: listOpts.reason });
    };

    const replace = (replaceOpts: { node: ts.Node; text: string }) => {
      return edits.push({
        start: replaceOpts.node.getStart(sourceFile),
        end: replaceOpts.node.end,
        text: replaceOpts.text,
      });
    };

    const usesOf = (useOpts: { name: ts.Identifier }): ts.Node[] => {
      const symbol = checker.getSymbolAtLocation(useOpts.name);

      return ((symbol && references.get(symbol)) ?? []).filter((use) => {
        return use !== useOpts.name;
      });
    };

    const readNamespace = (readOpts: { name: ts.Identifier; owned: IMemberMove[] }) => {
      const memberUses = usesOf({ name: readOpts.name });

      for (const use of memberUses) {
        const taken = MemberMoves.destructuredFrom({ typescript, node: use });
        const moved = readOpts.owned.find((row) => {
          return row.target && taken.includes(row.className);
        });

        if (moved) {
          list({
            node: use,
            reason: `\`${moved.className}\` is taken out of the namespace: write ${moved.target} by hand`,
          });
          continue;
        }

        const scoped = MemberMoves.memberOf({ typescript, node: use });
        const row = readOpts.owned.find((candidate) => {
          return candidate.className === scoped?.text;
        });
        const member = scoped && MemberMoves.memberOf({ typescript, node: scoped.access });

        if (!scoped || !row || (!row.target && !row.members.includes(member?.text ?? ''))) {
          continue;
        }

        const reason = MemberMoves.findReason({ typescript, node: scoped.access, row });

        if (row.target && !reason && typescript.isIdentifier(scoped.name)) {
          replace({ node: scoped.name, text: row.target });
          continue;
        }

        list({
          node: use,
          reason: reason ?? `\`${row.className}\` is read by its name: write ${row.target} by hand`,
        });
      }
    };

    const readSpecifier = (readOpts: {
      declaration: ts.ImportDeclaration;
      specifier: ts.ImportSpecifier;
      row: IMemberMove;
    }) => {
      const { declaration, specifier, row } = readOpts;
      const uses = usesOf({ name: specifier.name });
      const nodes: ts.Node[] = [];

      for (const node of uses) {
        const member = MemberMoves.memberOf({ typescript, node });

        if (!row.target) {
          const names = member ? [member.text] : MemberMoves.destructuredFrom({ typescript, node });

          if (
            !names.some((name) => {
              return row.members.includes(name);
            })
          ) {
            continue;
          }
        }

        const reason =
          !row.target && !member
            ? `a removed member is taken out of \`${row.className}\`: change it by hand, as the changelog says`
            : MemberMoves.findReason({ typescript, node, row });

        if (reason) {
          list({ node, reason });
        } else {
          nodes.push(node);
        }
      }

      if (!row.target) {
        return;
      }

      if (uses.length === 0) {
        list({
          node: specifier,
          reason: `\`${row.className}\` is imported and not used: remove the import by hand`,
        });
      }

      if (nodes.length === 0) {
        return;
      }

      moves.set(row.target, [...(moves.get(row.target) ?? []), { declaration, specifier, nodes }]);

      if (nodes.length === uses.length) {
        removals.add(specifier);
        imports.set(declaration, []);
      }
    };

    for (const statement of sourceFile.statements) {
      if (
        !(typescript.isImportDeclaration(statement) || typescript.isExportDeclaration(statement)) ||
        !statement.moduleSpecifier ||
        !typescript.isStringLiteral(statement.moduleSpecifier)
      ) {
        continue;
      }

      const module = statement.moduleSpecifier.text;
      const owned = rows.filter((row) => {
        return row.modules.includes(module);
      });
      const bindings = typescript.isImportDeclaration(statement)
        ? statement.importClause?.namedBindings
        : statement.exportClause;

      if (!bindings || typescript.isNamespaceExport(bindings)) {
        continue;
      }

      if (typescript.isNamespaceImport(bindings)) {
        readNamespace({ name: bindings.name, owned });
        continue;
      }

      for (const element of bindings.elements) {
        const name = (element.propertyName ?? element.name).text;
        const row = owned.find((candidate) => {
          return candidate.className === name;
        });

        if (!row) {
          continue;
        }

        if (typescript.isImportDeclaration(statement) && typescript.isImportSpecifier(element)) {
          readSpecifier({ declaration: statement, specifier: element, row });
        } else if (row.target) {
          list({
            node: element,
            reason: `re-exports \`${name}\`: change it by hand, its members are in \`${row.target}\` now`,
          });
        }
      }
    }

    for (const [target, moved] of moves) {
      const value = moved.find(({ specifier }) => {
        return ImportNames.isValue({ typescript, specifier, modules: VALUE_MODULES });
      });
      const { local, isImported } = ImportNames.resolve({
        typescript,
        sourceFile,
        name: target,
        modules: VALUE_MODULES,
        typeModules: value ? [] : MODULES,
      });

      const movedNodes = moved.flatMap(({ nodes }) => {
        return nodes;
      });

      for (const node of movedNodes) {
        replace({ node, text: local });
      }

      if (!isImported) {
        const { declaration, specifier } = value ?? moved[0];
        const text = ImportNames.specifierOf({ name: target, local });
        imports.set(declaration, [
          ...(imports.get(declaration) ?? []),
          specifier.isTypeOnly ? `type ${text}` : text,
        ]);
      }
    }

    const rewritten = edits.length;

    for (const [declaration, additions] of imports) {
      edits.push(
        ...NamespaceFunctions.planImport({
          typescript,
          sourceFile,
          declaration,
          removals,
          additions,
          report: list,
        }),
      );
    }

    let output = source;

    const sortedEdits = edits.sort((a, b) => {
      return b.start - a.start;
    });

    for (const edit of sortedEdits) {
      output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
    }

    return { output, changed: output !== source, rewritten, manual };
  }
}
