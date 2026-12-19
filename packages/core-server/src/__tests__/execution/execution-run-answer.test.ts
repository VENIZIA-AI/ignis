import { ExecutionRunner } from '#src/execution/index';
import { Execution, ExecutionModes } from '#src/helpers/index';
import { beforeAll, describe, expect, test } from 'bun:test';
import { DurationUnits } from '@venizia/ignis-helpers/common';

declare module '@venizia/ignis' {
  interface IExecutionValues {
    requestCorrelationId?: string;
    toolCallId?: string;
  }
}

/** The values the frame of the caller carries. */
const valuesNow = () => {
  return { ...Execution.current()?.values };
};

const scoped = <Result>(opts: { task: () => Result; values?: { toolCallId?: string } }) => {
  return Execution.run({
    mode: ExecutionModes.SCOPED,
    values: { requestCorrelationId: 'req-1', ...opts.values },
    task: opts.task,
  });
};

describe('Execution.run answers what its task answers', () => {
  beforeAll(() => {
    ExecutionRunner.install();
  });

  test('answers the value of a synchronous task, not a promise', () => {
    const answer = scoped({
      task: () => {
        return 42;
      },
    });

    expect(answer).toBe(42);
  });

  test('answers the promise of an async task, and its rejection is a rejection', async () => {
    const pending = scoped({
      task: async () => {
        return 7;
      },
    });

    expect(pending).toBeInstanceOf(Promise);

    const answer = await pending;

    expect(answer).toBe(7);

    return expect(
      scoped({
        task: async () => {
          throw new Error('late refusal');
        },
      }),
    ).rejects.toThrow('late refusal');
  });

  test('throws the throw of a synchronous task synchronously', () => {
    const failure = new Error('gate refused');

    expect(() => {
      return scoped({
        task: () => {
          throw failure;
        },
      });
    }).toThrow(failure);
  });

  test('the task sees the values and the mode, and none is left outside', () => {
    const inside = scoped({ values: { toolCallId: 'call-7' }, task: valuesNow });

    expect(inside).toEqual({ requestCorrelationId: 'req-1', toolCallId: 'call-7' });
    expect(Execution.current()).toBeUndefined();
  });

  test('inherits the values and the user of the frame around it, as run does', async () => {
    Execution.run({
      mode: ExecutionModes.SCOPED,
      userId: 9,
      values: { requestCorrelationId: 'outer', toolCallId: 'outer-call' },
      task: () => {
        const inner = Execution.run({
          mode: ExecutionModes.SCOPED,
          values: { toolCallId: 'inner-call' },
          task: () => {
            return { ...valuesNow(), userId: Execution.current()?.userId };
          },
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
    Execution.run({
      mode: ExecutionModes.SCOPED,
      userId: 9,
      values: { requestCorrelationId: 'outer' },
      task: () => {
        const inner = Execution.run({
          mode: ExecutionModes.SCOPED,
          isRoot: true,
          task: () => {
            return { ...valuesNow(), userId: Execution.current()?.userId };
          },
        });

        expect(inner).toEqual({ userId: undefined });
      },
    });
  });

  test('a system run needs a reason', () => {
    expect(() => {
      return Execution.run({
        mode: ExecutionModes.SYSTEM,
        reason: ' ',
        task: () => {
          return 1;
        },
      });
    }).toThrow('a system run needs a reason');
    expect(
      Execution.run({
        mode: ExecutionModes.SYSTEM,
        reason: 'test: read',
        task: () => {
          return 1;
        },
      }),
    ).toBe(1);
  });

  test('a nested Execution.run inside the task inherits its values', async () => {
    const nested = await scoped({
      values: { toolCallId: 'call-1' },
      task: () => {
        return Execution.run({
          mode: ExecutionModes.SCOPED,
          task: async () => {
            await Execution.sleep({ duration: { value: 1, unit: DurationUnits.MILLISECOND } });

            return valuesNow();
          },
        });
      },
    });

    expect(nested).toEqual({ requestCorrelationId: 'req-1', toolCallId: 'call-1' });
  });

  test('async work the task starts keeps the frame after the call returned', async () => {
    const pending = scoped({
      values: { toolCallId: 'call-2' },
      task: async () => {
        await Execution.sleep({ duration: { value: 5, unit: DurationUnits.MILLISECOND } });

        return valuesNow();
      },
    });

    expect(Execution.current()).toBeUndefined();

    const answer = await pending;

    expect(answer).toEqual({ requestCorrelationId: 'req-1', toolCallId: 'call-2' });
  });

  test('an iterator opened inside the frame keeps it for next, return and throw', async () => {
    const seen: Array<string | undefined> = [];
    const cleaned: string[] = [];

    async function* stream() {
      try {
        seen.push(valuesNow().toolCallId);
        yield 1;
        await Execution.sleep({ duration: { value: 1, unit: DurationUnits.MILLISECOND } });
        seen.push(valuesNow().toolCallId);
        yield 2;
      } finally {
        cleaned.push(valuesNow().toolCallId ?? 'none');
      }
    }

    const within = <Result>(task: () => Result) => {
      return scoped({ values: { toolCallId: 'call-3' }, task });
    };

    const returned = within(() => {
      return stream()[Symbol.asyncIterator]();
    });
    const first = await within(() => {
      return returned.next();
    });
    const second = await within(() => {
      return returned.next();
    });
    const closed = await within(() => {
      return returned.return(undefined);
    });

    expect(first).toEqual({ done: false, value: 1 });
    expect(second).toEqual({ done: false, value: 2 });
    expect(closed).toEqual({ done: true, value: undefined });

    const thrown = within(() => {
      return stream()[Symbol.asyncIterator]();
    });
    await within(() => {
      return thrown.next();
    });
    // Awaited here, not returned: the assertions below must run after the rejection has settled.
    let refusal: unknown = null;

    try {
      await within(() => {
        return thrown.throw(new Error('stop'));
      });
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeInstanceOf(Error);
    expect(String(refusal)).toContain('stop');

    expect(seen).toEqual(['call-3', 'call-3', 'call-3']);
    expect(cleaned).toEqual(['call-3', 'call-3']);
  });

  test('without a runner it throws at the call, for an async task too', () => {
    const runner = globalThis.ignisExecutionRunner;
    globalThis.ignisExecutionRunner = undefined;

    try {
      expect(() => {
        return Execution.run({
          mode: ExecutionModes.SCOPED,
          task: () => {
            return 1;
          },
        });
      }).toThrow('ExecutionRunner.install()');
      expect(() => {
        return Execution.run({
          mode: ExecutionModes.SCOPED,
          task: async () => {
            return 1;
          },
        });
      }).toThrow('ExecutionRunner.install()');
    } finally {
      globalThis.ignisExecutionRunner = runner;
    }
  });
});
