import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import type TypeScript from 'typescript';
import { CodemodFile } from '../files';
import { ZodNameLocator } from './locator';
import type { ZodNamesProject } from './project';
import type { IZodPlannedUnit, TTypeScript } from './types';

/** The files that can import a module and are never rewritten: JavaScript, parsed, and templates, read as text. */
const SCRIPT_PATTERN = /\.(?:js|jsx|mjs|cjs)$/;

const TEMPLATE_PATTERN = /\.(?:vue|svelte|astro|mdx)$/;

const OTHER_PATTERN = /\.(?:js|jsx|mjs|cjs|vue|svelte|astro|mdx)$/;

/** How a file reads another module. */
class ModuleUseTypes {
  static readonly NAMED = 'named';
  static readonly NAMESPACE = 'namespace';
  static readonly STAR = 'star';
  static readonly NAMESPACE_EXPORT = 'namespace-export';
  static readonly DYNAMIC = 'dynamic';
  static readonly REQUIRE = 'require';
}

interface IModuleUse {
  specifier: string;
  type: string;
  /** The exported names a named import or re-export asks for. */
  names: string[];
  node: TypeScript.Node;
}

interface IPackage {
  directory: string;
  name: string | undefined;
  /** Not private, and with an entry: code the codemod does not read may import it. */
  isInstallable: boolean;
}

/**
 * Whether the importers of an exported name are all code the codemod reads and rewrites. A rename of an export is
 * refused when they are not, or when a module that exports it is read as a value.
 */
export class ZodNameExports {
  private readonly packages = new Map<string, IPackage | undefined>();
  private readonly uses = new Map<string, IModuleUse[]>();
  private readonly resolutions = new Map<string, string | undefined>();
  private readonly exported = new Map<string, ReadonlySet<string>>();
  private others: string[] | undefined;

  constructor(
    private readonly opts: {
      typescript: TTypeScript;
      project: ZodNamesProject;
      root: string;
      /** Every TypeScript file the services read. */
      files: ReadonlySet<string>;
      shown: (file: string) => string;
    },
  ) {}

  /** Why `unit` may not be renamed, or `undefined` when every importer is read and rewritten. */
  refusalOf(opts: { unit: IZodPlannedUnit }): string | undefined {
    const { unit } = opts;

    if (!unit.isExposed) {
      return undefined;
    }

    const passing = [unit.file, ...this.exportersOf({ unit })];
    const owners = new Set(
      passing.flatMap((file) => {
        return this.packageOf(dirname(file)) ?? [];
      }),
    );
    const installable = [...owners].find(({ isInstallable }) => {
      return isInstallable;
    });

    if (installable) {
      return `exported by ${installable.name ?? this.opts.shown(installable.directory)}, a package others can install: code outside this repository may import the name (set "private": true when nothing does)`;
    }

    const packages = [...owners];

    const candidateFiles = [...this.opts.files, ...this.otherFiles()];

    for (const file of candidateFiles) {
      const reason = TEMPLATE_PATTERN.test(file)
        ? this.templateRefusal({ unit, file, packages })
        : this.usesOf(file)
            .map((use) => {
              return this.useRefusal({ unit, file, use, packages });
            })
            .find((found) => {
              return found !== undefined;
            });

      if (reason !== undefined) {
        return reason;
      }
    }

    return undefined;
  }

  /** The files whose `export *` or `export { name } from` passes the symbol on. */
  private exportersOf(opts: { unit: IZodPlannedUnit }): string[] {
    const { unit } = opts;

    return [...this.opts.files].filter((file) => {
      return this.usesOf(file).some((use) => {
        const isReexport =
          use.type === ModuleUseTypes.STAR ||
          (this.opts.typescript.isExportDeclaration(use.node) && use.names.includes(unit.oldName));

        if (!isReexport) {
          return false;
        }

        const target = this.resolve({ specifier: use.specifier, file, unit });

        return target !== undefined && this.isExporting({ file: target, unit });
      });
    });
  }

  private useRefusal(opts: {
    unit: IZodPlannedUnit;
    file: string;
    use: IModuleUse;
    packages: IPackage[];
  }): string | undefined {
    const { unit, file, use, packages } = opts;
    const isNamed = use.names.includes(unit.oldName);
    const isWhole = use.type !== ModuleUseTypes.NAMED;
    const target = this.resolve({ specifier: use.specifier, file, unit });
    const shown = this.opts.shown(file);

    if (target !== undefined && this.opts.files.has(target)) {
      // A type is no key of its module at run time: reading the whole module cannot see its name.
      const isUnseen = isWhole && unit.isTypeOnly;

      if (!(isNamed || isWhole) || isUnseen || !this.isExporting({ file: target, unit })) {
        return undefined;
      }

      if (SCRIPT_PATTERN.test(file)) {
        return `${shown} imports it, and a JavaScript file is not rewritten`;
      }

      return isWhole && this.isReadAsValue({ file, use })
        ? `${shown} reads a module that exports it as a value, and its keys are the export names`
        : undefined;
    }

    const isTheirs = packages.some((owner) => {
      return (
        (owner.name !== undefined &&
          (use.specifier === owner.name || use.specifier.startsWith(`${owner.name}/`))) ||
        (target !== undefined &&
          !target.includes('/node_modules/') &&
          this.packageOf(dirname(target))?.directory === owner.directory)
      );
    });
    const mentions = isNamed || (isWhole && this.mentions({ file, name: unit.oldName }));

    return (isTheirs && mentions) || (target === undefined && isNamed)
      ? `${shown} reads it through "${use.specifier}", which does not resolve to a source file the codemod rewrites`
      : undefined;
  }

  private mentions(opts: { file: string; name: string }): boolean {
    const text = this.opts.project.read(opts.file) ?? '';

    return text.split(/[^\p{ID_Continue}$]+/u).includes(opts.name);
  }

  private templateRefusal(opts: {
    unit: IZodPlannedUnit;
    file: string;
    packages: IPackage[];
  }): string | undefined {
    const { unit, file, packages } = opts;
    const text = this.opts.project.read(file) ?? '';
    const fileName = basename(unit.file, extname(unit.file));
    const module = fileName === 'index' ? basename(dirname(unit.file)) : fileName;
    const isMentioned =
      this.mentions({ file, name: unit.oldName }) &&
      /\bimport\b/.test(text) &&
      [
        module,
        ...packages.flatMap(({ name }) => {
          return name ?? [];
        }),
      ].some((part) => {
        return text.includes(part);
      });

    return isMentioned
      ? `${this.opts.shown(file)} may import it, and a template file is not rewritten`
      : undefined;
  }

  /** Whether a namespace, a re-exported namespace, an `import()` or a `require` is used for more than naming a member. */
  private isReadAsValue(opts: { file: string; use: IModuleUse }): boolean {
    const { file, use } = opts;

    if (use.type === ModuleUseTypes.STAR) {
      return false;
    }

    if (use.type === ModuleUseTypes.DYNAMIC) {
      return this.isDynamicImportPassedOn({ call: use.node });
    }

    return use.type !== ModuleUseTypes.NAMESPACE || this.isNamespacePassedOn({ file, use });
  }

  /** `const { a } = x`, without a rest element. */
  private isPicked(node: TypeScript.Node): node is TypeScript.VariableDeclaration {
    const { typescript: ts } = this.opts;

    return (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.name.elements.every((element) => {
        return element.dotDotDotToken === undefined;
      })
    );
  }

  private isDynamicImportPassedOn(opts: { call: TypeScript.Node }): boolean {
    const { typescript: ts } = this.opts;
    let node = opts.call.parent;

    if (!ts.isAwaitExpression(node)) {
      return true;
    }

    while (ts.isParenthesizedExpression(node.parent)) {
      node = node.parent;
    }

    return !(this.isPicked(node.parent) || ts.isPropertyAccessExpression(node.parent));
  }

  private isNamespacePassedOn(opts: { file: string; use: IModuleUse }): boolean {
    const { typescript: ts, project } = this.opts;
    const program = project.ownerOf(opts.file)?.service.getProgram();
    const source = program?.getSourceFile(opts.file);

    if (!program || !source) {
      return true;
    }

    // The tree the use was read from is not the program's: find the same namespace import there.
    const start = opts.use.node.getStart();

    const findBinding = (node: TypeScript.Node): TypeScript.Identifier | undefined => {
      return ts.isNamespaceImport(node) && node.getStart(source) === start
        ? node.name
        : ts.forEachChild(node, findBinding);
    };

    const name = findBinding(source);

    if (!name) {
      return true;
    }

    const checker = program.getTypeChecker();
    const symbol = checker.getSymbolAtLocation(name);

    const isMember = (node: TypeScript.Identifier): boolean => {
      const { parent } = node;

      return (
        (ts.isPropertyAccessExpression(parent) && parent.expression === node) ||
        (ts.isQualifiedName(parent) && parent.left === node) ||
        (ts.isElementAccessExpression(parent) &&
          parent.expression === node &&
          ts.isStringLiteralLike(parent.argumentExpression)) ||
        (this.isPicked(parent) && parent.initializer === node)
      );
    };

    const isPassedOn = (node: TypeScript.Node): true | undefined => {
      if (ts.isIdentifier(node) && node !== name && node.text === name.text) {
        const { parent } = node;
        const found =
          ts.isShorthandPropertyAssignment(parent) && parent.name === node
            ? checker.getShorthandAssignmentValueSymbol(parent)
            : checker.getSymbolAtLocation(node);

        if (ts.isExportSpecifier(parent) || (found === symbol && !isMember(node))) {
          return true;
        }
      }

      return ts.forEachChild(node, isPassedOn);
    };

    return isPassedOn(source) ?? false;
  }

  private isExporting(opts: { file: string; unit: IZodPlannedUnit }): boolean {
    const keys = this.exportedBy(opts.file);

    return [...opts.unit.declarations].some((key) => {
      return keys.has(key);
    });
  }

  /** The declarations of everything the module `file` exports. */
  private exportedBy(file: string): ReadonlySet<string> {
    const known = this.exported.get(file);

    if (known) {
      return known;
    }

    const { typescript: ts, project } = this.opts;
    const program = project.ownerOf(file)?.service.getProgram();
    const source = program?.getSourceFile(file);
    const checker = program?.getTypeChecker();
    const module = source && checker?.getSymbolAtLocation(source);
    const found = new Set(
      checker && module
        ? checker.getExportsOfModule(module).flatMap((symbol) => {
            return ZodNameLocator.keysOf({
              typescript: ts,
              symbol:
                symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol,
            });
          })
        : [],
    );
    this.exported.set(file, found);

    return found;
  }

  private resolve(opts: {
    specifier: string;
    file: string;
    unit: IZodPlannedUnit;
  }): string | undefined {
    const { typescript: ts, project } = this.opts;
    const owner = project.ownerOf(opts.file) ?? project.ownerOf(opts.unit.file);
    const key = `${opts.file}|${opts.specifier}`;

    if (!this.resolutions.has(key)) {
      const found = ts.resolveModuleName(opts.specifier, opts.file, owner?.options ?? {}, ts.sys);
      this.resolutions.set(key, found.resolvedModule?.resolvedFileName);
    }

    return this.resolutions.get(key);
  }

  private usesOf(file: string): IModuleUse[] {
    const known = this.uses.get(file);

    if (known) {
      return known;
    }

    const { typescript: ts, project } = this.opts;
    const found: IModuleUse[] = [];
    const source = ts.createSourceFile(
      file,
      project.read(file) ?? '',
      ts.ScriptTarget.Latest,
      true,
    );

    const add = (specifier: TypeScript.Node | undefined, use: Omit<IModuleUse, 'specifier'>) => {
      if (specifier && ts.isStringLiteralLike(specifier)) {
        found.push({ specifier: specifier.text, ...use });
      }
    };

    const visit = (node: TypeScript.Node): void => {
      if (ts.isImportDeclaration(node)) {
        const bindings = node.importClause?.namedBindings;

        if (bindings && ts.isNamespaceImport(bindings)) {
          add(node.moduleSpecifier, {
            type: ModuleUseTypes.NAMESPACE,
            names: [],
            node: bindings,
          });
        } else if (bindings) {
          const names = bindings.elements.map((each) => {
            return (each.propertyName ?? each.name).text;
          });
          add(node.moduleSpecifier, { type: ModuleUseTypes.NAMED, names, node });
        }
      } else if (ts.isExportDeclaration(node)) {
        const clause = node.exportClause;

        if (clause === undefined) {
          add(node.moduleSpecifier, { type: ModuleUseTypes.STAR, names: [], node });
        } else if (ts.isNamespaceExport(clause)) {
          add(node.moduleSpecifier, { type: ModuleUseTypes.NAMESPACE_EXPORT, names: [], node });
        } else {
          const names = clause.elements.map((each) => {
            return (each.propertyName ?? each.name).text;
          });
          add(node.moduleSpecifier, { type: ModuleUseTypes.NAMED, names, node });
        }
      } else if (ts.isExternalModuleReference(node)) {
        add(node.expression, { type: ModuleUseTypes.REQUIRE, names: [], node });
      } else if (ts.isCallExpression(node)) {
        const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
        const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';

        if (isImport || isRequire) {
          const type = isImport ? ModuleUseTypes.DYNAMIC : ModuleUseTypes.REQUIRE;
          add(node.arguments[0], { type, names: [], node });
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
    this.uses.set(file, found);

    return found;
  }

  private packageOf(directory: string): IPackage | undefined {
    if (this.packages.has(directory)) {
      return this.packages.get(directory);
    }

    const path = join(directory, 'package.json');
    let found: IPackage | undefined;

    if (existsSync(path)) {
      const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));
      const fields = new Map(
        typeof manifest === 'object' && manifest !== null ? Object.entries(manifest) : [],
      );
      const name: unknown = fields.get('name');
      const hasEntry = ['exports', 'main', 'module', 'types', 'typings'].some((key) => {
        return fields.has(key);
      });
      found = {
        directory,
        name: typeof name === 'string' ? name : undefined,
        isInstallable: fields.get('private') !== true && hasEntry,
      };
    } else if (directory !== this.opts.root && dirname(directory) !== directory) {
      found = this.packageOf(dirname(directory));
    }

    this.packages.set(directory, found);

    return found;
  }

  /** The JavaScript and template files under the root. */
  private otherFiles(): string[] {
    this.others ??= CodemodFile.collect({ target: this.opts.root, pattern: OTHER_PATTERN });

    return this.others;
  }
}
