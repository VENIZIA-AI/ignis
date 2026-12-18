import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

/**
 * A weight gate, not a purity gate: zod is browser-PURE, so `make purity-kernel` had nothing to say
 * while `Container` -> `registry` -> the `mixins` barrel -> the controller mixin ->
 * `base/controllers/common/constants.ts` cost every consumer 423 KB, for a four-line const class.
 * Nothing in a type system stops that import coming back, so the measurement is the guard.
 */
// Relative to the package root: `import.meta` is unavailable in the CJS half of the dual build.
const CONTAINER_ENTRY = join(process.cwd(), 'src/helpers/inversion/container.ts');

const METADATA_ENTRY = join(process.cwd(), 'src/metadata.ts');

/** Roughly double today's measurement - loose enough for ordinary growth, far under the 437 KB a re-merged zod import costs. */
const CEILING_BYTES = 120 * 1024;

const bundle = async (entrypoint: string) => {
  const built = await Bun.build({
    entrypoints: [entrypoint],
    target: 'browser',
    minify: true,
    metafile: true,
  });

  if (!built.success) {
    throw new Error(
      `[browser-weight] Bundle failed | ${entrypoint} | ${built.logs.map(String).join(' | ')}`,
    );
  }

  if (!built.metafile) {
    throw new Error(`[browser-weight] No metafile | ${entrypoint}`);
  }

  const [output] = built.outputs;
  const result = await output.arrayBuffer();
  const result2 = await output.text();

  return { bytes: result.byteLength, text: result2, inputs: Object.keys(built.metafile.inputs) };
};

describe('importing Container alone stays cheap in a browser bundle', () => {
  test(`it bundles under ${CEILING_BYTES / 1024} KB minified`, async () => {
    const { bytes } = await bundle(CONTAINER_ENTRY);

    // Named in the message: a bare "expected X to be less than Y" sends the reader hunting.
    expect(
      bytes,
      `Container bundles to ${Math.round(bytes / 1024)} KB. Something on its import path now pulls a heavy dependency - check for a new import in base/controllers/common/constants.ts or in the mixins barrel.`,
    ).toBeLessThan(CEILING_BYTES);
  });

  test('no zod reaches it', async () => {
    const { text } = await bundle(CONTAINER_ENTRY);

    // A boolean, not the text: asserting on the string prints the whole minified bundle on failure.
    expect(text.includes('ZodObject'), 'zod reached the container bundle').toBe(false);
  });
});

/** The root barrel is 161 KB gzipped and right to be - it carries REST. `./metadata` is the boundary for consumers that never serve HTTP, and a boundary nobody measures is not one. */
describe('the metadata entry stays free of the transport surface', () => {
  test(`it bundles under ${CEILING_BYTES / 1024} KB minified`, async () => {
    const { bytes } = await bundle(METADATA_ENTRY);

    expect(
      bytes,
      `kernel/metadata bundles to ${Math.round(bytes / 1024)} KB. Something it exports now reaches a heavy dependency - check what src/metadata.ts added.`,
    ).toBeLessThan(CEILING_BYTES);
  });

  test('no zod reaches it', async () => {
    const { text } = await bundle(METADATA_ENTRY);

    expect(text.includes('ZodObject'), 'zod reached the metadata entry').toBe(false);
  });
});

/** A browser app that declares an IPC controller imports the stereotype and the transport from `./metadata`; that must not pull a server in. */
describe('the metadata entry carries the controller stereotype for a browser app', () => {
  test('controller and ControllerTransports are exported, with the IPC transport', async () => {
    const entry = await import('../../metadata.js');

    expect(Object.keys(entry)).toContain('controller');
    expect(Object.keys(entry)).toContain('ControllerTransports');
    expect(entry.ControllerTransports.IPC).toBe('ipc');
  });

  test('no hono, drizzle-orm or zod reaches it', async () => {
    const { text, inputs } = await bundle(METADATA_ENTRY);
    const served = inputs.filter((input) => {
      return /node_modules\/(hono|@hono|drizzle-orm)\//.test(input);
    });

    expect(served, 'a server dependency reached the metadata entry').toEqual([]);
    expect(text.includes('ZodObject'), 'zod reached the metadata entry').toBe(false);
  });
});

/**
 * A surface test, kept here because it guards the same boundary. `CoreBindings` is one application's
 * dictionary, not the grammar of a key, and a sibling framework ships a class of the same name whose
 * `APPLICATION_INSTANCE` differs - bind under one, resolve under the other, fails only at run time.
 */
describe('the metadata entry carries mechanism, not one application vocabulary', () => {
  test('CoreBindings is not exported from it', async () => {
    const entry = await import('../../metadata.js');

    expect(Object.keys(entry)).not.toContain('CoreBindings');
  });

  /** The namespaces ARE the grammar, and they must stay. */
  test('the binding namespaces are', async () => {
    const entry = await import('../../metadata.js');

    expect(Object.keys(entry)).toContain('BindingNamespaces');
    expect(Object.keys(entry)).toContain('ArtifactNamespaces');
  });
});

/**
 * lodash is gone from every IGNIS package - 31 call sites for five functions, 24 KB in a bundle.
 * A single `import isEmpty from 'lodash/isEmpty'` anywhere on these paths brings all of it back, and
 * nothing else in the build would notice.
 */
describe('lodash stays out of the browser paths', () => {
  const entries = [
    ['the container', 'src/helpers/inversion/container.ts'],
    ['the metadata entry', 'src/metadata.ts'],
  ] as const;

  for (const [label, relative] of entries) {
    test(`${label} carries no lodash`, async () => {
      const { text } = await bundle(join(process.cwd(), relative));

      expect(text.includes('lodash'), `lodash reached ${relative}`).toBe(false);
    });
  }
});

/**
 * A repository talks to a datasource, and `AbstractDataSource` is engine-neutral - so a consumer on
 * another transport can implement one. `base/repositories` is 105 KB because of the OpenAPI layer it
 * reaches; this entry is the contract without it.
 */
describe('the repository entry stays free of the schema layer', () => {
  const REPOSITORY_ENTRY = join(process.cwd(), 'src/repository.ts');

  test(`it bundles under ${CEILING_BYTES / 1024} KB minified`, async () => {
    const { bytes } = await bundle(REPOSITORY_ENTRY);

    expect(
      bytes,
      `kernel/repository bundles to ${Math.round(bytes / 1024)} KB. Something it exports now reaches the schema layer - check src/repository.ts, and note that base/repositories reaches query-schemas and result-schemas.`,
    ).toBeLessThan(CEILING_BYTES);
  });

  test('no zod reaches it', async () => {
    const { text } = await bundle(REPOSITORY_ENTRY);

    expect(text.includes('ZodObject'), 'zod reached the repository entry').toBe(false);
  });
});

/**
 * `RESTApplication` is the base of the browser Worker host, and it used to `new OpenAPIHono` for its two
 * routers: `@hono/zod-openapi` loads at import and takes zod (about 394 KB) and zod-to-openapi (about 33 KB)
 * with it, for a worker that declares no validated or OpenAPI route at all. The routers are plain `Hono`
 * now, and the OpenAPI layer arrives only with the REST controller module (`RouterFactories`).
 */
describe('the application entry stays free of the OpenAPI layer', () => {
  const APPLICATION_ENTRY = join(process.cwd(), 'src/applications/rest.ts');

  test('no zod and no zod-to-openapi reach it', async () => {
    const { text } = await bundle(APPLICATION_ENTRY);

    expect(text.includes('ZodObject'), 'zod reached the RESTApplication entry').toBe(false);
    expect(
      text.includes('OpenApiGeneratorV3'),
      'zod-to-openapi reached the RESTApplication entry',
    ).toBe(false);
  });
});

/** The status codes import nothing, so their entry is the one a browser bundle takes for a constant. */
describe('the statuses entry carries the status codes and nothing else', () => {
  const STATUSES_ENTRY = join(process.cwd(), 'src/statuses.ts');
  const STATUSES_CEILING_BYTES = 4 * 1024;

  test(`it bundles under ${STATUSES_CEILING_BYTES / 1024} KB minified`, async () => {
    const { bytes } = await bundle(STATUSES_ENTRY);

    expect(
      bytes,
      `kernel/statuses bundles to ${bytes} bytes. Something it exports now imports another module - check src/statuses.ts and common/statuses/common.ts.`,
    ).toBeLessThan(STATUSES_CEILING_BYTES);
  });

  test('it exports Statuses and CommonStatuses only', async () => {
    const entry = await import('../../statuses.js');

    expect(Object.keys(entry).sort()).toEqual(['CommonStatuses', 'Statuses']);
  });
});

/**
 * The base classes an application layer extends, each from its own entry. A browser consumer that
 * builds components, providers or services must not pay for the HTTP layer, so no input of the bundle
 * may belong to hono, @hono or drizzle-orm. The inputs are read from the bundler, not searched for as
 * text: a minified bundle keeps no package names.
 */
const FORBIDDEN_INPUT = /node_modules\/(hono|@hono|drizzle-orm)\//;

const BASE_ENTRIES = [
  ['component', 'BaseComponent'],
  ['provider', 'BaseProvider'],
  ['service', 'BaseService'],
  ['application', 'ArtifactApplication'],
] as const;

/** The source file a sub-path publishes: its `exports` target, `dist/esm/x.js` read as `src/x.ts`. */
const sourceOf = async (subpath: string): Promise<string> => {
  const manifest = await Bun.file(join(process.cwd(), 'package.json')).json();
  const target: string = manifest.exports[`./${subpath}`].default;

  return join(process.cwd(), target.replace('./dist/esm/', 'src/').replace(/\.js$/, '.ts'));
};

for (const [subpath, exported] of BASE_ENTRIES) {
  describe(`the ${subpath} entry carries ${exported} and nothing from the HTTP layer`, () => {
    test(`it bundles under ${CEILING_BYTES / 1024} KB minified`, async () => {
      const entry = await sourceOf(subpath);
      const { bytes } = await bundle(entry);

      expect(
        bytes,
        `kernel/${subpath} bundles to ${Math.round(bytes / 1024)} KB. Something it exports now reaches a heavy dependency - check what its exports target pulls in.`,
      ).toBeLessThan(CEILING_BYTES);
    });

    test('no hono, @hono or drizzle-orm file is an input', async () => {
      const entry = await sourceOf(subpath);
      const { inputs } = await bundle(entry);

      expect(
        inputs.filter((input) => {
          return FORBIDDEN_INPUT.test(input);
        }),
      ).toEqual([]);
    });

    test(`it exports ${exported} and is the class the root exports`, async () => {
      const entry = await sourceOf(subpath);
      const loaded = await import(entry);
      const root = await import('../../index.js');

      expect(Object.keys(loaded)).toEqual([exported]);
      expect(loaded[exported]).toBe(root[exported]);
    });
  });
}
