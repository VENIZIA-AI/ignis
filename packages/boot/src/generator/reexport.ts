import { BaseHelper } from '@venizia/ignis-helpers';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CallExpression } from 'oxc-parser';
import { ResolverFactory } from 'oxc-resolver';
import { ArtifactStereotypes } from './common/index.ts';
import { ExportClauseKinds, SourceSyntax, type IParsedSource } from './syntax.ts';

/** What `ArtifactTypes.define` stands for in a scan: its type, or why the scanner cannot read it. */
export type TDefinedType = { type: string } | { unreadable: string };

/** Follows a named import through `export *` and renaming re-exports until it reaches a source module, so a framework that re-exports the kernel's decorators is recognised. Reads declarations only; never builds a type-checked program. */
export class StereotypeReexportResolver extends BaseHelper {
  static readonly MAX_DEPTH = 10;

  /** What a resolved file must look like to be read: a script or a declaration file, never an asset a bundler loads. */
  private static readonly SOURCE_FILE = /\.[cm]?[jt]sx?$/;

  private readonly resolver: ResolverFactory;
  private readonly sourceModules: Set<string>;
  /** One scan reads the same barrels many times: resolutions, parsed files and answers are memoized per resolver. */
  private readonly resolutions = new Map<string, string | undefined>();
  private readonly sources = new Map<string, IParsedSource>();
  private readonly origins = new Map<string, string | undefined>();
  private readonly customTypes = new Map<string, TDefinedType | undefined>();

  constructor(opts: { root: string; sourceModules: Set<string> }) {
    super({ scope: StereotypeReexportResolver.name });
    this.sourceModules = opts.sourceModules;
    this.resolver = StereotypeReexportResolver.resolverFor({ root: opts.root });
  }

  /** A resolver that reads like a bundler: TypeScript files before JavaScript, `.js` standing for its `.ts` source, and the nearest tsconfig's `paths`. */
  private static resolverFor(opts: { root: string }): ResolverFactory {
    const configFile = StereotypeReexportResolver.configFileFrom({ directory: opts.root });

    return new ResolverFactory({
      tsconfig: configFile ? { configFile } : undefined,
      extensions: ['.ts', '.tsx', '.d.ts', '.js', '.jsx'],
      extensionAlias: {
        '.js': ['.ts', '.tsx', '.d.ts', '.js'],
        '.ts': ['.ts', '.d.ts'],
        '.tsx': ['.tsx', '.d.ts'],

        '.mts': ['.mts', '.d.mts'],
        '.cts': ['.cts', '.d.cts'],
        '.jsx': ['.tsx', '.d.ts', '.jsx'],
        '.mjs': ['.mts', '.d.mts', '.mjs'],
        '.cjs': ['.cts', '.d.cts', '.cjs'],
      },
      conditionNames: ['types', 'import', 'default'],
      mainFields: ['types', 'typings', 'main'],
    });
  }

  /** The nearest `tsconfig.json` from `directory` upward. */
  private static configFileFrom(opts: { directory: string }): string | undefined {
    let directory = opts.directory;

    for (;;) {
      const candidate = join(directory, 'tsconfig.json');

      if (existsSync(candidate)) {
        return candidate;
      }

      const parent = dirname(directory);

      if (parent === directory) {
        return undefined;
      }

      directory = parent;
    }
  }

  /** The kernel name `name` (exported by `specifier`, as seen from `fromFile`) originates as, or `undefined` when the chain never reaches a source module. */
  originOf(opts: { fromFile: string; specifier: string; name: string }): string | undefined {
    const key = `${dirname(opts.fromFile)}|${opts.specifier}|${opts.name}`;

    if (!this.origins.has(key)) {
      const found = this.walk({ ...opts, depth: 0, seen: new Set<string>() });
      this.origins.set(key, typeof found === 'string' ? found : undefined);
    }

    return this.origins.get(key);
  }

  /**
   * What an application's own decorator stands for: `name`, exported by `specifier` as seen from `fromFile`, is followed
   * through re-exports to `const name = ArtifactTypes.define({ type: '<literal>', ... })`. `undefined` when the chain ends
   * anywhere else (a built-in stereotype, a function that is not a `define`); `unreadable` when it ends at something that
   * looks like a `define` the scanner cannot read.
   */
  customTypeOf(opts: {
    fromFile: string;
    specifier: string;
    name: string;
  }): TDefinedType | undefined {
    const key = `${dirname(opts.fromFile)}|${opts.specifier}|${opts.name}`;

    if (!this.customTypes.has(key)) {
      const found = this.walk({
        ...opts,
        depth: 0,
        seen: new Set<string>(),
        declaredIn: (declared) => {
          return this.definedTypeIn(declared);
        },
      });
      this.customTypes.set(key, typeof found === 'object' ? found : undefined);
    }

    return this.customTypes.get(key);
  }

  /** What `name` is among the top-level statements of `source`: a readable `ArtifactTypes.define`, one the scanner cannot read, or neither (`undefined`). */
  definedTypeIn(opts: { source: IParsedSource; name: string }): TDefinedType | undefined {
    const { source, name } = opts;

    const variables = SourceSyntax.variables({ program: source.program });

    for (const declaration of variables) {
      if (declaration.id.type !== 'Identifier' || declaration.id.name !== name) {
        continue;
      }

      const call = declaration.init;
      const annotation = declaration.id.typeAnnotation;

      // A .d.ts carries no call. Only a declaration typed as what `define` returns (a decorator taking the registration options) is one.
      if (
        !call &&
        source.isDeclarationFile &&
        annotation &&
        source.text.slice(annotation.start, annotation.end).includes('IArtifactRegistrationOptions')
      ) {
        return {
          unreadable:
            'it is declared in a built package (a .d.ts carries no define call) | scan the package source, or list the classes by hand',
        };
      }

      if (call?.type !== 'CallExpression' || !this.isDefineCall({ source, call })) {
        continue;
      }

      if (!this.isArtifactTypesDefine({ source, call })) {
        return {
          unreadable:
            'ArtifactTypes is not imported by name from @venizia/ignis or @venizia/ignis-kernel in that file (a barrel, a namespace import or an alias of your own)',
        };
      }

      const type = this.literalTypeOf({ call });

      return type === undefined ? { unreadable: "its 'type' is not a string literal" } : { type };
    }

    return undefined;
  }

  /** `<something>.ArtifactTypes.define(...)` or `ArtifactTypes.define(...)` by shape alone, whatever `ArtifactTypes` is bound to. */
  private isDefineCall(opts: { source: IParsedSource; call: CallExpression }): boolean {
    const { source, call } = opts;
    const callee = call.callee;

    if (
      callee.type !== 'MemberExpression' ||
      callee.computed ||
      callee.property.type !== 'Identifier' ||
      callee.property.name !== 'define'
    ) {
      return false;
    }

    const receiver = callee.object;

    if (receiver.type === 'MemberExpression') {
      return (
        !receiver.computed &&
        receiver.property.type === 'Identifier' &&
        receiver.property.name === 'ArtifactTypes'
      );
    }

    return (
      receiver.type === 'Identifier' &&
      (receiver.name === 'ArtifactTypes' ||
        this.importedNameOf({ source, local: receiver.name }) === 'ArtifactTypes')
    );
  }

  /** The name `local` has in the module it is imported from (`import { ArtifactTypes as AT }` answers `ArtifactTypes` for `AT`). */
  private importedNameOf(opts: { source: IParsedSource; local: string }): string | undefined {
    return SourceSyntax.namedImports({ program: opts.source.program }).find((entry) => {
      return entry.local === opts.local;
    })?.imported;
  }

  /** `ArtifactTypes.define(...)` where `ArtifactTypes` is imported from a source module in this file. */
  private isArtifactTypesDefine(opts: { source: IParsedSource; call: CallExpression }): boolean {
    const { source, call } = opts;
    const callee = call.callee;

    if (
      callee.type !== 'MemberExpression' ||
      callee.computed ||
      callee.property.type !== 'Identifier' ||
      callee.property.name !== 'define' ||
      callee.object.type !== 'Identifier'
    ) {
      return false;
    }

    const local = callee.object.name;

    return SourceSyntax.namedImports({ program: source.program }).some((entry) => {
      return (
        this.isSourceModule({ specifier: entry.specifier }) &&
        entry.local === local &&
        entry.imported === 'ArtifactTypes'
      );
    });
  }

  private literalTypeOf(opts: { call: CallExpression }): string | undefined {
    const [argument] = opts.call.arguments;

    if (argument?.type !== 'ObjectExpression') {
      return undefined;
    }

    return SourceSyntax.stringOf({
      node: SourceSyntax.assignmentOf({ object: argument, name: 'type' }),
      isTemplateAllowed: true,
    });
  }

  private resolveFile(opts: { fromFile: string; specifier: string }): string | undefined {
    const key = `${dirname(opts.fromFile)}|${opts.specifier}`;

    if (!this.resolutions.has(key)) {
      const { path } = this.resolver.resolveFileSync(opts.fromFile, opts.specifier);
      this.resolutions.set(
        key,
        path !== undefined && StereotypeReexportResolver.SOURCE_FILE.test(path) ? path : undefined,
      );
    }

    return this.resolutions.get(key);
  }

  private parse(opts: { file: string }): IParsedSource {
    let source = this.sources.get(opts.file);

    if (!source) {
      try {
        source = SourceSyntax.parse({ filePath: opts.file, text: readFileSync(opts.file, 'utf8') });
      } catch (error) {
        // A file reached through an import (a barrel, a package) that the parser cannot read says nothing about the decorators; the scan goes on without it.
        this.logger
          .for('parse')
          .warn(
            'Skipped unreadable file %s | %s',
            opts.file,
            error instanceof Error ? error.message : String(error),
          );
        source = SourceSyntax.parse({ filePath: opts.file, text: '' });
      }

      this.sources.set(opts.file, source);
    }

    return source;
  }

  private isSourceModule(opts: { specifier: string }): boolean {
    return (
      ArtifactStereotypes.SOURCE_MODULES.test(opts.specifier) ||
      this.sourceModules.has(opts.specifier)
    );
  }

  /** The chain behind an import: a source-module name (a `string`) or, with `declaredIn`, what the declaring file says. */
  private walk(opts: {
    fromFile: string;
    specifier: string;
    name: string;
    depth: number;
    seen: Set<string>;
    /** Reads what a file declares itself under `name`; set, the chain ends at a declaration, and a source module ends it with no answer. */
    declaredIn?: (opts: { source: IParsedSource; name: string }) => TDefinedType | undefined;
  }): string | TDefinedType | undefined {
    const { fromFile, specifier, name, depth, seen, declaredIn } = opts;

    if (this.isSourceModule({ specifier })) {
      return declaredIn ? undefined : name;
    }

    if (depth >= StereotypeReexportResolver.MAX_DEPTH) {
      return undefined;
    }

    const resolved = this.resolveFile({ fromFile, specifier });
    const visit = `${resolved}#${name}`;

    if (!resolved || seen.has(visit)) {
      return undefined;
    }

    seen.add(visit);

    const source = this.parse({ file: resolved });
    const declared = declaredIn?.({ source, name });

    if (declared !== undefined) {
      return declared;
    }

    const next = (target: {
      specifier: string;
      name: string;
    }): string | TDefinedType | undefined => {
      return this.walk({ fromFile: resolved, ...target, depth: depth + 1, seen, declaredIn });
    };

    const importedBy = new Map<string, { specifier: string; name: string }>();

    const imports = SourceSyntax.namedImports({ program: source.program });
    const clauses = SourceSyntax.exportClauses({ program: source.program });

    for (const entry of imports) {
      importedBy.set(entry.local, { specifier: entry.specifier, name: entry.imported });
    }

    for (const clause of clauses) {
      if (clause.isTypeOnly) {
        continue;
      }

      if (clause.kind === ExportClauseKinds.ALL) {
        const origin = clause.source ? next({ specifier: clause.source, name }) : undefined;

        if (origin) {
          return origin;
        }

        continue;
      }

      if (clause.kind !== ExportClauseKinds.NAMED) {
        continue;
      }

      const element = clause.names.find((entry) => {
        return entry.exported === name;
      });

      if (!element) {
        continue;
      }

      if (clause.source) {
        return next({ specifier: clause.source, name: element.local });
      }

      const imported = importedBy.get(element.local);

      return imported ? next(imported) : undefined;
    }

    return undefined;
  }
}
