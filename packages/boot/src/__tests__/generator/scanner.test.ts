import { ArtifactStereotypes } from '#src/generator/common/index';
import { ArtifactScanner } from '#src/generator/scanner';
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { StereotypeReexportResolver } from '#src/generator/reexport';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.cwd(), 'src', '__tests__', 'fixtures', 'artifacts');

const REEXPORT_APP = resolve(
  process.cwd(),
  'src',
  '__tests__',
  'fixtures',
  'reexport',
  'app',
  'src',
);

describe('ArtifactScanner', () => {
  test('finds every exported class carrying an IGNIS stereotype, and nothing else', () => {
    expect(
      ArtifactScanner.getInstance()
        .scan({ root: ROOT })
        .map((a) => {
          return `${a.type}:${a.className}`;
        }),
    ).toEqual([
      'component:ProbeComponent',
      'configuration:LateConfiguration',
      'configuration:ProbeConfiguration',
      'controller:ProbeController',
      'datasource:ProbeDataSource',
      'model:ProbeModel',
      'repository:ProbeRepository',
      'service:AliasedService',
      'service:GreeterService',
      'service:InjectableService',
      'service:LateExportService',
    ]);
  });

  test('undecorated, abstract, unexported, foreign-decorated, __tests__ and generated/ classes are excluded', () => {
    const names = ArtifactScanner.getInstance()
      .scan({ root: ROOT })
      .map((a) => {
        return a.className;
      });

    const excludeds = [
      'PlainService',
      'AbstractService',
      'HiddenService',
      'ForeignService',
      'IgnoredService',
    ];

    for (const excluded of excludeds) {
      expect(names).not.toContain(excluded);
    }
  });

  test('a source module the caller names adds to the defaults: its stereotypes count, IGNIS ones still do', () => {
    const names = ArtifactScanner.getInstance()
      .scan({ root: ROOT, sourceModules: ['some-other-lib'] })
      .map((a) => {
        return a.className;
      });

    expect(names).toContain('ForeignService');
    expect(names).toContain('GreeterService');
  });

  test('a source module matches its specifier exactly, never a prefix', () => {
    const names = ArtifactScanner.getInstance()
      .scan({ root: ROOT, sourceModules: ['some-other'] })
      .map((a) => {
        return a.className;
      });

    expect(names).not.toContain('ForeignService');
  });

  test('a caller-supplied ignore list adds to the defaults, never replaces them', () => {
    const names = ArtifactScanner.getInstance()
      .scan({ root: ROOT, ignore: ['**/legacy/**'] })
      .map((a) => {
        return a.className;
      });

    expect(names).not.toContain('IgnoredService');
  });

  test('deterministic: two scans are identical; filePath is absolute', () => {
    const first = ArtifactScanner.getInstance().scan({ root: ROOT });

    expect(ArtifactScanner.getInstance().scan({ root: ROOT })).toEqual(first);
    expect(
      first.find((a) => {
        return a.className === 'GreeterService';
      })?.filePath,
    ).toBe(join(ROOT, 'services', 'greeter.service.ts'));
  });
});

describe('ArtifactScanner - followReexports', () => {
  test('a stereotype reached through a chain of re-exports (export *, then a renaming export) counts', () => {
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({
      root: REEXPORT_APP,
      followReexports: true,
    });
    expect(
      artifacts.map((a) => {
        return `${a.type}:${a.className}`;
      }),
    ).toContain('service:KitService');
  });

  test('without followReexports the re-exported stereotype is not recognised (positive control)', () => {
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({ root: REEXPORT_APP });
    expect(
      artifacts.map((a) => {
        return a.className;
      }),
    ).not.toContain('KitService');
  });

  test('a decorator from a module that does not lead to the kernel still does not count', () => {
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({
      root: REEXPORT_APP,
      followReexports: true,
    });
    expect(
      artifacts.map((a) => {
        return a.className;
      }),
    ).not.toContain('StillForeignService');
  });

  test('a class re-exported by a barrel is never registered from the barrel', () => {
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({
      root: REEXPORT_APP,
      followReexports: true,
    });
    expect(
      artifacts.map((a) => {
        return a.className;
      }),
    ).not.toContain('GreeterService');
  });
});

describe('ArtifactScanner - skipped report', () => {
  test('every decorated class left out is listed with its reason', () => {
    const { skipped } = ArtifactScanner.getInstance().scanWithReport({ root: ROOT });
    expect(skipped).toContainEqual(
      expect.objectContaining({ className: 'AbstractService', reason: 'abstract' }),
    );
    expect(skipped).toContainEqual(
      expect.objectContaining({ className: 'HiddenService', reason: 'not-exported' }),
    );
  });

  test('a class hidden by a user ignore pattern is listed as ignored', () => {
    const { skipped } = ArtifactScanner.getInstance().scanWithReport({
      root: ROOT,
      ignore: ['services/greeter.service.ts'],
    });
    expect(skipped).toContainEqual(
      expect.objectContaining({ className: 'GreeterService', reason: 'ignored' }),
    );
  });
});

describe('ArtifactScanner - followReexports cost', () => {
  test('only an import used as a class decorator is followed, never a plain value import', () => {
    const originOf = spyOn(StereotypeReexportResolver.prototype, 'originOf');
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({
      root: REEXPORT_APP,
      followReexports: true,
    });

    expect(
      artifacts.map((a) => {
        return a.className;
      }),
    ).toContain('MixedService');
    expect(
      originOf.mock.calls.map(([opts]) => {
        return opts.name;
      }),
    ).not.toContain('helper');
    originOf.mockRestore();
  });
});

describe('ArtifactScanner - kernel sub-paths', () => {
  test('a re-export from a kernel sub-path (@venizia/ignis-kernel/metadata) counts', () => {
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({
      root: REEXPORT_APP,
      followReexports: true,
    });
    expect(
      artifacts.map((a) => {
        return a.className;
      }),
    ).toContain('SubpathService');
  });

  test('a sibling package sharing the prefix (@venizia/ignis-boot) is not a source module', () => {
    expect(ArtifactStereotypes.SOURCE_MODULES.test('@venizia/ignis-boot')).toBe(false);
    expect(ArtifactStereotypes.SOURCE_MODULES.test('@venizia/ignis-helpers/common')).toBe(false);
    expect(ArtifactStereotypes.SOURCE_MODULES.test('@venizia/ignis-kernel/metadata')).toBe(true);
  });
});

describe('ArtifactScanner - declaration files', () => {
  test('a chain through ./x/index.ts and ./x.tsx reaches the kernel when only the .d.ts files exist', () => {
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({
      root: REEXPORT_APP,
      followReexports: true,
    });
    const names = artifacts.map((a) => {
      return a.className;
    });

    expect(names).toContain('BuiltDeepService');
    expect(names).toContain('BuiltPanelService');
  });
});

const staged: string[] = [];

afterAll(() => {
  for (const directory of staged) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('ArtifactScanner - exports that are not the local class', () => {
  const names = (source: string): string[] => {
    const root = mkdtempSync(join(tmpdir(), 'boot-exports-'));
    staged.push(root);
    mkdirSync(join(root, 'services'), { recursive: true });
    writeFileSync(
      join(root, 'services', 'a.service.ts'),
      "import { service } from '@venizia/ignis-kernel';\n\n" + source,
    );

    return ArtifactScanner.getInstance()
      .scan({ root })
      .map((artifact) => {
        return artifact.className;
      });
  };

  test('export type { X } does not export the class as a value', () => {
    expect(names('@service()\nclass X {}\nexport type { X };\n')).toEqual([]);
  });

  test('export { type X } does not export the class as a value', () => {
    expect(names('@service()\nclass X {}\nexport { type X };\n')).toEqual([]);
  });

  test("export { X } from './other' does not export the local class", () => {
    expect(names("@service()\nclass X {}\nexport { X } from './other';\n")).toEqual([]);
  });

  test('export { X } of a local class still counts', () => {
    expect(names('@service()\nclass X {}\nexport { X };\n')).toEqual(['X']);
  });
});

describe('ArtifactScanner - a file the parser cannot read', () => {
  const stage = (): string => {
    const root = mkdtempSync(join(tmpdir(), 'boot-syntax-'));
    staged.push(root);
    mkdirSync(join(root, 'services'), { recursive: true });
    writeFileSync(
      join(root, 'services', 'good.service.ts'),
      "import { service } from '@venizia/ignis-kernel';\n\n@service()\nexport class GoodService {}\n",
    );
    writeFileSync(
      join(root, 'services', 'bad.service.ts'),
      "import { service } from '@venizia/ignis-kernel';\n\n@service()\nexport class BadService { m( {\n}\n",
    );

    return root;
  };

  test('a kept file with a fatal syntax error fails the scan, naming the file, the line and the parser message', () => {
    const root = stage();

    expect(() => {
      return ArtifactScanner.getInstance().scan({ root });
    }).toThrow(/bad\.service\.ts:\d+ \| syntax error: /);
  });

  test('a barrel the parser cannot read is skipped with a warning, and the scan goes on past it', () => {
    const root = stage();
    writeFileSync(join(root, 'services', 'broken.ts'), '@@@ export class {{\n');
    writeFileSync(
      join(root, 'services', 'barrel.ts'),
      "export * from './broken';\nexport * from '@venizia/ignis-kernel';\n",
    );
    writeFileSync(
      join(root, 'services', 'via-barrel.service.ts'),
      "import { service } from './barrel';\n\n@service()\nexport class ViaBarrelService {}\n",
    );
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({
      root,
      followReexports: true,
      ignore: ['services/bad.service.ts', 'services/broken.ts'],
    });

    expect(
      artifacts.map((a) => {
        return a.className;
      }),
    ).toContain('ViaBarrelService');
  });

  test('a hidden file with the same error only warns, and the rest is still scanned', () => {
    const root = stage();
    const { artifacts } = ArtifactScanner.getInstance().scanWithReport({
      root,
      ignore: ['services/bad.service.ts'],
    });

    expect(
      artifacts.map((a) => {
        return a.className;
      }),
    ).toEqual(['GoodService']);
  });
});
