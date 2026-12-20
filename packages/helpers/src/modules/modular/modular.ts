import { getError } from '#src/modules/error/index';
import { LoggerFactory } from '#src/modules/logger/index';
import { ProjectRootRegistry } from '#src/registries/project-root.registry';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const logger = LoggerFactory.getLogger(['Modular']);

/** Loads an optional peer without letting `Bun.build` see it: every specifier stays a parameter, so there is no literal (nor a `minify.syntax`-folded const) for the bundler to resolve. */
export class Modular {
  /**
   * Peers handed over by the application, keyed by specifier. Checked before any filesystem lookup. The map lives in a globalThis slot because a process (or a compiled bundle) can carry two copies of this module, and a peer registered through one copy must be found by the other.
   *
   * The one deliberate `any` of this class: a module's shape is whatever the peer is, and `load<T>`/`loadSync<T>` hand it back as the `T` the caller names, as `import()` and `require()` do (both answer `any`).
   */
  private static readonly registered: Map<string, any> = Modular.sharedRegistry();

  private static sharedRegistry(): Map<string, any> {
    const slot = Symbol.for('ignis:module-registry');
    const shared = Reflect.get(globalThis, slot);

    if (shared) {
      return shared;
    }

    const created = new Map();
    Reflect.set(globalThis, slot, created);

    return created;
  }

  /** Called by the application once it knows its root (`configs.projectRoot` or the cwd); every peer lookup below follows it. Delegates to `ProjectRootRegistry`, which a browser Worker host reaches too through `/core` - the two must share ONE slot. */
  static setRoot(opts: { projectRoot: string }): void {
    ProjectRootRegistry.set(opts);
  }

  static root(): string {
    return ProjectRootRegistry.getShared() ?? process.cwd();
  }

  /** Resolves peers against the APP's node_modules (under the project root), not this package's own `dist/` location. */
  private static appRequire() {
    return createRequire(path.join(this.root(), 'node_modules'));
  }

  /** True in a `bun build --compile` binary. Bun serves its modules from a virtual folder: `/$bunfs/` on Linux and macOS, `B:/~BUN/` on Windows (the Windows form is from Bun's source, not run here). */
  private static isCompiled(): boolean {
    return import.meta.url.includes('/$bunfs/') || import.meta.url.includes('/~BUN/');
  }

  private static fail(opts: {
    method: string;
    module: string;
    error: unknown;
    scope?: string;
    registrable?: boolean;
  }) {
    const { method, module, error, scope, registrable = true } = opts;
    const reason = error instanceof Error ? error.message : String(error);

    logger.for(method).error("Failed to load '%s' | Error: %s", module, reason);

    if (this.isCompiled()) {
      const fromDisk =
        'in an AOT build set compile: { aot: true, aotAllowCodeFromDisk: true } and keep node_modules, with the package in it, next to the binary';
      const way = registrable
        ? `Import '${module}' statically in the entrypoint and hand it over with Modular.register({ modules: { '${module}': <the import> } }), or ${fromDisk}`
        : `This caller loads it by itself, where Modular.register does not reach (a worker thread): ${fromDisk}, or use a setup without it`;

      return getError({
        message: `[Modular.${method}] ${module} cannot be loaded in this compiled binary, resolved from ${this.root()}${
          scope ? ` for ${scope}` : ''
        } | Error: ${reason} | ${way}`,
      });
    }

    return getError({
      message: `[Modular.${method}] ${module} is required, resolved from ${this.root()}${
        scope ? ` for ${scope}` : ''
      }. Please install '${module}' | Error: ${reason}`,
    });
  }

  /**
   * Hands the framework a peer the application already holds, so no filesystem lookup is needed.
   * A `bun build --compile` binary ships without `node_modules`, which leaves runtime resolution
   * nothing to resolve against: the application imports such a peer statically - that import is
   * what gets it into the binary - and registers it here before the consuming component boots.
   *
   * Deliberately does not log. It runs at the entrypoint of exactly the deployment that has no
   * logger provider yet, where `LoggerFactory` throws - and a throw mid-loop would drop every
   * module after the first.
   */
  static register(opts: { modules: Record<string, unknown> }): void {
    const modulesEntries = Object.entries(opts.modules);

    for (const [module, value] of modulesEntries) {
      this.registered.set(module, value);
    }
  }

  /**
   * The file `module` resolves to from the project root under the ES module conditions (`import`), so
   * the peer is the very instance an application's own `import` of it gets. `undefined` when it does not
   * resolve there or the runtime has no resolver: the caller falls back to a plain `import()`.
   */
  private static resolveEsmFile(opts: { module: string }): string | undefined {
    if (typeof Bun === 'undefined') {
      return undefined;
    }

    try {
      const file = Bun.resolveSync(opts.module, this.root());

      return path.isAbsolute(file) ? file : undefined;
      // eslint-disable-next-line @venizia/no-silent-catch -- documented contract: an unresolvable module is `undefined` and the caller falls back to a plain `import()`
    } catch {
      return undefined;
    }
  }

  /**
   * Loads the module as an ES module, resolved from the project root: a peer that ships both builds
   * (`bullmq`, `socket.io-client`) is loaded as the copy the application's own `import` gets, not a second
   * one. A module handed over with {@link register} wins; one that does not resolve from the project root is
   * imported by name as before. Use this everywhere except a constructor, which cannot await - see {@link loadSync}.
   */
  static async load<T = unknown>(opts: { module: string }): Promise<T> {
    const { module } = opts;

    if (this.registered.has(module)) {
      return this.registered.get(module);
    }

    try {
      const file = this.resolveEsmFile({ module });
      const result = await import(file === undefined ? module : pathToFileURL(file).href);

      return result;
    } catch (error) {
      throw this.fail({ method: 'load', module, error });
    }
  }

  /**
   * Sync twin of {@link load}, for a constructor or any path that cannot await. It resolves with
   * `require`, so a peer that ships both builds comes back as its CommonJS copy - a second instance next to
   * the one an application's `import` holds, and `instanceof` across the two fails. `register` at the
   * entrypoint hands over the ES module copy first, and this returns that.
   */
  static loadSync<T = unknown>(opts: { module: string }): T {
    const { module } = opts;

    if (this.registered.has(module)) {
      return this.registered.get(module);
    }

    try {
      return this.appRequire()(module);
    } catch (error) {
      throw this.fail({ method: 'loadSync', module, error });
    }
  }

  /**
   * Presence check only - throws naming what to install, without executing the module.
   *
   * `allowRegistered` must be set only where {@link load} or {@link loadSync} is what finally loads
   * the module. Where the consumer resolves the specifier itself - `pino.transport()` inside a
   * worker thread, or any caller with its own `createRequire` - the registry cannot reach it, and
   * counting a registration as installed would replace this precise error with an opaque one.
   */
  static assertInstalled(opts: {
    modules: Array<string>;
    scope?: string;
    allowRegistered?: boolean;
  }): void {
    const { modules, scope, allowRegistered = false } = opts;
    const appRequire = this.appRequire();

    for (const module of modules) {
      if (allowRegistered && this.registered.has(module)) {
        continue;
      }

      try {
        appRequire.resolve(module);
      } catch (error) {
        throw this.fail({
          method: 'assertInstalled',
          module,
          error,
          scope,
          registrable: allowRegistered,
        });
      }
    }
  }
}
