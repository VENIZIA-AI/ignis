import './kernel-stub.ts';
import { ArtifactScanCache, ArtifactSources } from '#src/bun/index';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const FIXTURES = resolve(process.cwd(), 'src', '__tests__', 'fixtures');

const STUB = resolve(process.cwd(), 'src', '__tests__', 'bun', 'kernel-stub.ts');

const AUTO = resolve(process.cwd(), 'src', 'bun', 'auto.ts');

let workspace = '';

let app = '';

const copyApp = (name: string): string => {
  const root = join(workspace, name);
  cpSync(join(FIXTURES, 'auto', 'app'), root, {
    recursive: true,
    filter: (path) => {
      return !path.includes('app_data');
    },
  });

  return root;
};

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'ignis-scan-cache-'));
  app = copyApp('app');
});

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
  ArtifactSources.clear();
});

describe('ArtifactScanCache', () => {
  const artifacts = [
    { className: 'AlphaService', filePath: '/x/alpha.service.ts', type: 'service' as const },
  ];

  test('a written scan reads back, skipped classes included, while no source file changed', () => {
    const root = join(copyApp('hit'), 'src');
    const skipped = [
      { className: 'Hidden', filePath: '/x/hidden.ts', reason: 'not-exported' as const },
    ];
    expect(ArtifactScanCache.write({ root, artifacts, skipped })).toBe(true);
    expect(ArtifactScanCache.read({ root })).toEqual({ artifacts, skipped });
  });

  test('an edited source file is a miss', () => {
    const root = join(copyApp('edit'), 'src');
    ArtifactScanCache.write({ root, artifacts, skipped: [] });
    appendFileSync(join(root, 'services', 'alpha.service.ts'), '\n// edited\n');
    expect(ArtifactScanCache.read({ root })).toBeUndefined();
  });

  test('an added source file is a miss', () => {
    const root = join(copyApp('add'), 'src');
    ArtifactScanCache.write({ root, artifacts, skipped: [] });
    writeFileSync(join(root, 'services', 'delta.service.ts'), 'export const delta = 1;\n');
    expect(ArtifactScanCache.read({ root })).toBeUndefined();
  });

  test('a corrupt cache file is a miss, not an error', () => {
    const root = join(copyApp('corrupt'), 'src');
    ArtifactScanCache.write({ root, artifacts, skipped: [] });
    writeFileSync(ArtifactScanCache.location({ root }), '{ not json');
    expect(ArtifactScanCache.read({ root })).toBeUndefined();
  });
});

describe('a source start with a warm cache', () => {
  test('registers the same classes and never loads the parser', () => {
    const probe = join(app, 'src', 'probe.ts');
    writeFileSync(
      probe,
      `import auto from ${JSON.stringify(AUTO)};\nconst index = await auto.resolve();\nconst names = Object.values(index).flat().map(target => target.name).sort().join(',');\nconst parser = Object.keys(require.cache).some(key => /[\\\\/]oxc-(?:parser|resolver)[\\\\/]/.test(key));\nconsole.log('names=' + names + ' parser=' + parser);\n`,
    );

    const run = () => {
      const result = Bun.spawnSync(['bun', '--preload', STUB, probe], { cwd: workspace });

      return result.stdout.toString() + result.stderr.toString();
    };

    expect(run()).toContain('names=AlphaService,BetaRepository parser=true');
    expect(run()).toContain('names=AlphaService,BetaRepository parser=false');
  });
});

describe('a decorated class the scanner skips', () => {
  const CASES: Array<{ name: string; file: string; text: string; warning: string }> = [
    {
      name: 'is not a named export',
      file: 'hidden.service.ts',
      text: "import { service } from '@venizia/ignis-kernel';\n\n@service()\nclass HiddenService {}\n",
      warning: 'Skipped HiddenService',
    },
    {
      name: 'is abstract',
      file: 'base.service.ts',
      text: "import { service } from '@venizia/ignis-kernel';\n\n@service()\nexport abstract class BaseThing {}\n",
      warning: 'Skipped BaseThing',
    },
    {
      name: 'has an @injectable type that is not a literal',
      file: 'dynamic.service.ts',
      text: "import { injectable } from '@venizia/ignis-kernel';\n\nconst KIND = ['service'].join('');\n\n@injectable({ type: KIND })\nexport class DynamicService {}\n",
      warning: 'Skipped DynamicService',
    },
    {
      name: 'has a decorator from an ArtifactTypes.define the scanner cannot read',
      file: 'odd.service.ts',
      text: "import { ArtifactTypes } from '@venizia/ignis-kernel';\n\nconst KIND = ['emitter'].join('');\nconst odd = ArtifactTypes.define({ type: KIND });\n\n@odd()\nexport class OddThing {}\n",
      warning: 'Skipped OddThing',
    },
  ];

  for (const { name, file, text, warning } of CASES) {
    test(`is warned about on every start from source, from the cache too, when it ${name}`, () => {
      const root = copyApp(`skipped-${file}`);
      writeFileSync(join(root, 'src', 'services', file), text);
      const probe = join(root, 'src', 'probe.ts');
      writeFileSync(
        probe,
        `import auto from ${JSON.stringify(AUTO)};\nawait auto.resolve();\nconst parser = Object.keys(require.cache).some(key => /[\\\\/]oxc-(?:parser|resolver)[\\\\/]/.test(key));\nconsole.log('parser=' + parser);\n`,
      );

      const run = () => {
        const result = Bun.spawnSync(['bun', '--preload', STUB, probe], { cwd: workspace });

        return {
          exitCode: result.exitCode,
          output: result.stdout.toString() + result.stderr.toString(),
        };
      };

      const first = run();
      expect(first.output).toContain(warning);
      expect(first.output).toContain('parser=true');

      const second = run();
      expect(second.exitCode).toBe(0);
      expect(second.output).toContain('parser=false');
      expect(second.output).toContain(warning);
    });
  }
});

describe('the cache file name', () => {
  test('is the first 16 hex characters of the digest of the resolved root (not a sha1: the same name under Node and Bun)', () => {
    const location = ArtifactScanCache.location({ root: '/srv/app/src' });

    expect(location).toBe(
      join('/srv/app', 'node_modules', '.cache', 'ignis-artifacts', 'cc501bea09087490.json'),
    );
  });
});
