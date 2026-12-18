import { describe, expect, test } from 'bun:test';
import { getError } from '#src/modules/error/index';
import type { ILogger } from '#src/modules/logger/index';
import { Timing } from '#src/modules/timing/index';

/** `measure` logs DONE in a `finally`, as the task settles; draining the loop once lets a test read the lines without depending on which microtask logs them. */
const flushPendingLogs = () => {
  return new Promise((resolve) => {
    return setTimeout(resolve, 0);
  });
};

const captureRejection = async (execution: Promise<unknown>): Promise<Error> => {
  try {
    await execution;
  } catch (error) {
    return error as Error;
  }

  throw getError({ message: 'Expected the execution to reject, but it resolved' });
};

/** A logger that records every level call; the measure picks the level by name at run time. */
class RecordingLogger implements ILogger {
  constructor(private readonly lines: Array<{ level: string; args: unknown[] }>) {}

  debug(message: string, ...args: unknown[]) {
    this.lines.push({ level: 'debug', args: [message, ...args] });
  }

  info(message: string, ...args: unknown[]) {
    this.lines.push({ level: 'info', args: [message, ...args] });
  }

  warn(message: string, ...args: unknown[]) {
    this.lines.push({ level: 'warn', args: [message, ...args] });
  }

  error(message: string, ...args: unknown[]) {
    this.lines.push({ level: 'error', args: [message, ...args] });
  }

  emerg(message: string, ...args: unknown[]) {
    this.lines.push({ level: 'emerg', args: [message, ...args] });
  }

  log(level: string, message: string, ...args: unknown[]) {
    this.lines.push({ level, args: [message, ...args] });
  }

  for(): ILogger {
    return this;
  }
}

const buildLogger = () => {
  const lines: Array<{ level: string; args: unknown[] }> = [];
  const logger = new RecordingLogger(lines);

  return { logger, lines };
};

describe('Timing.measure', () => {
  test('resolves with the task result and logs START then DONE', async () => {
    const { logger, lines } = buildLogger();

    const result = await Timing.measure<string>({
      logger,
      scope: 'TestScope',
      description: 'doing work',
      task: async () => {
        await new Promise((resolve) => {
          return setTimeout(resolve, 5);
        });

        return 'done-value';
      },
    });

    expect(result).toBe('done-value');
    await flushPendingLogs();

    expect(lines).toHaveLength(2);
    expect(lines[0].level).toBe('debug');
    expect(lines[0].args[0]).toContain('START');
    expect(lines[1].args[0]).toContain('DONE');
    expect(lines[1].args[0]).toContain('Took');
  });

  test('supports a synchronous task and a custom level', async () => {
    const { logger, lines } = buildLogger();

    const result = await Timing.measure<number>({
      logger,
      level: 'info',
      scope: 'Sync',
      task: () => {
        return 21 * 2;
      },
    });

    expect(result).toBe(42);
    expect(
      lines.every((line) => {
        return line.level === 'info';
      }),
    ).toBe(true);
  });

  test('includes args in both log lines when provided', async () => {
    const { logger, lines } = buildLogger();

    await Timing.measure({
      logger,
      scope: 'WithArgs',
      args: { id: 1 },
      task: async () => {
        return 'ok';
      },
    });
    await flushPendingLogs();

    expect(lines).toHaveLength(2);
    expect(lines[0].args).toContainEqual({ id: 1 });
    expect(lines[1].args).toContainEqual({ id: 1 });
  });

  test('propagates a rejecting task and still logs DONE', async () => {
    const { logger, lines } = buildLogger();

    const execution = Timing.measure({
      logger,
      scope: 'Boom',
      task: async () => {
        throw getError({ message: 'task-failed' });
      },
    });

    const rejection = await captureRejection(execution);
    expect(rejection.message).toBe('task-failed');
    await flushPendingLogs();

    expect(lines).toHaveLength(2);
    expect(lines[1].args[0]).toContain('DONE');
  });

  test('propagates a synchronously throwing task', async () => {
    const { logger } = buildLogger();

    const execution = Timing.measure({
      logger,
      scope: 'SyncBoom',
      task: () => {
        throw getError({ message: 'sync-failed' });
      },
    });

    const rejection = await captureRejection(execution);
    expect(rejection.message).toBe('sync-failed');
  });

  test('a synchronously throwing task still logs DONE', async () => {
    const { logger, lines } = buildLogger();

    const execution = Timing.measure({
      logger,
      scope: 'SyncBoomDone',
      task: () => {
        throw getError({ message: 'sync-failed' });
      },
    });

    await captureRejection(execution);
    await flushPendingLogs();

    expect(lines).toHaveLength(2);
    expect(lines[1].args[0]).toContain('DONE');
  });
});
