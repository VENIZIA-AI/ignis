import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What a published sub-path may need beyond its package's own dependencies and REQUIRED peers.
 *
 * The gate installs each package alone into an empty project, adds exactly the peers listed here
 * for a sub-path, and loads it. A sub-path with no line here must load with no optional peer at all -
 * that default is the point: `@venizia/ignis-kernel/repository` pulled `@hono/zod-openapi` through a
 * barrel, and only an install without hono could show it.
 *
 * A granted peer brings its OWN required peers: granting `@hono/zod-openapi` also installs `hono`.
 * So the gate cannot see a leak of such a transitive peer into the entry it was granted to.
 */
export interface IInstallClaim {
  /** Directory under `packages/`, and the token `bun scripts/checks/clean-install/cli.ts <token>` filters on. */
  package: string;
  /** Optional peers a sub-path needs, keyed as spelled in `exports`. Each must be a declared peer. */
  requires?: Record<string, string[]>;
  /** Published for config files a tool reads, never imported at runtime - so it gets no row. */
  configOnly?: boolean;
  /** The declarations of these sub-paths must compile with the HTTP layer absent; see IInstallTypes. */
  types?: IInstallTypes;
}

/**
 * The type phase: each sub-path is imported by a one-line fixture and compiled with `bun check`
 * (`skipLibCheck` false) in a sandbox that holds the required peers plus `peers` - and no hono, no
 * @hono and no drizzle-orm, so a declaration that names one fails on the line that does. `peers` are
 * what the declarations of the workspace dependencies legitimately name.
 */
export interface IInstallTypes {
  /** Sub-paths, as spelled in `exports`, that must compile. */
  subpaths: string[];
  /** Optional peers of the workspace dependencies that the declarations import and that are not the HTTP layer. */
  peers: string[];
  /** A sub-path that is declared to leak: it must FAIL in the same sandbox, or the phase proves nothing. */
  control: string;
}

const RELATIONAL = ['drizzle-orm', 'drizzle-zod', 'hono', '@hono/zod-openapi'];
const HTTP_LAYER = ['hono', '@hono/zod-openapi'];

export const INSTALL_CLAIMS: IInstallClaim[] = [
  { package: 'inversion' },
  { package: 'filter' },
  {
    package: 'helpers',
    requires: {
      './socket-io': ['socket.io', '@socket.io/redis-adapter', '@socket.io/redis-emitter'],
      './mqtt': ['mqtt'],
      './axios': ['axios'],
      './cron': ['cron'],
      './kafka': ['@platformatic/kafka'],
      './winston': ['winston', 'winston-daily-rotate-file', 'winston-transport'],
      './pino': ['pino'],
    },
  },
  { package: 'boot' },
  {
    package: 'kernel',
    // The root is the server kernel - controllers and routing. `./metadata` and `./repository` are
    // the entries a browser or a non-HTTP caller takes, and they need neither.
    requires: { '.': HTTP_LAYER },
    // `./metadata` types name hono on purpose (its registries return route configs), so it is the control.
    // axios and ioredis come in through the declarations of `ignis-helpers`.
    types: {
      subpaths: ['./statuses', './component', './provider', './service', './application'],
      peers: ['axios', 'ioredis'],
      control: './metadata',
    },
  },
  {
    package: 'connectors',
    requires: {
      '.': RELATIONAL,
      './relational': RELATIONAL,
      './postgres': RELATIONAL,
      './postgres/node-postgres': ['drizzle-orm', 'pg'],
      './postgres/postgres-js': ['drizzle-orm', 'postgres'],
      './postgres/pglite': ['drizzle-orm', '@electric-sql/pglite'],
      './postgres/supabase': ['drizzle-orm'],
      './sqlite': RELATIONAL,
      './sqlite/libsql': [...RELATIONAL, '@libsql/client'],
      './search/controllers': HTTP_LAYER,
      './typesense': ['typesense'],
      './typesense/controllers': HTTP_LAYER,
      './meilisearch': ['meilisearch'],
    },
  },
  { package: 'core-worker' },
  {
    package: 'core-server',
    requires: {
      './socket-io': ['socket.io', '@socket.io/redis-adapter', '@socket.io/redis-emitter'],
    },
  },
  // No grant: ESLint arrives as a required peer of the bundled plugins. The tsconfig exports are
  // JSON and get no row.
  // `./testing` imports `bun:test`, as the test helpers it is.
  { package: 'dev-configs' },
];

export interface IPackageManifest {
  name: string;
  exports?: Record<string, string | Record<string, string>>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

export interface IPublishedPackage {
  directory: string;
  private: boolean;
}

export interface IInstallRow {
  package: string;
  name: string;
  subpath: string;
  specifier: string;
  extras: string[];
}

const REPOSITORY_ROOT = join(import.meta.dir, '../../..');

export class InstallManifest {
  static readPackage(opts: { package: string }): IPackageManifest {
    return JSON.parse(
      readFileSync(join(REPOSITORY_ROOT, 'packages', opts.package, 'package.json'), 'utf8'),
    );
  }

  /** Every directory under `packages/` with a `package.json`, and whether npm would publish it. */
  static listPublished(): IPublishedPackage[] {
    return readdirSync(join(REPOSITORY_ROOT, 'packages'))
      .filter((directory) =>
        existsSync(join(REPOSITORY_ROOT, 'packages', directory, 'package.json')),
      )
      .map((directory) => ({
        directory,
        private:
          JSON.parse(
            readFileSync(join(REPOSITORY_ROOT, 'packages', directory, 'package.json'), 'utf8'),
          ).private === true,
      }));
  }

  /**
   * A published package with no claim would get no check and drop out of the override closure, so it
   * would be tested nowhere - every one must carry a claim, even an empty `configOnly` one.
   */
  static assertEveryPackageClaimed(opts: {
    packages: IPublishedPackage[];
    claims: IInstallClaim[];
  }): string[] {
    const published = opts.packages
      .filter((entry) => !entry.private)
      .map((entry) => entry.directory);
    const unclaimed = published.filter(
      (directory) => !opts.claims.some((claim) => claim.package === directory),
    );
    if (unclaimed.length > 0) {
      throw new Error(
        `[clean-install][manifest] published packages with no claim in INSTALL_CLAIMS: ${unclaimed.join(', ')}`,
      );
    }

    return published;
  }

  /** Peers not marked optional, with their ranges: the gate installs them beside every sub-path of the package. */
  static getRequiredPeers(opts: { manifest: IPackageManifest }): Record<string, string> {
    const optional = opts.manifest.peerDependenciesMeta ?? {};
    const peers = Object.entries(opts.manifest.peerDependencies ?? {}).filter(
      ([name]) => !optional[name]?.optional,
    );
    return Object.fromEntries(peers);
  }

  /** A runtime entry: not the manifest itself, not a JSON config, not a pattern. */
  private static isCodeSubpath(subpath: string): boolean {
    return subpath !== './package.json' && !subpath.endsWith('.json') && !subpath.includes('*');
  }

  /**
   * Rows come from each package's own `exports` map, never a hand-written list, so a sub-path is
   * gated the moment it is published. A claim naming a sub-path or a peer that does not exist fails
   * here rather than silently gating nothing.
   */
  static deriveRows(opts: { claims: IInstallClaim[] }): IInstallRow[] {
    const rows: IInstallRow[] = [];

    const runtimeClaims = opts.claims.filter((claim) => !claim.configOnly);
    for (const claim of runtimeClaims) {
      const manifest = InstallManifest.readPackage({ package: claim.package });
      const exportsMap = manifest.exports ?? {};
      const peers = manifest.peerDependencies ?? {};

      const claimedSubpaths = [...Object.keys(claim.requires ?? {})];
      for (const subpath of claimedSubpaths) {
        if (!(subpath in exportsMap)) {
          throw new Error(
            `[clean-install][manifest] '${claim.package}' names '${subpath}', which its exports map does not publish`,
          );
        }
      }

      for (const subpath of [
        ...(claim.types?.subpaths ?? []),
        ...(claim.types ? [claim.types.control] : []),
      ]) {
        if (!(subpath in exportsMap)) {
          throw new Error(
            `[clean-install][manifest] '${claim.package}' types names '${subpath}', which its exports map does not publish`,
          );
        }
      }

      const requiredEntries = Object.entries(claim.requires ?? {});
      for (const [subpath, extras] of requiredEntries) {
        for (const extra of extras) {
          if (!(extra in peers)) {
            throw new Error(
              `[clean-install][manifest] '${claim.package}${subpath.slice(1)}' requires '${extra}', which '${manifest.name}' does not declare as a peer`,
            );
          }
        }
      }

      const subpaths = Object.keys(exportsMap).filter((subpath) =>
        InstallManifest.isCodeSubpath(subpath),
      );
      for (const subpath of subpaths) {
        rows.push({
          package: claim.package,
          name: manifest.name,
          subpath,
          specifier: subpath === '.' ? manifest.name : `${manifest.name}${subpath.slice(1)}`,
          extras: [...(claim.requires?.[subpath] ?? [])].sort(),
        });
      }
    }

    return rows;
  }
}
