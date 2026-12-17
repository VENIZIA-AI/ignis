import type TypeScript from 'typescript';
import type { ZodNamesProject } from './project';
import { ZodNameRoles, ZodNameSyntax } from './syntax';
import type {
  IZodNameFinding,
  IZodNameLocation,
  IZodPlannedUnit,
  IZodRenameUnit,
  TTypeScript,
} from './types';

interface ILocatorContext {
  typescript: TTypeScript;
  project: ZodNamesProject;
}

/** The symbols the findings declare, and every place each one is used. */
export class ZodNameLocator {
  /** The declarations of `symbol`, as `file:position` of the name. */
  static keysOf(opts: { typescript: TTypeScript; symbol: TypeScript.Symbol }): string[] {
    const { typescript: ts, symbol } = opts;

    return (symbol.declarations ?? []).flatMap((declaration) => {
      const name = ts.getNameOfDeclaration(declaration);

      return name ? [`${declaration.getSourceFile().fileName}:${name.getStart()}`] : [];
    });
  }

  /**
   * One unit per symbol: a const and a type that share a name are one symbol, and one unit. A finding whose symbol
   * TypeScript does not answer has no unit and is returned as unresolved.
   */
  static units(opts: ILocatorContext & { findings: ReadonlyArray<IZodNameFinding> }): {
    units: IZodRenameUnit[];
    unresolved: IZodNameFinding[];
  } {
    const { typescript: ts, project, findings } = opts;
    const units = new Map<string, IZodRenameUnit>();
    const unresolved: IZodNameFinding[] = [];

    for (const finding of findings) {
      const { file, position, oldName, newName, isType } = finding;
      const program = project.ownerOf(file)?.service.getProgram();
      const source = program?.getSourceFile(file);
      const checker = program?.getTypeChecker();
      const symbol =
        source &&
        checker?.getSymbolAtLocation(ZodNameSyntax.nodeAt({ typescript: ts, source, position }));

      if (!source || !checker || !symbol) {
        unresolved.push(finding);
        continue;
      }

      const own = (symbol.declarations ?? []).filter((declaration) => {
        return declaration.getSourceFile() === source;
      });
      const isShared =
        own.some((declaration) => {
          return ts.isVariableDeclaration(declaration);
        }) &&
        own.some((declaration) => {
          return ts.isTypeAliasDeclaration(declaration) || ts.isInterfaceDeclaration(declaration);
        });
      const declarations = new Set(ZodNameLocator.keysOf({ typescript: ts, symbol }));
      const key = [...declarations].toSorted().join(' ');
      const known = units.get(key);
      const unit: IZodRenameUnit = known ?? {
        file,
        line: source.getLineAndCharacterOfPosition(position).line + 1,
        oldName,
        valueName: oldName,
        typeName: oldName,
        isShared,
        isTypeOnly: (symbol.flags & ts.SymbolFlags.Value) === 0,
        isExposed: ZodNameLocator.isExposed({
          typescript: ts,
          checker,
          source,
          name: oldName,
          declarations,
        }),
        declarations,
      };

      if (!isShared || !isType) {
        unit.valueName = newName;
      }

      if (!isShared || isType) {
        unit.typeName = newName;
      }

      if (isType) {
        unit.typeSchema = finding.schema;
        unit.typeFallback = finding.fallbackName;
      }

      units.set(key, unit);
    }

    return { units: [...units.values()], unresolved };
  }

  /** Every place TypeScript renames for `unit`, from each program that holds its declaration. */
  static locate(opts: ILocatorContext & { unit: IZodRenameUnit }): IZodPlannedUnit | undefined {
    const { project, unit } = opts;
    const found = new Map<string, IZodNameLocation>();
    const positions = [...unit.declarations]
      .filter((key) => {
        return key.startsWith(`${unit.file}:`);
      })
      .map((key) => {
        return Number(key.slice(unit.file.length + 1));
      });

    // The declarations first, then each re-export that would keep the old name: TypeScript stops at one of those, and
    // answers its importers when asked at it. The queue grows while it is read.
    const queue = positions.map((position) => {
      return { file: unit.file, position };
    });

    for (const { file: from, position } of queue) {
      const holdings = project.holding(from);

      for (const { entry } of holdings) {
        const locations = entry.service.findRenameLocations(from, position, false, false, {
          providePrefixAndSuffixTextForRename: true,
        });

        if (locations === undefined) {
          return undefined;
        }

        ZodNameLocator.collect({ ...opts, locations, found, queue });
      }
    }

    return found.size === 0 ? undefined : { ...unit, locations: [...found.values()] };
  }

  /** Whether the module exports the symbol under `name`; a script's top-level name is global, so it counts too. */
  private static isExposed(opts: {
    typescript: TTypeScript;
    checker: TypeScript.TypeChecker;
    source: TypeScript.SourceFile;
    name: string;
    declarations: ReadonlySet<string>;
  }): boolean {
    const { typescript: ts, checker, source, name, declarations } = opts;
    const module = checker.getSymbolAtLocation(source);

    if (!module) {
      return source.statements.some((statement) => {
        return (
          ts.isVariableStatement(statement) &&
          statement.declarationList.declarations.some((each) => {
            return declarations.has(`${source.fileName}:${each.name.getStart(source)}`);
          })
        );
      });
    }

    return checker.getExportsOfModule(module).some((exported) => {
      const target =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;

      return (
        exported.name === name &&
        ZodNameLocator.keysOf({ typescript: ts, symbol: target }).some((key) => {
          return declarations.has(key);
        })
      );
    });
  }

  /** Records each location not seen yet; a re-export that would keep the old name is queued to be asked at in turn. */
  private static collect(
    opts: ILocatorContext & {
      locations: readonly TypeScript.RenameLocation[];
      found: Map<string, IZodNameLocation>;
      queue: Array<{ file: string; position: number }>;
    },
  ): void {
    const { locations, found, queue } = opts;

    for (const location of locations) {
      const { fileName: file, textSpan, prefixText = '', suffixText = '' } = location;
      const key = `${file}:${textSpan.start}`;

      if (found.has(key)) {
        continue;
      }

      const syntax = ZodNameLocator.syntaxAt({ ...opts, file, position: textSpan.start });
      found.set(key, {
        file,
        start: textSpan.start,
        length: textSpan.length,
        prefix: prefixText,
        suffix: suffixText,
        ...syntax,
      });

      if (syntax.role === ZodNameRoles.EXPORT && suffixText.startsWith(' as ')) {
        queue.push({ file, position: textSpan.start });
      }
    }
  }

  private static syntaxAt(opts: ILocatorContext & { file: string; position: number }) {
    const { typescript: ts, project, file, position } = opts;
    const source = project.holding(file)[0]?.source;

    const node = source && ZodNameSyntax.nodeAt({ typescript: ts, source, position });

    // No node starts inside a string: such a place is refused, and nothing else is read of it.
    if (!source || !node || node === source) {
      return {
        role: ZodNameRoles.VALUE,
        isString: source !== undefined,
        isScoped: false,
        isAliased: false,
        isTypeOnlyClause: false,
        isTypeOnlySpecifier: false,
        isLocalExport: false,
        line: 0,
      };
    }

    const { parent } = node;
    const specifier =
      ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) ? parent : undefined;
    const declaration = specifier?.parent.parent;

    return {
      role: ZodNameSyntax.roleOf({ typescript: ts, node }),
      isString: false,
      isScoped: ZodNameSyntax.isScoped({ typescript: ts, node }),
      isAliased: specifier?.propertyName !== undefined,
      isTypeOnlyClause:
        declaration !== undefined &&
        (ts.isImportClause(declaration)
          ? declaration.phaseModifier === ts.SyntaxKind.TypeKeyword
          : declaration.isTypeOnly),
      isTypeOnlySpecifier: specifier?.isTypeOnly ?? false,
      isLocalExport:
        declaration !== undefined &&
        ts.isExportDeclaration(declaration) &&
        declaration.moduleSpecifier === undefined,
      line: source.getLineAndCharacterOfPosition(position).line + 1,
    };
  }
}
