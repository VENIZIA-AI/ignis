import {
  Execution,
  ExecutionFrames,
  ExecutionModes,
  type IExecutionFrame,
  type IExecutionRunner,
} from '#src/modules/execution/index';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

/** A runner that records what it is asked for. The real one is the server layer's. */
const buildRunner = (opts: { calls: string[]; userId: number }): IExecutionRunner => {
  const frame: IExecutionFrame = { mode: ExecutionModes.SCOPED, userId: opts.userId, values: {} };

  return {
    read: () => {
      return frame;
    },
    capture: () => {
      return { values: {} };
    },
    run: (options) => {
      opts.calls.push(`run ${options.mode}`);

      return options.task();
    },
    runFrame: (options) => {
      opts.calls.push(`frame ${options.frame.mode}`);

      return options.task();
    },
  };
};

/** No application can empty the slot; a test must. */
const empty = () => {
  globalThis.ignisExecutionRunner = undefined;
};

let before: IExecutionRunner | undefined;

beforeEach(() => {
  before = globalThis.ignisExecutionRunner;
  empty();
});

afterEach(() => {
  globalThis.ignisExecutionRunner = before;
});

describe('Execution without a runner', () => {
  test('run refuses and names the fix, and current answers nothing', () => {
    let isRun = false;

    const failure = () => {
      return Execution.run({
        mode: ExecutionModes.SCOPED,
        task: () => {
          return (isRun = true);
        },
      });
    };

    expect(failure).toThrow('ExecutionRunner.install()');
    expect(isRun).toBe(false);
    expect(Execution.current()).toBeUndefined();
    expect(ExecutionFrames.isInstalled()).toBe(false);
  });

  test('a framework frame passes through: the task runs as it is', async () => {
    const answer = ExecutionFrames.run({
      frame: { mode: ExecutionModes.SCOPED, values: {} },
      task: () => {
        return Execution.current() ?? 'unframed';
      },
    });

    expect(answer).toBe('unframed');
  });
});

describe('ExecutionFrames.listener', () => {
  test('a listener asked for is answered as it is, never wrapped twice', () => {
    const handler = (name: string) => {
      return name;
    };

    const listener = ExecutionFrames.listener({ handler });

    expect(listener).not.toBe(handler);
    expect(ExecutionFrames.listener({ handler: listener })).toBe(listener);
    expect(listener('chat')).toBe('chat');
  });

  test('a listener with a user wraps again, so the user is read at each call', () => {
    const listener = ExecutionFrames.listener({
      handler: () => {
        return undefined;
      },
    });

    expect(
      ExecutionFrames.listener({
        handler: listener,
        userId: () => {
          return 1;
        },
      }),
    ).not.toBe(listener);
  });
});

describe('Execution with a runner', () => {
  test('run, a framework frame and current go to the runner, and the first one installed stays', () => {
    const calls: string[] = [];
    Execution.setRunner({ runner: buildRunner({ calls, userId: 1 }) });
    Execution.setRunner({ runner: buildRunner({ calls, userId: 2 }) });

    Execution.run({
      mode: ExecutionModes.SCOPED,
      task: () => {
        return undefined;
      },
    });
    ExecutionFrames.run({
      frame: { mode: ExecutionModes.SYSTEM, values: {} },
      task: () => {
        return undefined;
      },
    });

    expect(calls).toEqual(['run scoped', 'frame system']);
    expect(Execution.current()?.userId).toBe(1);
  });
});
