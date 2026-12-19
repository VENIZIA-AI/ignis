import { ArtifactIndexGenerator } from '#src/generator/index';
import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const FIXTURES = resolve(process.cwd(), 'src', '__tests__', 'fixtures', 'artifacts');

/** Every directory the tests make for an output file, removed once the file is done. */
const directories: string[] = [];

const outputFile = (name: string): string => {
  const directory = mkdtempSync(join(tmpdir(), 'ignis-artifacts-'));
  directories.push(directory);

  return join(directory, name);
};

afterAll(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('ArtifactIndexGenerator.generate / ArtifactIndexGenerator.check', () => {
  test('generate writes the index; check is fresh right after; check is stale after a hand edit', () => {
    const out = outputFile('artifacts.ts');

    const generated = ArtifactIndexGenerator.generate({ root: FIXTURES, out });
    expect(generated.written).toBe(true);
    expect(readFileSync(out, 'utf8')).toBe(generated.content);
    expect(
      generated.artifacts.map((a) => {
        return a.className;
      }),
    ).toContain('GreeterService');
    expect(generated.content).not.toContain('ProbeModel');

    expect(ArtifactIndexGenerator.generate({ root: FIXTURES, out }).written).toBe(false);
    expect(ArtifactIndexGenerator.check({ root: FIXTURES, out }).isFresh).toBe(true);

    writeFileSync(out, `${generated.content}\n// drift`);
    const stale = ArtifactIndexGenerator.check({ root: FIXTURES, out });
    expect(stale.isFresh).toBe(false);
    expect(stale.actual).not.toBe(stale.expected);

    rmSync(out, { force: true });
  });

  test('check on a missing file reports stale with actual undefined', () => {
    const out = outputFile('missing.ts');

    const result = ArtifactIndexGenerator.check({ root: FIXTURES, out });

    expect(result.isFresh).toBe(false);
    expect(result.actual).toBeUndefined();
  });
});

describe('ArtifactIndexGenerator.check - the header is not drift', () => {
  test('a file whose first line differs but whose body matches is fresh; a body change is stale', () => {
    const out = outputFile('artifacts.ts');
    const generated = ArtifactIndexGenerator.generate({ root: FIXTURES, out });
    const [header, ...body] = generated.content.split('\n');

    writeFileSync(out, [`${header} --ignore legacy/**`, ...body].join('\n'));
    const headerOnly = ArtifactIndexGenerator.check({ root: FIXTURES, out });
    expect(headerOnly.actual).not.toBe(headerOnly.expected);
    expect(headerOnly.isFresh).toBe(true);

    writeFileSync(
      out,
      [
        header,
        ...body.filter((line) => {
          return !line.includes('GreeterService');
        }),
      ].join('\n'),
    );
    expect(ArtifactIndexGenerator.check({ root: FIXTURES, out }).isFresh).toBe(false);

    rmSync(out, { force: true });
  });
});

describe('generate / check report the decorated classes a user --ignore hides', () => {
  const fixture = readFileSync(join(FIXTURES, 'services', 'greeter.service.ts'), 'utf8');

  const buildRoot = (): string => {
    const root = mkdtempSync(join(tmpdir(), 'ignis-ignored-'));
    writeFileSync(join(root, 'kept.service.ts'), fixture.replace('GreeterService', 'KeptService'));
    mkdirSync(join(root, 'legacy'), { recursive: true });
    writeFileSync(
      join(root, 'legacy', 'old.service.ts'),
      fixture.replace('GreeterService', 'OldService'),
    );
    mkdirSync(join(root, '__tests__'), { recursive: true });
    writeFileSync(
      join(root, '__tests__', 'probe.service.ts'),
      fixture.replace('GreeterService', 'ProbeService'),
    );

    return root;
  };

  test('a user pattern hides OldService and the report names it; default patterns stay silent', () => {
    const root = buildRoot();
    const out = join(root, 'artifacts.ts');

    const generated = ArtifactIndexGenerator.generate({ root, out, ignore: ['legacy/**'] });
    expect(
      generated.artifacts.map((a) => {
        return a.className;
      }),
    ).toEqual(['KeptService']);
    expect(
      generated.ignored.map((a) => {
        return a.className;
      }),
    ).toEqual(['OldService']);
    expect(generated.ignored[0].filePath).toBe(join(root, 'legacy', 'old.service.ts'));

    const checked = ArtifactIndexGenerator.check({ root, out, ignore: ['legacy/**'] });
    expect(checked.isFresh).toBe(true);
    expect(
      checked.ignored.map((a) => {
        return a.className;
      }),
    ).toEqual(['OldService']);

    rmSync(root, { recursive: true, force: true });
  });

  test('without a user pattern nothing is reported and OldService is indexed (positive control)', () => {
    const root = buildRoot();
    const out = join(root, 'artifacts.ts');

    const generated = ArtifactIndexGenerator.generate({ root, out });
    expect(
      generated.artifacts
        .map((a) => {
          return a.className;
        })
        .sort(),
    ).toEqual(['KeptService', 'OldService']);
    expect(generated.ignored).toEqual([]);

    rmSync(root, { recursive: true, force: true });
  });
});

describe('a broken file under a user --ignore never fails the run', () => {
  test('two stereotypes on one hidden class: generate succeeds, the class is reported nowhere', () => {
    const root = mkdtempSync(join(tmpdir(), 'ignis-ignored-broken-'));
    const fixture = readFileSync(join(FIXTURES, 'services', 'greeter.service.ts'), 'utf8');
    writeFileSync(join(root, 'kept.service.ts'), fixture.replace('GreeterService', 'KeptService'));
    mkdirSync(join(root, 'legacy'), { recursive: true });
    writeFileSync(
      join(root, 'legacy', 'broken.ts'),
      [
        "import { service, controller } from '@venizia/ignis';",
        '',
        '@service()',
        '@controller()',
        'export class BrokenArtifact {}',
        '',
      ].join('\n'),
    );

    const out = join(root, 'artifacts.ts');
    const generated = ArtifactIndexGenerator.generate({ root, out, ignore: ['legacy/**'] });
    expect(
      generated.artifacts.map((a) => {
        return a.className;
      }),
    ).toEqual(['KeptService']);
    expect(generated.ignored).toEqual([]);

    expect(() => {
      return ArtifactIndexGenerator.generate({ root, out });
    }).toThrow('carries 2 stereotypes');

    rmSync(root, { recursive: true, force: true });
  });
});

describe('generate / check with --source-module', () => {
  test('a named source module indexes its classes, the header records it, and check needs the same set', () => {
    const out = outputFile('artifacts.ts');

    const generated = ArtifactIndexGenerator.generate({
      root: FIXTURES,
      out,
      sourceModules: ['some-other-lib'],
    });

    expect(generated.content).toContain('import { ForeignService } from');
    expect(generated.content.split('\n')[0]).toContain('--source-module some-other-lib');
    expect(
      ArtifactIndexGenerator.check({ root: FIXTURES, out, sourceModules: ['some-other-lib'] })
        .isFresh,
    ).toBe(true);
    expect(ArtifactIndexGenerator.check({ root: FIXTURES, out }).isFresh).toBe(false);

    rmSync(out, { force: true });
  });

  test('without --source-module the header and the index are unchanged (positive control)', () => {
    const out = outputFile('artifacts.ts');

    const generated = ArtifactIndexGenerator.generate({ root: FIXTURES, out });

    expect(generated.content).not.toContain('ForeignService');
    expect(generated.content.split('\n')[0]).not.toContain('--source-module');

    rmSync(out, { force: true });
  });

  test('the CLI takes --source-module more than once', () => {
    const directory = mkdtempSync(join(tmpdir(), 'ignis-artifacts-'));
    const out = join(directory, 'artifacts.ts');
    const cli = resolve(process.cwd(), 'src', 'clis', 'artifacts.ts');

    const result = Bun.spawnSync([
      'bun',
      cli,
      'generate',
      '--root',
      FIXTURES,
      '--out',
      out,
      '--source-module',
      'some-other-lib',
      '--source-module',
      '@acme/kit',
    ]);

    expect(result.exitCode).toBe(0);
    const header = readFileSync(out, 'utf8').split('\n')[0];
    expect(header).toContain('--source-module some-other-lib --source-module @acme/kit');

    rmSync(directory, { recursive: true, force: true });
  });

  test('a stale check prints the full regenerate command, --source-module included', () => {
    const directory = mkdtempSync(join(tmpdir(), 'ignis-artifacts-'));
    const out = join(directory, 'artifacts.ts');
    const cli = resolve(process.cwd(), 'src', 'clis', 'artifacts.ts');

    const result = Bun.spawnSync([
      'bun',
      cli,
      'check',
      '--root',
      FIXTURES,
      '--out',
      out,
      '--source-module',
      'some-other-lib',
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain(
      `run: ignis-artifacts generate --root ${FIXTURES} --out ${out} --source-module some-other-lib`,
    );

    rmSync(directory, { recursive: true, force: true });
  });
});

describe('the ignis-artifacts command line', () => {
  const cli = resolve(process.cwd(), 'src', 'clis', 'artifacts.ts');

  const run = (args: string[]) => {
    const result = Bun.spawnSync(['bun', cli, ...args]);

    return {
      exitCode: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
    };
  };

  test('--help prints the usage on stdout and exits 0', () => {
    for (const flag of ['--help', '-h']) {
      const result = run([flag]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('ignis-artifacts <generate|check>');
      expect(result.stderr).toBe('');
    }
  });

  test('generate --help prints the usage and generates nothing', () => {
    const directory = mkdtempSync(join(tmpdir(), 'ignis-artifacts-'));
    const out = join(directory, 'artifacts.ts');
    const result = run(['generate', '--root', FIXTURES, '--out', out, '--help']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('--help');
    expect(existsSync(out)).toBe(false);

    rmSync(directory, { recursive: true, force: true });
  });

  test('an option without its value prints one error line and the usage and exits 2', () => {
    const result = run(['generate', '--root']);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--root');
    expect(result.stderr).toContain('ignis-artifacts <generate|check>');
  });

  test('an unknown option prints one error line and the usage, with no stack, and exits 2', () => {
    const result = run(['generate', '--bogus']);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--bogus');
    expect(result.stderr).toContain('ignis-artifacts <generate|check>');
    expect(result.stderr).not.toContain('ERR_PARSE_ARGS');
    expect(result.stderr).not.toContain('    at ');
  });

  test('no command prints the usage and exits 2', () => {
    const result = run([]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('ignis-artifacts <generate|check>');
  });
});
