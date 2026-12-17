import { describe, expect, test } from 'bun:test';
import { getError } from '@/modules/error';
import type { ILogger } from '@/modules/logger';
import { PerformanceUtility } from '@/utilities/performance.utility';

/** `executeWithPerformanceMeasure` resolves from `.then(resolve)` and logs DONE from the later `.finally`, so DONE lands one microtask after the caller resumes - draining the loop once makes that ordering deterministic. */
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

describe('getPerformanceCheckpoint / getExecutedPerformance', () => {
  test('measure a non-negative elapsed duration', () => {
    const from = PerformanceUtility.getCheckpoint();
    expect(typeof from).toBe('number');

    const elapsed = PerformanceUtility.getExecuted({ from });
    expect(elapsed).toBeGreaterThanOrEqual(0);
  });

  test('honour the requested decimal precision', () => {
    const elapsed = PerformanceUtility.getExecuted({
      from: PerformanceUtility.getCheckpoint() - 12.3456789,
      digit: 2,
    });
    const decimals = elapsed.toString().split('.')[1] ?? '';
    expect(decimals.length).toBeLessThanOrEqual(2);
  });
});

describe('executeWithPerformanceMeasure', () => {
  test('resolves with the task result and logs START then DONE', async () => {
    const { logger, lines } = buildLogger();

    const result = await PerformanceUtility.executeWithMeasure<string>({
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

    const result = await PerformanceUtility.executeWithMeasure<number>({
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

    await PerformanceUtility.executeWithMeasure({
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

    const execution = PerformanceUtility.executeWithMeasure({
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

    const execution = PerformanceUtility.executeWithMeasure({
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

    const execution = PerformanceUtility.executeWithMeasure({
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
