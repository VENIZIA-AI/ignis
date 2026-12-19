import { getError, LoggerFactory } from '@venizia/ignis-helpers';
import { existsSync } from 'node:fs';
import { dirname, join, matchesGlob, relative, resolve, sep } from 'node:path';
import {
  ArtifactStereotypes,
  ScanSkipReasons,
  ScanSkipTexts,
  type IScannedArtifact,
  type IScanSkipped,
} from '../generator/common/index.ts';
import { ArtifactScanCache } from './scan-cache.ts';

interface IArtifactScanner {
  scanWithReport(opts: { root: string; followReexports: boolean }): {
    artifacts: IScannedArtifact[];
    skipped: IScanSkipped[];
  };
}

/** Where a package's artifacts live: the `src` beside its nearest `package.json`, and the classes under one of its directories. One scan per package per process, served from `ArtifactScanCache` when no source file changed - so this module never loads the scanner (and TypeScript) itself. */
export class ArtifactSources {
  private static readonly scans = new Map<string, IScannedArtifact[]>();
  private static scanner: IArtifactScanner | undefined;
  private static readonly logger = LoggerFactory.getLogger(['ArtifactSources']);

  /** Called by the modules that already hold the scanner (the build plugin). */
  static useScanner(opts: { scanner: IArtifactScanner }): void {
    ArtifactSources.scanner = opts.scanner;
  }

  /** Loads the scanner - only on a cache miss. A non-static specifier, so a bundle never pulls TypeScript in. */
  static async loadScanner(): Promise<void> {
    if (ArtifactSources.scanner) {
      return;
    }

    const generatorModule = '../generator';
    const { ArtifactScanner } = await import(generatorModule);
    ArtifactSources.scanner = ArtifactScanner.getInstance();
  }

  /** Whether `packageSource` can be listed without the scanner: scanned in this process, or a valid disk cache. */
  static isCached(opts: { packageSource: string }): boolean {
    if (ArtifactSources.scans.has(opts.packageSource)) {
      return true;
    }

    return ArtifactSources.takeFromDisk({ packageSource: opts.packageSource });
  }

  /** The one place a scan comes off the disk cache: it keeps the artifacts for this process and warns about the classes the scan skipped, as a fresh scan does. */
  private static takeFromDisk(opts: { packageSource: string }): boolean {
    const cached = ArtifactScanCache.read({ root: opts.packageSource });

    if (!cached) {
      return false;
    }

    ArtifactSources.scans.set(opts.packageSource, cached.artifacts);
    ArtifactSources.warnSkipped({ skipped: cached.skipped });

    return true;
  }

  /** The scanner warns about a skipped class while it scans; a start served from the cache never scans, so it says the same from what the cache kept. */
  private static warnSkipped(opts: { skipped: IScanSkipped[] }): void {
    for (const entry of opts.skipped) {
      if (entry.reason === ScanSkipReasons.IGNORED) {
        continue;
      }

      ArtifactSources.logger
        .for('warnSkipped')
        .warn(
          'Skipped %s in %s | %s',
          entry.className,
          entry.filePath,
          ScanSkipTexts.of({ reason: entry.reason, detail: entry.detail }),
        );
    }
  }

  /** Every decorated class under `packageSource`: this process's scan, else the disk cache, else the scanner (which must be loaded), written back to the cache. */
  static scan(opts: { packageSource: string }): IScannedArtifact[] {
    const { packageSource } = opts;

    if (ArtifactSources.isCached({ packageSource })) {
      return ArtifactSources.scans.get(packageSource) ?? [];
    }

    if (!ArtifactSources.scanner) {
      throw getError({
        message: `[ArtifactSources] ${packageSource} is not cached and the scanner is not loaded | Call ArtifactSources.loadScanner() first`,
      });
    }

    const { artifacts, skipped } = ArtifactSources.scanner.scanWithReport({
      root: packageSource,
      followReexports: true,
    });
    ArtifactSources.scans.set(packageSource, artifacts);
    ArtifactScanCache.write({ root: packageSource, artifacts, skipped });

    return artifacts;
  }

  /** The entry module (`Bun.main`), or `undefined` when there is no entry file (`bun -e`, a REPL). */
  static entry(): string | undefined {
    return typeof Bun !== 'undefined' && existsSync(Bun.main) ? Bun.main : undefined;
  }

  /** The `src` beside the nearest `package.json` at or above `from` (default: the working directory). */
  static packageSource(opts: { from?: string } = {}): string {
    const start = resolve(opts.from ?? process.cwd());
    let directory = start;

    while (!existsSync(join(directory, 'package.json'))) {
      const parent = dirname(directory);

      if (parent === directory) {
        return join(start, 'src');
      }

      directory = parent;
    }

    return join(directory, 'src');
  }

  /** The decorated classes under a directory named `folder` in the package whose source holds `site`, less those under an `ignore` glob (relative to `src`), each pointing at the copy that runs beside `site` (see `runningArtifacts`). */
  static folderArtifacts(opts: {
    folder: string | undefined;
    site: string;
    ignore?: ReadonlyArray<string>;
  }): IScannedArtifact[] {
    const packageSource = ArtifactSources.packageSource({ from: dirname(opts.site) });

    const artifacts = ArtifactSources.scan({ packageSource });

    const { folder } = opts;
    const ignored = opts.ignore ?? [];
    const picked = artifacts.filter((artifact) => {
      const path = relative(packageSource, artifact.filePath);

      return (
        (folder === undefined || path.split(sep).slice(0, -1).includes(folder)) &&
        !ignored.some((pattern) => {
          return matchesGlob(path, pattern);
        })
      );
    });

    return ArtifactSources.runningArtifacts({ artifacts: picked, from: opts.site });
  }

  /** The scanned classes as the code at `from` runs them: unchanged when `from` is in `src`; otherwise each `src/<path>.ts` becomes `<tree>/<path>.js` in the compiled tree `from` sits in (`dist`, `dist/esm`), so an application registers the very class its code uses, never a second copy loaded from `src`. */
  static runningArtifacts(opts: {
    artifacts: IScannedArtifact[];
    from: string;
  }): IScannedArtifact[] {
    const from = resolve(opts.from);
    const packageSource = ArtifactSources.packageSource({ from: dirname(from) });
    const [probe] = opts.artifacts;

    if (!probe || from.startsWith(`${packageSource}${sep}`)) {
      return opts.artifacts;
    }

    const packageRoot = dirname(packageSource);

    const compiledPath = (target: { tree: string; artifact: IScannedArtifact }): string => {
      return join(
        target.tree,
        relative(packageSource, target.artifact.filePath).replace(
          ArtifactStereotypes.SOURCE_EXTENSION,
          '.js',
        ),
      );
    };

    const segments = relative(packageRoot, dirname(from)).split(sep);
    const tree = segments
      .map((_segment, index) => {
        return join(packageRoot, ...segments.slice(0, index + 1));
      })
      .find((candidate) => {
        return existsSync(compiledPath({ tree: candidate, artifact: probe }));
      });

    return opts.artifacts.map((artifact) => {
      const compiled = tree ? compiledPath({ tree, artifact }) : undefined;

      if (!compiled || !existsSync(compiled)) {
        throw getError({
          message: `[ArtifactSources] ${artifact.filePath} has no compiled copy beside ${from} | The package runs from a compiled tree that is older than its src - rebuild it (or run it from src)`,
        });
      }

      return { ...artifact, filePath: compiled };
    });
  }

  /** Forgets every cached scan - for a long-lived process that rebuilds (a watch mode). */
  static clear(): void {
    ArtifactSources.scans.clear();
  }
}
