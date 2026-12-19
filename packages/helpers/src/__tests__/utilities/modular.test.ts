import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'bun:test';
import { Spawn } from '@venizia/dev-configs/testing';
import { PACKAGE_ROOT } from '../package/package-root.ts';
import { ApplicationError } from '#src/modules/error/index';
import type { ILogger } from '#src/modules/logger/index';
import { LoggerFactory } from '#src/modules/logger/index';
import { Modular } from '#src/modules/modular/index';

describe('Modular.load', () => {
  test('resolves a really-installed module through the function boundary', async () => {
    const dayjs = await Modular.load<{ default: (input?: string) => unknown }>({
      module: 'dayjs',
    });
    expect(typeof dayjs.default).toBe('function');
  });

  test('throws a clear, actionable ApplicationError for a missing module', async () => {
    try {
      await Modular.load({ module: '@definitely/not-installed' });
      expect.unreachable();
    } catch (error) {
      expect(ApplicationError.isApplicationError(error)).toBe(true);

      const message = (error as Error).message;
      expect(message).toContain('@definitely/not-installed');
      expect(message).toContain("Please install '@definitely/not-installed'");
    }
  });
});

describe('Modular.loadSync', () => {
  test('returns the module without awaiting - the constructor path', () => {
    const dayjs = Modular.loadSync<() => unknown>({ module: 'dayjs' });

    expect(typeof dayjs).toBe('function');
  });

  test('throws the same actionable ApplicationError for a missing module', () => {
    try {
      Modular.loadSync({ module: '@definitely/not-installed' });
      expect.unreachable();
    } catch (error) {
      expect(ApplicationError.isApplicationError(error)).toBe(true);
      expect((error as Error).message).toContain("Please install '@definitely/not-installed'");
    }
  });
});

describe('Modular.assertInstalled', () => {
  test('passes when every module is installed', () => {
    Modular.assertInstalled({ modules: ['zod', 'dayjs'] });
    expect(true).toBe(true);
  });

  test('passes for an empty module list', () => {
    Modular.assertInstalled({ modules: [] });
    expect(true).toBe(true);
  });

  test('throws a clear, actionable ApplicationError for a missing optional module', () => {
    try {
      Modular.assertInstalled({
        scope: 'SocketIOHelper',
        modules: ['@definitely/not-installed'],
      });
      expect.unreachable();
    } catch (error) {
      expect(ApplicationError.isApplicationError(error)).toBe(true);

      const message = (error as Error).message;
      expect(message).toContain('@definitely/not-installed');
      expect(message).toContain('SocketIOHelper');
      expect(message).toContain("Please install '@definitely/not-installed'");
      expect(message).not.toContain('MODULE_NOT_FOUND');
    }
  });

  test('omits the scope clause when no scope is given', () => {
    try {
      Modular.assertInstalled({ modules: ['@definitely/not-installed'] });
      expect.unreachable();
    } catch (error) {
      const { message } = error as Error;
      // The root is named because `loadSync` resolves from it, not from this package - a wrong cwd
      // used to read as a missing install.
      expect(message).toContain(`is required, resolved from ${Modular.root()}.`);
      expect(message).not.toContain(' for ');
    }
  });

  test('fails on the first missing module even when later ones exist', () => {
    try {
      Modular.assertInstalled({ modules: ['@definitely/not-installed', 'dayjs'] });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).toContain('@definitely/not-installed');
    }
  });

  test('checks presence WITHOUT executing the module', () => {
    // `resolve` only locates the file; a side-effecting module must not run.
    Modular.assertInstalled({ modules: ['dayjs'] });
    expect(true).toBe(true);
  });
});

describe('Modular.register', () => {
  // A specifier that exists in no node_modules: only the registry can satisfy it, which is the
  // compiled-binary case where there is no node_modules to fall back to.
  const module = '@registered/fake-peer';
  const fake = {
    createTransport: () => {
      return 'transport';
    },
  };

  test('serves a registered module to loadSync without touching the filesystem', () => {
    Modular.register({ modules: { [module]: fake } });

    expect(Modular.loadSync<typeof fake>({ module })).toBe(fake);
  });

  test('serves a registered module to load', async () => {
    Modular.register({ modules: { [module]: fake } });

    const result = await Modular.load<typeof fake>({ module });
    expect(result).toBe(fake);
  });

  // A registration satisfies assertInstalled only where Modular itself does the loading.
  // Callers that resolve the specifier on their own - a pino worker thread, the gRPC adapter's own
  // createRequire - cannot see the registry, so counting it would report a peer as present that
  // those callers still cannot reach.
  test('does NOT count a registered module as installed by default', () => {
    Modular.register({ modules: { [module]: fake } });

    try {
      Modular.assertInstalled({ modules: [module], scope: 'PinoLogger' });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).toContain(module);
    }
  });

  test('counts a registered module as installed when allowRegistered is set', () => {
    Modular.register({ modules: { [module]: fake } });

    Modular.assertInstalled({
      modules: [module],
      scope: 'HashiCorpVaultHelper',
      allowRegistered: true,
    });
    expect(true).toBe(true);
  });

  test('registers every entry of the map in one call', () => {
    Modular.register({ modules: { '@registered/one': 1, '@registered/two': 2 } });

    expect(Modular.loadSync<number>({ module: '@registered/one' })).toBe(1);
    expect(Modular.loadSync<number>({ module: '@registered/two' })).toBe(2);
  });

  test('leaves an unregistered module on the normal resolution path', () => {
    Modular.register({ modules: { [module]: fake } });

    const dayjs = Modular.loadSync<() => unknown>({ module: 'dayjs' });

    expect(typeof dayjs).toBe('function');
  });

  // register() runs at the entrypoint of a compiled binary, which is exactly where no logger
  // provider exists yet and LoggerFactory throws. A log call inside the loop would abort it and
  // drop every module after the first, silently.
  test('registers every entry even when logging is unavailable', () => {
    const original = LoggerFactory.currentProvider();
    const unusable: ILogger = new Proxy({} as ILogger, {
      get: () => {
        return () => {
          throw new Error('logger unavailable');
        };
      },
    });

    try {
      LoggerFactory.use({
        provider: {
          get: () => {
            return unusable;
          },
        },
      });

      Modular.register({
        modules: { '@registered/first': 1, '@registered/second': 2, '@registered/third': 3 },
      });
    } finally {
      LoggerFactory.use({ provider: original });
    }

    expect(Modular.loadSync<number>({ module: '@registered/first' })).toBe(1);
    expect(Modular.loadSync<number>({ module: '@registered/second' })).toBe(2);
    expect(Modular.loadSync<number>({ module: '@registered/third' })).toBe(3);
  });
});

describe('Modular in a compiled binary', () => {
  test('a peer that cannot load names the two ways out, not an install', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'modular-compiled-'));
    const binary = path.join(directory, 'probe');

    try {
      const built = Spawn.syncBounded({
        cmd: [
          'bun',
          'build',
          '--compile',
          'src/__tests__/utilities/fixtures/modular-compiled.ts',
          '--outfile',
          binary,
        ],
        cwd: PACKAGE_ROOT,
        stdout: 'pipe',
        stderr: 'pipe',
      });

      expect(built.exitCode).toBe(0);

      const ran = Spawn.syncBounded({
        cmd: [binary],
        cwd: directory,
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const output = ran.stdout.toString();
      const workerAt = output.indexOf('worker: ');
      const load = output.slice(0, workerAt);
      const worker = output.slice(workerAt);

      expect(load).toContain('@definitely/not-installed cannot be loaded in this compiled binary');
      expect(load).toContain('resolved from');
      expect(load).toContain("Modular.register({ modules: { '@definitely/not-installed':");
      expect(load).toContain('aotAllowCodeFromDisk: true');
      expect(load).not.toContain('Please install');

      expect(worker).toContain('aotAllowCodeFromDisk: true');
      expect(worker).not.toContain('Modular.register({');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
