import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type * as Oxc from 'oxc-parser';
import { AstNode } from './common';

/** The nearest package.json at or above a folder: where it is, and what it says. */
export interface IPackageManifest {
  directory: string;
  name: string | undefined;
  dependencies: ReadonlyArray<string>;
}

/** Whether a declared name is a type (an interface or a type alias) or something with a runtime value (a class, a function, a const, an enum, a namespace). */
type TDeclarationType = 'type' | 'value';

/**
 * The type names the installed `@venizia/*` packages export, read from their published `.d.ts` files: the names a project
 * must import, not write again. Only interfaces and type aliases count (a class or a const is not a type your own
 * `interface Logger` copies). A declaration scan only (the `oxc-parser` parser, no program, no type check), memoized per
 * package for the life of the process: after an upgrade a lint server must be restarted to read the new names.
 *
 * The parser is loaded on the first scan, so a project that never runs a rule that needs the names never loads it. It
 * does not read the project's own TypeScript, so any version of it works.
 *
 * It never stops a lint run, and it is never silent: a package.json that cannot be read only means fewer names, but a
 * parser that cannot be loaded, or a `.d.ts` that does not parse, is a problem that `drainProblems` hands to the caller once
 * per package, to be reported as a finding.
 */
export class FrameworkExports {
  static readonly SCOPE = '@venizia/';

  private static readonly manifests = new Map<string, IPackageManifest | null>();
  private static readonly packages = new Map<string, Map<string, string>>();
  private static readonly problems = new Map<string, string>();
  private static readonly reported = new Set<string>();
  private static parser: typeof Oxc | undefined;
  private static parserFailed = false;

  /** `value` as the oxc-parser module when it has the `parseSync` this scan uses. */
  private static isParser(value: unknown): value is typeof Oxc {
    return (
      typeof value === 'object' &&
      value !== null &&
      typeof Reflect.get(value, 'parseSync') === 'function'
    );
  }

  /** Records what stopped a read, once per `key` (a package, or the parser itself). */
  private static problem(opts: { key: string; message: string }): void {
    if (!FrameworkExports.problems.has(opts.key)) {
      FrameworkExports.problems.set(opts.key, opts.message);
    }
  }

  /** The problems no caller has been handed yet, each handed out once for the life of the process. */
  static drainProblems(): string[] {
    const fresh: string[] = [];

    for (const [key, message] of FrameworkExports.problems) {
      if (!FrameworkExports.reported.has(key)) {
        FrameworkExports.reported.add(key);
        fresh.push(message);
      }
    }

    return fresh;
  }

  /** The text of a file, or `undefined` when it cannot be read. */
  private static readText(opts: { file: string }): string | undefined {
    try {
      return readFileSync(opts.file, 'utf8');
      // eslint-disable-next-line @venizia/no-silent-catch -- an unreadable file only means fewer names
    } catch {
      return undefined;
    }
  }

  /** A JSON file, or `undefined` when it cannot be read or does not parse. */
  private static readJSON(opts: { file: string }): unknown {
    const text = FrameworkExports.readText(opts);

    if (text === undefined) {
      return undefined;
    }

    try {
      return JSON.parse(text);
      // eslint-disable-next-line @venizia/no-silent-catch -- a package.json that does not parse only means fewer names
    } catch {
      return undefined;
    }
  }

  /** oxc-parser, loaded on the first call and kept; `undefined` when it cannot be loaded (a problem is recorded once). */
  private static loadParser(): typeof Oxc | undefined {
    if (FrameworkExports.parser !== undefined || FrameworkExports.parserFailed) {
      return FrameworkExports.parser;
    }

    try {
      const loaded: unknown = require('oxc-parser');

      if (FrameworkExports.isParser(loaded)) {
        FrameworkExports.parser = loaded;

        return loaded;
      }

      FrameworkExports.problem({
        key: 'oxc-parser',
        message:
          'oxc-parser loaded without parseSync: the type names of the @venizia packages are not read',
      });
    } catch (error) {
      FrameworkExports.problem({
        key: 'oxc-parser',
        message: `oxc-parser cannot be loaded, so the type names of the @venizia packages are not read | ${error instanceof Error ? error.message : String(error)}`,
      });
    }

    FrameworkExports.parserFailed = true;

    return undefined;
  }

  /** The nearest package.json at or above `directory`. */
  static manifestFor(opts: { directory: string }): IPackageManifest | undefined {
    const { directory } = opts;
    const cached = FrameworkExports.manifests.get(directory);

    if (cached !== undefined) {
      return cached ?? undefined;
    }

    const file = join(directory, 'package.json');
    let found: IPackageManifest | undefined;

    if (existsSync(file)) {
      const parsed = FrameworkExports.readJSON({ file });
      const name = AstNode.readField({ node: parsed, key: 'name' });
      const names = ['dependencies', 'peerDependencies'].flatMap((key) => {
        const group = AstNode.readField({ node: parsed, key });

        return typeof group === 'object' && group !== null ? Object.keys(group) : [];
      });

      found = {
        directory,
        name: typeof name === 'string' ? name : undefined,
        dependencies: names.filter((entry) => {
          return entry.startsWith(FrameworkExports.SCOPE);
        }),
      };
    } else {
      const parent = dirname(directory);
      found =
        parent === directory ? undefined : FrameworkExports.manifestFor({ directory: parent });
    }

    FrameworkExports.manifests.set(directory, found ?? null);

    return found;
  }

  /** The folder of the installed package `name`, looked up from `directory` upwards. */
  private static locate(opts: { name: string; directory: string }): string | undefined {
    const candidate = join(opts.directory, 'node_modules', opts.name);

    if (existsSync(join(candidate, 'package.json'))) {
      return candidate;
    }

    const parent = dirname(opts.directory);

    return parent === opts.directory
      ? undefined
      : FrameworkExports.locate({ name: opts.name, directory: parent });
  }

  /** Every `.d.ts` path an `exports` value names, with the subpath it is reached by. */
  private static entriesOf(opts: { manifest: unknown }): Array<{ subpath: string; file: string }> {
    const { manifest } = opts;
    const exported = AstNode.readField({ node: manifest, key: 'exports' });

    const declarations = (value: unknown): Array<string> => {
      if (typeof value === 'string') {
        return /\.d\.[cm]?ts$/.test(value) ? [value] : [];
      }

      return typeof value === 'object' && value !== null
        ? Object.values(value).flatMap((entry) => {
            return declarations(entry);
          })
        : [];
    };

    if (typeof exported === 'object' && exported !== null) {
      return Object.entries(exported).flatMap(([key, value]) => {
        return declarations(value).map((file) => {
          return { subpath: key === '.' ? '' : key.slice(1), file };
        });
      });
    }

    const legacy = AstNode.readField({ node: manifest, key: 'types' });

    return typeof legacy === 'string' ? [{ subpath: '', file: legacy }] : [];
  }

  /** The declaration file a relative specifier points at (`./x.js` is `./x.d.ts`). */
  private static resolveRelative(opts: { from: string; specifier: string }): string | undefined {
    const base = resolve(dirname(opts.from), opts.specifier.replace(/\.(?:[cm]?js|[cm]?ts)$/, ''));

    return [`${base}.d.ts`, `${base}.d.mts`, join(base, 'index.d.ts')].find((file) => {
      return existsSync(file);
    });
  }

  /** The name an export clause or an export-all gives: an identifier, or a string literal (`export { a as 'b' }`). */
  private static moduleExportName(opts: { node: Oxc.ModuleExportName }): string {
    return opts.node.type === 'Literal' ? opts.node.value : opts.node.name;
  }

  /** What a declaration statement declares: a name and what it is. A statement that declares nothing a module exports gives none. */
  private static declaredBy(opts: {
    statement: Oxc.Statement | Oxc.ExportDefaultDeclarationKind;
  }): Array<{ name: string; type: TDeclarationType }> {
    const { statement } = opts;

    switch (statement.type) {
      case 'TSInterfaceDeclaration':
      case 'TSTypeAliasDeclaration': {
        return [{ name: statement.id.name, type: 'type' }];
      }
      case 'ClassDeclaration':
      case 'FunctionDeclaration':
      case 'TSDeclareFunction':
      case 'TSEnumDeclaration': {
        return statement.id ? [{ name: statement.id.name, type: 'value' }] : [];
      }
      case 'TSModuleDeclaration': {
        return statement.id.type === 'Identifier'
          ? [{ name: statement.id.name, type: 'value' }]
          : [];
      }
      case 'VariableDeclaration': {
        return statement.declarations.flatMap((declaration) => {
          return declaration.id.type === 'Identifier'
            ? [{ name: declaration.id.name, type: 'value' as const }]
            : [];
        });
      }
      default: {
        return [];
      }
    }
  }

  /** The declaration an `export` or `export default` statement carries, or the statement itself. */
  private static innerOf(opts: {
    statement: Oxc.Statement;
  }): Oxc.Statement | Oxc.ExportDefaultDeclarationKind {
    const { statement } = opts;

    if (statement.type === 'ExportDefaultDeclaration') {
      return statement.declaration;
    }

    return statement.type === 'ExportNamedDeclaration' && statement.declaration
      ? statement.declaration
      : statement;
  }

  /**
   * The names `file` exports, each with what it is, following `export *` into relative files and into other `@venizia/*`
   * packages (an umbrella package re-exports its siblings). A name re-exported by `export { X } from` takes the type it has
   * where it is declared; `export type { X }` is a type whatever the target says. `owner` is the package the problems are
   * recorded for.
   */
  private static namesOf(opts: {
    parser: typeof Oxc;
    owner: string;
    file: string;
    seen: Set<string>;
  }): Map<string, TDeclarationType> {
    const { parser, owner, file, seen } = opts;
    const names = new Map<string, TDeclarationType>();
    const text = FrameworkExports.readText({ file });

    if (seen.has(file) || text === undefined) {
      return names;
    }

    seen.add(file);

    const parsed = parser.parseSync(file, text);

    if (parsed.errors.length > 0) {
      FrameworkExports.problem({
        key: owner,
        message: `the type names of ${owner} are not read: ${file} does not parse | ${parsed.errors[0].message}`,
      });

      return names;
    }

    const statements = parsed.program.body;

    // What the file declares, exported or not: `declare class X {}` then `export { X }` is a value.
    const locals = new Map<string, TDeclarationType>();

    for (const statement of statements) {
      const declared = FrameworkExports.declaredBy({
        statement: FrameworkExports.innerOf({ statement }),
      });

      for (const { name, type } of declared) {
        // An interface merged with a class or a namespace of the same name has a value too.
        locals.set(name, locals.get(name) === 'value' ? 'value' : type);
      }
    }

    for (const statement of statements) {
      if (statement.type === 'ExportAllDeclaration') {
        FrameworkExports.addExportAll({ parser, owner, file, statement, names, seen });
      } else if (
        statement.type === 'ExportDefaultDeclaration' ||
        (statement.type === 'ExportNamedDeclaration' && statement.declaration)
      ) {
        const declared = FrameworkExports.declaredBy({
          statement: FrameworkExports.innerOf({ statement }),
        });

        for (const { name, type } of declared) {
          names.set(name, locals.get(name) ?? type);
        }
      } else if (statement.type === 'ExportNamedDeclaration') {
        FrameworkExports.addExportNames({ parser, owner, file, statement, locals, names, seen });
      }
    }

    return names;
  }

  /** `export * from './x'` and `export * from '@venizia/y'`; `export * as ns from` adds no type name. */
  private static addExportAll(opts: {
    parser: typeof Oxc;
    owner: string;
    file: string;
    statement: Oxc.ExportAllDeclaration;
    names: Map<string, TDeclarationType>;
    seen: Set<string>;
  }): void {
    const { parser, owner, file, statement, names, seen } = opts;
    const specifier = statement.source.value;

    if (statement.exported) {
      return;
    }

    if (specifier.startsWith('.')) {
      const target = FrameworkExports.resolveRelative({ from: file, specifier });

      if (target) {
        const targetNames = FrameworkExports.namesOf({ parser, owner, file: target, seen });

        for (const [name, declared] of targetNames) {
          names.set(name, declared);
        }
      }
    } else if (specifier.startsWith(FrameworkExports.SCOPE)) {
      const sibling = FrameworkExports.locate({ name: specifier, directory: dirname(file) });

      if (sibling) {
        const siblingNames = FrameworkExports.readPackage({ directory: sibling }).keys();

        for (const name of siblingNames) {
          names.set(name, 'type');
        }
      }
    }
  }

  /** `export { X, Y as Z }`, with or without `from`. */
  private static addExportNames(opts: {
    parser: typeof Oxc;
    owner: string;
    file: string;
    statement: Oxc.ExportNamedDeclaration;
    locals: Map<string, TDeclarationType>;
    names: Map<string, TDeclarationType>;
    seen: Set<string>;
  }): void {
    const { parser, owner, file, statement, locals, names, seen } = opts;
    const specifier = statement.source?.value;
    const remote =
      specifier?.startsWith('.') === true
        ? FrameworkExports.resolveRelative({ from: file, specifier })
        : undefined;
    const there = remote
      ? FrameworkExports.namesOf({ parser, owner, file: remote, seen: new Set(seen) })
      : undefined;

    for (const element of statement.specifiers) {
      const original = FrameworkExports.moduleExportName({ node: element.local });
      const declared: TDeclarationType | undefined =
        statement.exportKind === 'type' || element.exportKind === 'type'
          ? 'type'
          : specifier === undefined
            ? locals.get(original)
            : there?.get(original);

      if (declared !== undefined) {
        names.set(FrameworkExports.moduleExportName({ node: element.exported }), declared);
      }
    }
  }

  /** Type name to the specifier that exports it (`@venizia/ignis-helpers/common`), for one installed package. */
  private static readPackage(opts: { directory: string }): Map<string, string> {
    const { directory } = opts;
    const cached = FrameworkExports.packages.get(directory);

    if (cached) {
      return cached;
    }

    const exported = new Map<string, string>();
    FrameworkExports.packages.set(directory, exported);

    const parser = FrameworkExports.loadParser();
    const manifest = FrameworkExports.readJSON({ file: join(directory, 'package.json') });
    const name = AstNode.readField({ node: manifest, key: 'name' });

    if (!parser || typeof name !== 'string') {
      return exported;
    }

    // A name reachable from several entries is imported from the narrowest one: `/common` over the root that re-exports it.
    const sizes = new Map<string, number>();

    const entryPoints = FrameworkExports.entriesOf({ manifest });

    for (const { subpath, file } of entryPoints) {
      const path = resolve(directory, file);

      if (!existsSync(path)) {
        continue;
      }

      const declared = FrameworkExports.namesOf({
        parser,
        owner: name,
        file: path,
        seen: new Set(),
      });
      const types = [...declared]
        .filter(([, type]) => {
          return type === 'type';
        })
        .map(([entry]) => {
          return entry;
        });

      for (const entry of types) {
        if (types.length < (sizes.get(entry) ?? Number.POSITIVE_INFINITY)) {
          sizes.set(entry, types.length);
          exported.set(entry, `${name}${subpath}`);
        }
      }
    }

    return exported;
  }

  /**
   * The type names the `@venizia/*` packages that `directory`'s project depends on export, each with the specifier to import
   * it from. The project's own package is left out: it may declare what it exports.
   */
  static of(opts: { directory: string }): Map<string, string> {
    const manifest = FrameworkExports.manifestFor({ directory: opts.directory });
    const all = new Map<string, string>();

    if (!manifest) {
      return all;
    }

    for (const dependency of manifest.dependencies) {
      const installed = FrameworkExports.locate({
        name: dependency,
        directory: manifest.directory,
      });

      if (!installed || dependency === manifest.name) {
        continue;
      }

      const installedTypes = FrameworkExports.readPackage({ directory: installed });

      for (const [name, specifier] of installedTypes) {
        if (!all.has(name)) {
          all.set(name, specifier);
        }
      }
    }

    return all;
  }
}
