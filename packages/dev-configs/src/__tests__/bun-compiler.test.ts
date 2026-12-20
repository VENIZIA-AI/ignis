import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { CLIOutput } from '../common/cli-output';
import { BunCompiler } from '../compilers/bun';

const fakeOutput = (logs: unknown[] = []) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a stand-in for Bun.build's result: only success, outputs and logs are read
  return { success: true, outputs: [], logs } as unknown as Bun.BuildOutput;
};

describe('BunCompiler.compile', () => {
  let build: ReturnType<typeof spyOn<typeof Bun, 'build'>>;
  const savedTarget = Bun.env.BUN_TARGET;

  beforeEach(() => {
    delete Bun.env.BUN_TARGET;
    build = spyOn(Bun, 'build').mockResolvedValue(fakeOutput());
  });

  afterEach(() => {
    build.mockRestore();

    if (savedTarget === undefined) {
      delete Bun.env.BUN_TARGET;
    } else {
      Bun.env.BUN_TARGET = savedTarget;
    }
  });

  const lastConfig = () => {
    return build.mock.calls.at(-1)?.[0];
  };

  test('with no build and no compile, Bun gets what it got before the options existed', async () => {
    await BunCompiler.compile({ entrypoint: './src/index.ts', outfile: './dist/bin' });

    expect(lastConfig()).toEqual({
      entrypoints: ['./src/index.ts'],
      target: 'bun',
      minify: { whitespace: true, syntax: true },
      sourcemap: 'linked',
      throw: false,
      compile: { target: 'bun-linux-x64', outfile: './dist/bin' },
      define: { 'process.env.NODE_ENV': 'process.env.NODE_ENV' },
      plugins: [],
      check: false,
    });
  });

  test('a build setting of the caller replaces our default; the keys that are ours stay ours', async () => {
    await BunCompiler.compile({
      build: {
        minify: false,
        sourcemap: 'none',
        external: ['sharp'],
        bytecode: true,
        format: 'esm',
      },
    });

    expect(lastConfig()).toMatchObject({
      minify: false,
      sourcemap: 'none',
      external: ['sharp'],
      bytecode: true,
      format: 'esm',
      target: 'bun',
      throw: false,
    });
  });

  test('a compile setting goes inside compile, with our target and outfile', async () => {
    await BunCompiler.compile({
      outfile: './dist/x',
      target: 'bun-linux-arm64',
      compile: { autoloadDotenv: true },
    });

    expect(lastConfig()?.compile).toEqual({
      autoloadDotenv: true,
      target: 'bun-linux-arm64',
      outfile: './dist/x',
    });
  });

  test('AOT with no target builds for the host: the target key is left out', async () => {
    await BunCompiler.compile({ compile: { aot: true } });

    const compile = lastConfig()?.compile;

    expect(compile).toEqual({ aot: true, outfile: './dist/bin' });
    expect(Object.keys(Object(compile))).not.toContain('target');
  });

  test('AOT keeps a target the caller or BUN_TARGET names', async () => {
    await BunCompiler.compile({ compile: { aot: true }, target: 'bun-linux-x64' });
    expect(lastConfig()?.compile).toMatchObject({ target: 'bun-linux-x64' });

    Bun.env.BUN_TARGET = 'bun-linux-arm64';
    await BunCompiler.compile({ compile: { aot: true } });
    expect(lastConfig()?.compile).toMatchObject({ target: 'bun-linux-arm64' });
  });

  test('check takes Bun options, not only a boolean', async () => {
    await BunCompiler.compile({ check: { runExternalCode: false } });

    expect(lastConfig()?.check).toEqual({ runExternalCode: false });
  });

  test('a bad target is refused before Bun runs', async () => {
    await expect(BunCompiler.compile({ target: 'bun-nowhere' })).rejects.toThrow(
      'not a compile target',
    );
    expect(build).not.toHaveBeenCalled();
  });

  test('it returns what Bun returned; warnings of the project print in full, those of node_modules only count', async () => {
    const output = fakeOutput([
      { level: 'warning', message: 'own warning', position: { file: 'src/a.ts', line: 3 } },
      { level: 'warning', message: 'dep warning', position: { file: 'node_modules/x/index.js' } },
      { level: 'warn', message: 'own warn', position: { file: 'src/b.ts', line: 7 } },
      { level: 'info', message: 'not a warning' },
    ]);
    build.mockResolvedValue(output);
    const warn = spyOn(CLIOutput, 'warn').mockImplementation(() => {});

    try {
      const result = await BunCompiler.compile();

      expect(result).toBe(output);
      expect(
        warn.mock.calls.map((call) => {
          return String(call[0]);
        }),
      ).toEqual([
        '[BunCompiler] warning: own warning (src/a.ts:3)',
        '[BunCompiler] warning: own warn (src/b.ts:7)',
        '[BunCompiler] 1 more warning(s) from node_modules; read `logs` of the result to see them',
      ]);
    } finally {
      warn.mockRestore();
    }
  });

  test('a failed build throws with its logs', async () => {
    build.mockResolvedValue({
      success: false,
      outputs: [],
      logs: [{ level: 'error', message: 'boom' }],
    } as unknown as Bun.BuildOutput);

    await expect(BunCompiler.compile({ entrypoint: './x.ts' })).rejects.toThrow('[error] boom');
  });
});

// The keys `BunCompiler` owns cannot be set through `build` or `compile`; `bun check` is the test.
const refused = async () => {
  await BunCompiler.compile({
    // @ts-expect-error `entrypoints` is the entrypoint option
    build: { entrypoints: ['./x.ts'] },
  });
  await BunCompiler.compile({
    // @ts-expect-error `plugins` is a top-level option
    build: { plugins: [] },
  });
  await BunCompiler.compile({
    // @ts-expect-error `compile` is a top-level option
    build: { compile: true },
  });
  await BunCompiler.compile({
    // @ts-expect-error `define` is a top-level option
    build: { define: {} },
  });
  await BunCompiler.compile({
    // @ts-expect-error `check` is a top-level option
    build: { check: true },
  });
  await BunCompiler.compile({
    // @ts-expect-error `throw` is set by BunCompiler
    build: { throw: true },
  });
  await BunCompiler.compile({
    // @ts-expect-error `outdir` is not used with compile
    build: { outdir: './x' },
  });
  await BunCompiler.compile({
    // @ts-expect-error `target` of the build is set by BunCompiler
    build: { target: 'node' },
  });
  await BunCompiler.compile({
    // @ts-expect-error `target` is a top-level option
    compile: { target: 'bun-linux-x64' },
  });
  await BunCompiler.compile({
    // @ts-expect-error `outfile` is a top-level option
    compile: { outfile: './x' },
  });
};

test('the refused keys are checked by the typecheck', () => {
  expect(typeof refused).toBe('function');
});
