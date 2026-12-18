#!/usr/bin/env bun
/**
 * Writes `dist/esm/package.json` after an ESM build - run from the package directory.
 *
 * `"imports"` resolves the `#src/...` specifiers tsc leaves in the emitted `.js` and `.d.ts` (they are not rewritten),
 * for Bun, Node and TypeScript alike.
 *
 * `"type": "module"` tells a bundler and TypeScript that every `.js` and `.d.ts` there is ESM: a
 * `.d.ts` with no marker is read as CommonJS by a consumer on `nodenext`. The file also carries the
 * package's `sideEffects`, re-rooted to this directory, because a bundler reads that flag from the
 * NEAREST `package.json` - leaving it out would quietly switch tree-shaking off for every consumer.
 */
interface IManifest {
  sideEffects?: boolean | Array<string>;
}

const ESM_ROOT = './dist/esm/';

const manifest: IManifest = await Bun.file('package.json').json();
const marker: {
  type: 'module';
  imports: Record<string, string>;
  sideEffects?: boolean | Array<string>;
} = {
  type: 'module',
  // The sources import each other as `#src/...`; the package.json of the package maps that to `./src/*.ts`, and this
  // file, the nearest scope of every emitted file, maps it to the emitted `.js` beside it.
  imports: { '#src/*': './*.js' },
};

if (typeof manifest.sideEffects === 'boolean') {
  marker.sideEffects = manifest.sideEffects;
} else if (Array.isArray(manifest.sideEffects)) {
  // Bare globs such as `*.css` keep their meaning as-is.
  marker.sideEffects = manifest.sideEffects.map((path) =>
    path.startsWith(ESM_ROOT) ? `./${path.slice(ESM_ROOT.length)}` : path,
  );
}

await Bun.write('dist/esm/package.json', `${JSON.stringify(marker, null, 2)}\n`);
console.log(`>>> dist/esm/package.json: ${JSON.stringify(marker)}`);

export {};
