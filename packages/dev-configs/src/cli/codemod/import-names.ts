import type ts from 'typescript';
import { ALIAS_PREFIX } from './class-renames';
import { NamespaceFunctions } from './namespace-functions/rewriter';

type TTypeScript = typeof ts;

/** The name a file uses for an export a codemod needs. */
export class ImportNames {
  /** Whether the import brings a value in: not a `type` import, and from one of `modules`. */
  static isValue(opts: {
    typescript: TTypeScript;
    specifier: ts.ImportSpecifier;
    modules: ReadonlyArray<string>;
  }): boolean {
    const { typescript, specifier, modules } = opts;
    const clause = specifier.parent.parent;

    return (
      !specifier.isTypeOnly &&
      clause.phaseModifier !== typescript.SyntaxKind.TypeKeyword &&
      modules.includes(NamespaceFunctions.moduleOf({ declaration: clause.parent }))
    );
  }

  /**
   * The local name of `name` at every place in the file: that of an import no other declaration hides, else a name
   * the file does not use, `name` itself when it is free.
   */
  static resolve(opts: {
    typescript: TTypeScript;
    sourceFile: ts.SourceFile;
    name: string;
    /** The modules that export `name` as a value. */
    modules: ReadonlyArray<string>;
    /** For a use in types only: the modules whose import serves it, a `type` import included. */
    typeModules?: ReadonlyArray<string>;
  }): { local: string; isImported: boolean } {
    const { typescript, sourceFile, name, modules, typeModules = [] } = opts;
    const identifiers = NamespaceFunctions.collectIdentifiers({ typescript, sourceFile });

    const nameIdentifiers = identifiers.get(name) ?? [];

    for (const { parent } of nameIdentifiers) {
      if (
        !typescript.isImportSpecifier(parent) ||
        (parent.propertyName ?? parent.name).text !== name
      ) {
        continue;
      }

      const isServing =
        ImportNames.isValue({ typescript, specifier: parent, modules }) ||
        typeModules.includes(
          NamespaceFunctions.moduleOf({ declaration: parent.parent.parent.parent }),
        );
      const isHidden = identifiers.get(parent.name.text)?.some((identifier) => {
        return (
          identifier.parent !== parent &&
          NamespaceFunctions.isDeclarationName({ typescript, identifier })
        );
      });

      if (isServing && !isHidden) {
        return { local: parent.name.text, isImported: true };
      }
    }

    const isTaken = (nameOpts: { local: string }) => {
      return identifiers.get(nameOpts.local)?.some((identifier) => {
        return (
          NamespaceFunctions.isDeclarationName({ typescript, identifier }) ||
          NamespaceFunctions.isReference({ typescript, identifier })
        );
      });
    };

    let local = name;

    while (isTaken({ local })) {
      local = `${ALIAS_PREFIX}${local}`;
    }

    return { local, isImported: false };
  }

  /** `name`, or `name as local`, for the braces of an import. */
  static specifierOf(opts: { name: string; local: string }): string {
    const { name, local } = opts;

    return local === name ? name : `${name} as ${local}`;
  }
}
