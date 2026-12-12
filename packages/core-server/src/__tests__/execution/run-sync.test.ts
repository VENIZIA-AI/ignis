import { ExecutionRunner } from '@/base/execution';
import { Execution, ExecutionModes } from '@/helpers';
import { beforeAll, describe, expect, test } from 'bun:test';

declare module '@venizia/ignis' {
  interface IExecutionValues {
    requestCorrelationId?: string;
    toolCallId?: string;
  }
}

/** The values the frame of the caller carries. */
const valuesNow = () => ({ ...Execution.current()?.values });

const scoped = <Result>(opts: { task: () => Result; values?: { toolCallId?: string } }) =>
  Execution.runSync({
    mode: ExecutionModes.SCOPED,
    values: { requestCorrelationId: 'req-1', ...opts.values },
    task: opts.task,
  });

describe('Execution.runSync', () => {
  beforeAll(() => {
    ExecutionRunner.install();
  });

  test('answers the value of the task, not a promise', () => {
    const answer = scoped({ task: () => 42 });

    expect(answer).toBe(42);
  });

  test('throws the throw of the task synchronously', () => {
    const failure = new Error('gate refused');

    expect(() =>
      scoped({
        task: () => {
          throw failure;
        },
      }),
    ).toThrow(failure);
  });

  test('the task sees the values and the mode, and none is left outside', () => {
    const inside = scoped({ values: { toolCallId: 'call-7' }, task: valuesNow });

    expect(inside).toEqual({ requestCorrelationId: 'req-1', toolCallId: 'call-7' });
    expect(Execution.current()).toBeUndefined();
  });

  test('inherits the values and the user of the frame around it, as run does', async () => {
    await Execution.run({
      mode: ExecutionModes.SCOPED,
      userId: 9,
      values: { requestCorrelationId: 'outer', toolCallId: 'outer-call' },
      task: () => {
        const inner = Execution.runSync({
          mode: ExecutionModes.SCOPED,
          values: { toolCallId: 'inner-call' },
          task: () => ({ ...valuesNow(), userId: Execution.current()?.userId }),
        });

        expect(inner).toEqual({
          requestCorrelationId: 'outer',
          toolCallId: 'inner-call',
          userId: 9,
        });
        expect(valuesNow().toolCallId).toBe('outer-call');
      },
    });
  });

  test('isRoot drops what the frame around it holds', async () => {
    await Execution.run({
      mode: ExecutionModes.SCOPED,
      userId: 9,
      values: { requestCorrelationId: 'outer' },
      task: () => {
        const inner = Execution.runSync({
          mode: ExecutionModes.SCOPED,
          isRoot: true,
          task: () => ({ ...valuesNow(), userId: Execution.current()?.userId }),
        });

        expect(inner).toEqual({ userId: undefined });
      },
    });
  });

  test('a system run needs a reason, as run does', () => {
    expect(() =>
      Execution.runSync({ mode: ExecutionModes.SYSTEM, reason: ' ', task: () => 1 }),
    ).toThrow('a system run needs a reason');
    expect(
      Execution.runSync({ mode: ExecutionModes.SYSTEM, reason: 'test: read', task: () => 1 }),
    ).toBe(1);
  });

  test('a nested Execution.run inside the task inherits its values', async () => {
    const nested = await scoped({
      values: { toolCallId: 'call-1' },
      task: () =>
        Execution.run({
          mode: ExecutionModes.SCOPED,
          task: async () => {
            await Execution.sleep({ ms: 1 });

            return valuesNow();
          },
        }),
    });

    expect(nested).toEqual({ requestCorrelationId: 'req-1', toolCallId: 'call-1' });
  });

  test('async work the task starts keeps the frame after the call returned', async () => {
    const pending = scoped({
      values: { toolCallId: 'call-2' },
      task: async () => {
        await Execution.sleep({ ms: 5 });

        return valuesNow();
      },
    });

    expect(Execution.current()).toBeUndefined();
    expect(await pending).toEqual({ requestCorrelationId: 'req-1', toolCallId: 'call-2' });
  });

  test('an iterator opened inside the frame keeps it for next, return and throw', async () => {
    const seen: Array<string | undefined> = [];
    const cleaned: string[] = [];

    async function* stream() {
      try {
        seen.push(valuesNow().toolCallId);
        yield 1;
        await Execution.sleep({ ms: 1 });
        seen.push(valuesNow().toolCallId);
        yield 2;
      } finally {
        cleaned.push(valuesNow().toolCallId ?? 'none');
      }
    }

    const within = <Result>(task: () => Result) =>
      scoped({ values: { toolCallId: 'call-3' }, task });

    const returned = within(() => stream()[Symbol.asyncIterator]());
    expect(await within(() => returned.next())).toEqual({ done: false, value: 1 });
    expect(await within(() => returned.next())).toEqual({ done: false, value: 2 });
    expect(await within(() => returned.return(undefined))).toEqual({
      done: true,
      value: undefined,
    });

    const thrown = within(() => stream()[Symbol.asyncIterator]());
    await within(() => thrown.next());
    await expect(within(() => thrown.throw(new Error('stop')))).rejects.toThrow('stop');

    expect(seen).toEqual(['call-3', 'call-3', 'call-3']);
    expect(cleaned).toEqual(['call-3', 'call-3']);
  });

  test('without a runner it throws and names the fix, as run does', () => {
    const runner = globalThis.ignisExecutionRunner;
    globalThis.ignisExecutionRunner = undefined;

    try {
      expect(() => Execution.runSync({ mode: ExecutionModes.SCOPED, task: () => 1 })).toThrow(
        'ExecutionRunner.install()',
      );
    } finally {
      globalThis.ignisExecutionRunner = runner;
    }
  });
});
