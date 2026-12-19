import { BaseHelper, getError } from '@venizia/ignis-helpers';
import { globSync, readFileSync } from 'node:fs';
import { join, matchesGlob, resolve } from 'node:path';
import {
  ArtifactStereotypes,
  ArtifactTypes,
  ScanSkipReasons,
  type IScanOptions,
  type IScanReport,
  type IScanSkipped,
  type IScannedArtifact,
  type TArtifactType,
} from './common/index.ts';
import type { CallExpression, Class } from 'oxc-parser';
import { StereotypeReexportResolver, type TDefinedType } from './reexport.ts';
import { SourceSyntax, type IParsedSource } from './syntax.ts';

/** Finds exported classes carrying a stereotype decorator by reading the source, never by running it. */
export class ArtifactScanner extends BaseHelper {
  private static instance?: ArtifactScanner;

  private constructor() {
    super({ scope: ArtifactScanner.name });
  }

  static getInstance(): ArtifactScanner {
    return (this.instance ??= new ArtifactScanner());
  }

  scan(opts: IScanOptions): IScannedArtifact[] {
    return this.scanWithReport(opts).artifacts;
  }

  /** `scan` plus the decorated classes a caller's own `ignore` pattern hid - the generator prints them so a stale pattern cannot drop an artifact in silence. */
  scanWithReport(opts: IScanOptions): IScanReport {
    const root = resolve(opts.root);
    const { kept, hidden } = this.partitionSourceFiles({
      root,
      defaultGlobs: ArtifactStereotypes.DEFAULT_IGNORE,
      userGlobs: opts.ignore ?? [],
    });
    const sourceModules = new Set(opts.sourceModules);
    // One resolver for both jobs: following re-exports to a stereotype is optional, finding the decorators an application defined is not.
    const reader = new StereotypeReexportResolver({ root, sourceModules });
    const resolver = opts.followReexports ? reader : undefined;
    const skipped: IScanSkipped[] = [];

    const artifacts = this.sortArtifacts(
      kept.flatMap((filePath) => {
        return this.scanFile({ filePath, sourceModules, resolver, reader, skipped });
      }),
    );
    const ignored = this.sortArtifacts(
      hidden.flatMap((filePath) => {
        return this.scanHiddenFile({ filePath, sourceModules, resolver, reader });
      }),
    );

    for (const artifact of ignored) {
      skipped.push({
        className: artifact.className,
        filePath: artifact.filePath,
        reason: ScanSkipReasons.IGNORED,
      });
    }

    return { artifacts, ignored, skipped };
  }

  /** A hidden file is only reported on, never a reason to fail: a scan error becomes one warning and the file contributes nothing. */
  private scanHiddenFile(opts: {
    filePath: string;
    sourceModules: Set<string>;
    resolver?: StereotypeReexportResolver;
    reader: StereotypeReexportResolver;
  }): IScannedArtifact[] {
    try {
      return this.scanFile({ ...opts, isHidden: true });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.for('scanHiddenFile').warn('Skipped hidden file %s | %s', opts.filePath, reason);

      return [];
    }
  }

  private sortArtifacts(artifacts: IScannedArtifact[]): IScannedArtifact[] {
    return artifacts.sort((a, b) => {
      return a.type.localeCompare(b.type) || a.className.localeCompare(b.className);
    });
  }

  /** `kept` feeds the index; `hidden` is what only a user pattern excluded (a default pattern wins, so tests and generated files are never reported). */
  private partitionSourceFiles(opts: {
    root: string;
    defaultGlobs: ReadonlyArray<string>;
    userGlobs: ReadonlyArray<string>;
  }): { kept: string[]; hidden: string[] } {
    const kept: string[] = [];
    const hidden: string[] = [];

    const sources = globSync(ArtifactStereotypes.SOURCE_GLOB, { cwd: opts.root });

    for (const relative of sources) {
      if (
        relative.endsWith('.d.ts') ||
        opts.defaultGlobs.some((pattern) => {
          return matchesGlob(relative, pattern);
        })
      ) {
        continue;
      }

      const target = opts.userGlobs.some((pattern) => {
        return matchesGlob(relative, pattern);
      })
        ? hidden
        : kept;
      target.push(join(opts.root, relative));
    }

    return { kept: kept.sort(), hidden: hidden.sort() };
  }

  private scanFile(opts: {
    filePath: string;
    sourceModules: Set<string>;
    resolver?: StereotypeReexportResolver;
    reader: StereotypeReexportResolver;
    skipped?: IScanSkipped[];
    isHidden?: boolean;
  }): IScannedArtifact[] {
    const { filePath, sourceModules, resolver, reader, skipped, isHidden = false } = opts;
    const source = SourceSyntax.parse({ filePath, text: readFileSync(filePath, 'utf8') });

    const stereotypeByLocalName = this.collectStereotypeImports({
      source,
      sourceModules,
      resolver,
    });

    const customByLocalName = this.collectCustomDecorators({
      source,
      reader,
      excluded: stereotypeByLocalName,
    });

    if (stereotypeByLocalName.size === 0 && customByLocalName.size === 0) {
      return [];
    }

    const exportedNames = this.collectExportClauseNames({ source });
    const found: IScannedArtifact[] = [];

    const classes = SourceSyntax.classes({ program: source.program });

    for (const { node, isExported, isDefault } of classes) {
      if (!node.id) {
        continue;
      }

      const className = node.id.name;
      const { types, unreadable } = this.artifactTypesOf({
        node,
        stereotypeByLocalName,
        customByLocalName,
        filePath,
        className,
      });

      if (types.length === 0 && unreadable.length > 0) {
        if (!isHidden) {
          skipped?.push({ className, filePath, reason: ScanSkipReasons.UNREADABLE_TYPE });
          this.logger
            .for('scanFile')
            .warn(
              'Skipped %s in %s | its decorator comes from an ArtifactTypes.define the scanner cannot read: %s',
              className,
              filePath,
              unreadable[0],
            );
        }

        continue;
      }

      if (types.length === 0) {
        continue;
      }

      if (types.length > 1) {
        throw getError({
          message: `[ArtifactScanner] ${filePath} | class ${className} carries ${types.length} stereotypes (${types.join(', ')}) - one class is one artifact`,
        });
      }

      const isNamedExport = (isExported && !isDefault) || exportedNames.has(className);
      const isAbstract = node.abstract;

      if (!isNamedExport || isAbstract) {
        if (!isHidden) {
          skipped?.push({
            className,
            filePath,
            reason: isAbstract ? ScanSkipReasons.ABSTRACT : ScanSkipReasons.NOT_EXPORTED,
          });
          this.logger
            .for('scanFile')
            .warn(
              'Skipped %s in %s | %s',
              className,
              filePath,
              isAbstract ? 'abstract' : 'not a named export',
            );
        }

        continue;
      }

      found.push({ className, filePath, type: types[0] });
    }

    return found;
  }

  /** local identifier -> stereotype name, for named imports from an IGNIS module or a caller-named source module (aliases resolved). */
  private collectStereotypeImports(opts: {
    source: IParsedSource;
    sourceModules: Set<string>;
    resolver?: StereotypeReexportResolver;
  }): Map<string, string> {
    const result = new Map<string, string>();
    // Only a name a class actually wears as a decorator is worth following through re-exports.
    const decoratorNames = opts.resolver
      ? this.collectClassDecoratorNames({ source: opts.source })
      : new Set<string>();

    const imports = SourceSyntax.namedImports({ program: opts.source.program });

    for (const { specifier, imported: name, local } of imports) {
      const isSourceModule =
        ArtifactStereotypes.SOURCE_MODULES.test(specifier) || opts.sourceModules.has(specifier);

      if (!isSourceModule && !opts.resolver) {
        continue;
      }

      if (!isSourceModule && !decoratorNames.has(local)) {
        continue;
      }

      const imported = isSourceModule
        ? name
        : opts.resolver?.originOf({ fromFile: opts.source.filePath, specifier, name });

      if (!imported) {
        continue;
      }

      const isStereotype =
        imported in ArtifactStereotypes.BY_DECORATOR ||
        imported === ArtifactStereotypes.ROOT_DECORATOR;

      if (isStereotype) {
        result.set(local, imported);
      }
    }

    return result;
  }

  /** The identifiers called as decorators on the file's top-level classes (`@service()`, `@kit.service()` is not followed). */
  private collectClassDecoratorNames(opts: { source: IParsedSource }): Set<string> {
    const names = new Set<string>();

    const classes = SourceSyntax.classes({ program: opts.source.program });

    for (const { node } of classes) {
      for (const decorator of node.decorators) {
        const expression = decorator.expression;

        if (expression.type === 'CallExpression' && expression.callee.type === 'Identifier') {
          names.add(expression.callee.name);
        }
      }
    }

    return names;
  }

  /**
   * local identifier -> type, for the decorators this file's classes wear that an application defined with
   * `ArtifactTypes.define`: declared in this file, or imported from a module whose chain of exports reaches the declaration.
   */
  private collectCustomDecorators(opts: {
    source: IParsedSource;
    reader: StereotypeReexportResolver;
    excluded: Map<string, string>;
  }): Map<string, TDefinedType> {
    const { source, reader, excluded } = opts;
    const result = new Map<string, TDefinedType>();
    const imported = new Map<string, { specifier: string; name: string }>();

    const imports = SourceSyntax.namedImports({ program: source.program });

    for (const entry of imports) {
      imported.set(entry.local, { specifier: entry.specifier, name: entry.imported });
    }

    const decoratorNames = this.collectClassDecoratorNames({ source });

    for (const local of decoratorNames) {
      if (excluded.has(local)) {
        continue;
      }

      const origin = imported.get(local);
      const type = origin
        ? reader.customTypeOf({ fromFile: source.filePath, ...origin })
        : reader.definedTypeIn({ source, name: local });

      if (type) {
        result.set(local, type);
      }
    }

    return result;
  }

  private collectExportClauseNames(opts: { source: IParsedSource }): Set<string> {
    const names = new Set<string>();

    const clauses = SourceSyntax.exportClauses({ program: opts.source.program });

    for (const clause of clauses) {
      // A clause with a source re-exports another module's name; a type-only one exports no value.
      if (clause.isTypeOnly || clause.source !== undefined) {
        continue;
      }

      for (const element of clause.names) {
        if (element.isTypeOnly) {
          continue;
        }

        names.add(element.local);
      }
    }

    return names;
  }

  private artifactTypesOf(opts: {
    node: Class;
    stereotypeByLocalName: Map<string, string>;
    customByLocalName: Map<string, TDefinedType>;
    filePath: string;
    className: string;
  }): { types: string[]; unreadable: string[] } {
    const { node, stereotypeByLocalName, customByLocalName, filePath, className } = opts;
    const types: string[] = [];
    const unreadable: string[] = [];

    for (const decorator of node.decorators) {
      const expression = decorator.expression;

      if (expression.type !== 'CallExpression' || expression.callee.type !== 'Identifier') {
        continue;
      }

      const custom = customByLocalName.get(expression.callee.name);

      if (custom) {
        if ('type' in custom) {
          types.push(custom.type);
        } else {
          unreadable.push(custom.unreadable);
        }

        continue;
      }

      const stereotype = stereotypeByLocalName.get(expression.callee.name);

      if (!stereotype) {
        continue;
      }

      if (stereotype !== ArtifactStereotypes.ROOT_DECORATOR) {
        types.push(ArtifactStereotypes.BY_DECORATOR[stereotype]);
        continue;
      }

      const type = this.typeOfInjectableCall({ call: expression });

      if (!type) {
        this.logger
          .for('artifactTypesOf')
          .warn(
            'Skipped %s in %s | @injectable type is not a literal or ArtifactTypes.<NAME>',
            className,
            filePath,
          );
        continue;
      }

      types.push(type);
    }

    return { types, unreadable };
  }

  private typeOfInjectableCall(opts: { call: CallExpression }): TArtifactType | undefined {
    const [argument] = opts.call.arguments;

    if (argument?.type !== 'ObjectExpression') {
      return undefined;
    }

    const value = SourceSyntax.assignmentOf({ object: argument, name: 'type' });
    const literal = SourceSyntax.stringOf({ node: value });

    if (literal !== undefined) {
      return this.asArtifactType({ raw: literal });
    }

    if (
      value?.type === 'MemberExpression' &&
      !value.computed &&
      value.property.type === 'Identifier' &&
      value.object.type === 'Identifier' &&
      value.object.name === 'ArtifactTypes'
    ) {
      return this.asArtifactType({ raw: value.property.name.toLowerCase() });
    }

    return undefined;
  }

  private asArtifactType(opts: { raw: string }): TArtifactType | undefined {
    const { raw } = opts;

    return ArtifactStereotypes.EMIT_ORDER.map((entry) => {
      return entry.type;
    })
      .concat(ArtifactTypes.MODEL)
      .find((type) => {
        return type === raw;
      });
  }
}
