import { CLIOutput } from '../common/cli-output';

const DEFAULT_ENTRYPOINT = './dist/index.js';

const DEFAULT_OUTFILE = './dist/bin';

const DEFAULT_COMPILE_TARGET = 'bun-linux-x64';

/** The compile targets Bun's own type names: an operating system, an architecture, and for some a libc or a SIMD level. */
const COMPILE_TARGET_PATTERN =
  /^bun-(darwin-(x64|arm64|aarch64)(-(baseline|modern))?|linux-(x64|arm64|aarch64)(-(baseline|modern))?(-(glibc|musl))?|windows-(x64|arm64|aarch64)|windows-x64-(baseline|modern))$/;

const isCompileTarget = (value: string): value is Bun.Build.CompileTarget => {
  return COMPILE_TARGET_PATTERN.test(value);
};

/** What `BunCompiler` owns or sets itself (`throw` is always false, no `outdir` is used): `build` cannot set these. */
type TOwnedBuildKeys =
  | 'entrypoints'
  | 'target'
  | 'compile'
  | 'plugins'
  | 'define'
  | 'check'
  | 'throw'
  | 'outdir';

/** Any other `Bun.build` setting, with Bun's own type. */
export type TBunCompilerBuildOptions = Omit<Bun.BuildConfig, TOwnedBuildKeys>;

/** Any other `compile` setting of Bun, `aot` included, with Bun's own type. `target` and `outfile` are top-level options. */
export type TBunCompilerCompileOptions = Omit<Bun.CompileBuildOptions, 'target' | 'outfile'>;

/** Bun's types name the warning level `warning`; the build of Bun 1.5 reports `warn`. Both count. */
const WARNING_LEVELS = new Set<string>(['warning', 'warn']);

/** A warning of the project's own code is printed in full; one from `node_modules` only counts. */
const isDependencyLog = (log: Bun.BuildOutput['logs'][number]): boolean => {
  return 'position' in log && Boolean(log.position?.file.includes('node_modules'));
};

/**
 * Bundles and compiles a single Bun executable: minified, linked sourcemaps, target read from `BUN_TARGET`.
 * `build` and `compile` take every other Bun setting; the call without them is the default build.
 */
export class BunCompiler {
  /**
   * `plugins` is a parameter, never resolved here - `dev-configs` sits below every other IGNIS
   * package (see the Makefile chain) and must not import a plugin factory such as
   * `PlatformaticKafkaPlugin.build()` from `helpers`, which would invert that chain.
   */
  static async compile(
    opts: {
      entrypoint?: string;
      /** Bun Worker files the entrypoint starts (`new Worker('./x.worker.ts')`): compiled into the same binary. */
      workers?: string[];
      outfile?: string;
      target?: string;
      plugins?: Bun.BunPlugin[];
      /** Compile-time constants: each key is replaced by its value, a JSON-encoded expression, wherever the bundle reads it. `process.env.NODE_ENV` is a runtime read unless you define it here. */
      define?: Record<string, string>;
      /** Type-check the bundle first; a type error stops the compile. Bun's own type: `true`, or its options. */
      check?: Bun.BuildConfig['check'];
      /** Any other `Bun.build` setting (`minify`, `external`, `bytecode`, `sourcemap`...); it replaces our default of the same name. */
      build?: TBunCompilerBuildOptions;
      /** Any other `compile` setting of Bun (`aot`, `assets`, `autoloadDotenv`...). `compile: { aot: true }` with no `target` and no `BUN_TARGET` builds for the host: AOT cannot cross-compile. */
      compile?: TBunCompilerCompileOptions;
    } = {},
  ): Promise<Bun.BuildOutput> {
    const {
      entrypoint = DEFAULT_ENTRYPOINT,
      workers = [],
      outfile = DEFAULT_OUTFILE,
      plugins = [],
      define = {},
      check = false,
      build = {},
      compile = {},
    } = opts;

    // Without AOT the default stays `bun-linux-x64` on every host. AOT builds only for the host, so with it and no
    // target the key is left out and Bun picks the host.
    const target =
      opts.target ?? Bun.env.BUN_TARGET ?? (compile.aot ? undefined : DEFAULT_COMPILE_TARGET);

    if (target !== undefined && !isCompileTarget(target)) {
      // eslint-disable-next-line @venizia/no-new-error -- getError would be a dev-configs -> inversion cycle
      throw new Error(
        `[BunCompiler] "${target}" is not a compile target | expected bun-<darwin|linux|windows>-<x64|arm64>, with -<baseline|modern> or, on linux, -<glibc|musl>`,
      );
    }

    const built = await Bun.build({
      minify: { whitespace: true, syntax: true },
      sourcemap: 'linked',
      ...build,
      entrypoints: [entrypoint, ...workers],
      target: 'bun',
      throw: false,
      compile: {
        ...compile,
        ...(target === undefined ? {} : { target }),
        outfile,
      },
      // The binary reads NODE_ENV when it starts, not the value the build ran with (Bun 1.5 would write "production"). A `define` of the caller wins.
      define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV', ...define },
      plugins,
      check,
    });

    if (!built.success) {
      // `getError` lives in `inversion`, which depends on `dev-configs` - importing it here would
      // create a circular workspace dependency, so a failed compile throws a plain `Error` instead.
      // eslint-disable-next-line @venizia/no-new-error -- getError would be a dev-configs -> inversion cycle
      throw new Error(
        [
          `[BunCompiler] compile failed for entrypoint "${entrypoint}":`,
          ...built.logs.map((log) => {
            return `[${log.level}] ${log.message}`;
          }),
        ].join('\n'),
      );
    }

    const warnings = built.logs.filter((log) => {
      return WARNING_LEVELS.has(log.level);
    });
    const own = warnings.filter((log) => {
      return !isDependencyLog(log);
    });

    for (const log of own) {
      const place =
        'position' in log && log.position ? ` (${log.position.file}:${log.position.line})` : '';

      CLIOutput.warn(`[BunCompiler] warning: ${log.message}${place}`);
    }

    if (warnings.length > own.length) {
      CLIOutput.warn(
        `[BunCompiler] ${warnings.length - own.length} more warning(s) from node_modules; read \`logs\` of the result to see them`,
      );
    }

    return built;
  }
}
