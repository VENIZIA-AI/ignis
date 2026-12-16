/** An error nobody catches ends the process with exit code 1 under winston, after the transports have it. */
import { describe, expect, test } from 'bun:test';
import { SpawnUtility } from '@venizia/dev-configs/testing';
import { createSocket } from 'node:dgram';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PACKAGE_ROOT } from '../package/package-root';

const FACTORY = path.resolve(PACKAGE_ROOT, 'src/modules/logger/winston/logger-factory.ts');
const MARK = 'uncaught-exit-mark';

const CASES = [
  ['a boot that fails', `await Promise.reject(new Error('${MARK}'));`],
  [
    'a boot that fails with a handle open',
    `setInterval(() => {}, 1000);\nawait Promise.reject(new Error('${MARK}'));`,
  ],
  [
    'a throw in a timer after the boot',
    `setInterval(() => {}, 1000);\nsetTimeout(() => { throw new Error('${MARK}'); }, 50);`,
  ],
];

describe('winston and an uncaught error', () => {
  test.each(CASES)(
    '%s exits 1, with the error in the file and on UDP',
    async (_, body) => {
      const directory = await mkdtemp(path.join(tmpdir(), 'ignis-uncaught-exit-'));
      const udp = createSocket('udp4');
      const received: string[] = [];
      udp.on('message', (message) => {
        return received.push(message.toString());
      });

      try {
        await new Promise<void>((resolve) => {
          return udp.bind(0, '127.0.0.1', resolve);
        });

        const script = path.join(directory, 'probe.ts');
        await writeFile(
          script,
          `const { WinstonLoggerFactory } = require(${JSON.stringify(FACTORY)});
WinstonLoggerFactory.defineCustomLogger({
  transports: {
    info: {},
    error: {
      file: { folder: ${JSON.stringify(directory)}, prefix: 'probe' },
      dgram: { label: 'probe', host: '127.0.0.1', port: ${udp.address().port}, levels: ['error'], socketOptions: { type: 'udp4' } },
    },
  },
});
${body}
`,
        );

        const result = SpawnUtility.spawnSyncBounded({
          cmd: ['bun', script],
          timeout: 10_000,
          cwd: PACKAGE_ROOT,
          stdout: 'pipe',
          stderr: 'pipe',
        });
        await Bun.sleep(100);

        const names = await readdir(directory);
        const file = names.find((name) => {
          return name.startsWith('probe-error-');
        });

        expect(result.exitCode).toBe(1);
        const logged = await readFile(path.join(directory, file ?? ''), 'utf8');
        expect(logged).toContain(MARK);
        expect(received.join('\n')).toContain(MARK);
      } finally {
        udp.close();
        await rm(directory, { recursive: true, force: true });
      }
    },
    20_000,
  );
});
