import { AutoArtifactGroup, AutoArtifactsLoader } from '#src/bun/index';
import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

const APP = resolve(process.cwd(), 'src', '__tests__', 'fixtures', 'auto', 'app');

const STUB = resolve(process.cwd(), 'src', '__tests__', 'bun', 'kernel-stub.ts');

const AUTO = resolve(process.cwd(), 'src', 'bun', 'auto.ts');

describe('@venizia/ignis-boot/auto', () => {
  test('importing it from an application resolves to that application\x27s index', () => {
    const result = Bun.spawnSync(
      [
        'bun',
        '--preload',
        STUB,
        '-e',
        `const group = (await import('${AUTO}')).default; if (group.isArtifactGroup !== true || group.content !== undefined) throw new Error('not a group'); const index = await group.resolve(); const slot = globalThis[Symbol.for('@venizia/ignis-kernel:artifact-group-resolver')]; if (typeof slot?.resolve !== 'function') throw new Error('group resolver not installed'); console.log(JSON.stringify(Object.fromEntries(Object.entries(index).map(([k, v]) => [k, v.map(c => c.name)]))));`,
      ],
      { cwd: APP },
    );
    expect(result.exitCode).toBe(0);
    const index = JSON.parse(result.stdout.toString().trim().split('\n').at(-1) ?? '{}');
    expect(index.services).toEqual(['AlphaService']);
    expect(index.repositories).toEqual(['BetaRepository']);
  });

  test('reading a kind off the auto group throws instead of reading as empty', () => {
    const group = new AutoArtifactGroup({
      resolve: async () => {
        return {};
      },
    });
    expect(() => {
      return group.services;
    }).toThrow(/resolved when artifacts are registered/);
  });

  test('without Bun it fails and says the classes can be listed by hand', () => {
    expect(() => {
      return AutoArtifactsLoader.assertRuntime({ hasBun: false });
    }).toThrow(/list the classes by hand in configs.artifacts/);
    expect(() => {
      return AutoArtifactsLoader.assertRuntime({ hasBun: true });
    }).not.toThrow();
  });
});
