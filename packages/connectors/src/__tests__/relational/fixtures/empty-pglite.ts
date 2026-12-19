import { PGlite, type PGliteOptions } from '@electric-sql/pglite';

// `new PGlite()` runs initdb: 2.5 s on an idle machine, 7 s in a parallel run. A copy of an empty data directory
// opens in under 1 s and is the same empty database, so initdb runs once per test process.
const seed = new PGlite();

await seed.waitReady;

const emptyDataDir = await seed.dumpDataDir('none');

await seed.close();

export class EmptyPGlite {
  static create(opts: { parsers?: PGliteOptions['parsers'] } = {}): PGlite {
    return new PGlite({ loadDataDir: emptyDataDir, parsers: opts.parsers });
  }
}
