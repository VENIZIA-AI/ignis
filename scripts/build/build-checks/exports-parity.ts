import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API, ModuleKind, ModuleResolutionKind, SymbolFlags } from 'typescript/async';

/**
 * The value names a declaration file exports, and the keys its built module has at runtime. They must be
 * the same set: 0.4.8-2 shipped `PostgresErrorCodes` and `RecordUtility` as declarations that no entry
 * point exported (#913), and nothing noticed.
 */
export class ExportsParity {
  private static readonly OPTIONS = {
    module: ModuleKind.NodeNext,
    moduleResolution: ModuleResolutionKind.NodeNext,
    skipLibCheck: true,
    noEmit: true,
  };

  /** TS1362: "'X' cannot be used as a value because it was exported using 'export type'". */
  private static readonly TYPE_ONLY_EXPORT_CODE = 1362;

  /** What a value is: a class, function, variable, enum or member, as the checker counts it. */
  private static readonly VALUE_FLAGS = SymbolFlags.Value;

  /**
   * The names `dts` exports that exist at runtime when TypeScript is asked: classes, functions, variables,
   * enums. Interfaces and type aliases are not values. A name a barrel re-exports with `export type` is
   * not one either: the checker is asked for the meanings of the symbol without a type-only alias, so it
   * leaves the name out.
   */
  static async typedValues(opts: { dts: string }): Promise<string[]> {
    const api = new API({ cwd: process.cwd() });

    try {
      const program = await api.createProgram([opts.dts], ExportsParity.OPTIONS);
      const { checker } = program.getProject();
      const module = await checker.getSymbolOfSourceFile(opts.dts);

      if (!module) {
        return [];
      }

      const names: string[] = [];

      for (const symbol of await checker.getExportsOfModule(module)) {
        const isAlias = (symbol.flags & SymbolFlags.Alias) !== 0;
        const resolved = isAlias ? await checker.getAliasedSymbol(symbol) : symbol;

        // A module re-exported as a namespace (`export * as X`) is a value of the built module; a `namespace` block a
        // declaration file only describes is not. The symbol of a file is named after its path, in quotes.
        const isModuleNamespace = resolved.name.startsWith('"');
        const isValue =
          (resolved.flags & ExportsParity.VALUE_FLAGS) !== 0 &&
          (isModuleNamespace || (resolved.flags & SymbolFlags.ValueModule) === 0);

        if (isValue && /^[A-Za-z_$][\w$]*$/.test(symbol.name)) {
          names.push(symbol.name);
        }
      }

      const typeOnly = await ExportsParity.typeOnlyNames({ api, dts: opts.dts, names });

      return names.filter((name) => !typeOnly.has(name));
    } finally {
      await api.close();
    }
  }

  /**
   * The names TypeScript refuses as a value with TS1362. A probe module uses each name as a value through a named
   * import, which makes the compiler say what is wrong; `export type *` and `export type { X }` leave a symbol
   * that still looks like a class, so its flags cannot tell.
   */
  private static async typeOnlyNames(opts: {
    api: API;
    dts: string;
    names: string[];
  }): Promise<Set<string>> {
    const { api, dts, names } = opts;
    const folder = mkdtempSync(join(tmpdir(), 'exports-parity-'));
    const probe = join(folder, 'probe.mts');
    const imported = names.map((name) => (name === 'default' ? 'default as __default' : name));
    const text = [
      `import { ${imported.join(', ')} } from '${dts.replace(/\.d\.ts$/, '.js')}';`,
      ...names.map((name) => `void ${name === 'default' ? '__default' : name};`),
    ].join('\n');

    try {
      writeFileSync(probe, text);

      const program = await api.createProgram([probe], ExportsParity.OPTIONS);
      const found = new Set<string>();

      for (const diagnostic of await program.getSemanticDiagnostics(probe)) {
        if (diagnostic.code === ExportsParity.TYPE_ONLY_EXPORT_CODE) {
          const local = text.slice(diagnostic.pos, diagnostic.end);

          found.add(local === '__default' ? 'default' : local);
        }
      }

      return found;
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  /** The built module at `file`: its keys, and which of them hold `undefined` (a key that is there with nothing behind it is the symptom this gate exists for). */
  static async load(opts: { file: string }): Promise<{ keys: string[]; undefinedKeys: string[] }> {
    const loaded: Record<string, unknown> = await import(opts.file);
    const keys = Object.keys(loaded);

    return { keys, undefinedKeys: keys.filter((key) => loaded[key] === undefined) };
  }

  /**
   * Names typed but absent or `undefined` at runtime, and names present at runtime but untyped. A `default` the
   * runtime has and the declaration lacks is not extra: bun adds one to a CommonJS module. A typed `default` is
   * required to be defined.
   */
  static diff(opts: { typed: string[]; runtime: { keys: string[]; undefinedKeys: string[] } }): {
    missing: string[];
    extra: string[];
  } {
    const typed = new Set(opts.typed);
    const present = new Set(opts.runtime.keys);
    const undefinedKeys = new Set(opts.runtime.undefinedKeys);

    return {
      missing: opts.typed.filter((name) => !present.has(name) || undefinedKeys.has(name)).sort(),
      extra: opts.runtime.keys.filter((name) => name !== 'default' && !typed.has(name)).sort(),
    };
  }
}
