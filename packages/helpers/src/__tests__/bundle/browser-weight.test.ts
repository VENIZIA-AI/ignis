import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';

/**
 * A weight gate for a browser host that reads `Execution`, `Retry.run` and a logger from the helpers.
 * Purity says nothing about weight: one constant read through a shared object, or one barrel import, adds kilobytes
 * to every consumer, so the measurement is the guard. Ceilings are the measured size plus about 3%.
 */
// Relative to the package root: `import.meta` is unavailable in the CJS half of the dual build.
const PROBE_ENTRY = join(process.cwd(), 'src/__tests__/bundle/probe.ts');

// Measured 2026-12-18 at 17,879 bytes minified and 5,763 brotli (about 15.5k before the duration options: every time option
// is an `IDuration` read through `DurationMultipliers`; 17,574 and 5,690 before the week, month and year units came back).
// Raise it with the date and the new measure, never silently.
const CEILING_BYTES = 18_420;

const CEILING_BROTLI_BYTES = 5_940;

const bundle = async () => {
  const built = await Bun.build({
    entrypoints: [PROBE_ENTRY],
    target: 'browser',
    minify: true,
    metafile: true,
  });

  if (!built.success || !built.metafile) {
    throw new Error(`[browser-weight] Bundle failed | ${built.logs.map(String).join(' | ')}`);
  }

  const [output] = built.outputs;
  const text = await output.text();

  return {
    bytes: new TextEncoder().encode(text).byteLength,
    brotliBytes: brotliCompressSync(Buffer.from(text)).byteLength,
    inputs: Object.keys(built.metafile.inputs),
  };
};

describe('Execution, Retry.run and a logger stay light in a browser bundle', () => {
  test(`they bundle under ${CEILING_BYTES} bytes minified`, async () => {
    const { bytes } = await bundle();

    expect(
      bytes,
      `The probe bundles to ${bytes} bytes. Something on the import path of Execution, Retry or LoggerFactory grew: read the inputs with Bun.build metafile.`,
    ).toBeLessThan(CEILING_BYTES);
  });

  test(`they bundle under ${CEILING_BROTLI_BYTES} bytes with brotli`, async () => {
    const { brotliBytes } = await bundle();

    expect(brotliBytes).toBeLessThan(CEILING_BROTLI_BYTES);
  });

  test('no node builtin, logger provider or http constant tree reaches it', async () => {
    const { inputs } = await bundle();
    const heavy = inputs.filter((input) => {
      return /node:|winston|pino|http-groups/.test(input);
    });

    expect(heavy).toEqual([]);
  });
});
