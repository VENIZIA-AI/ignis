import { getError } from '#src/modules/error/index';
import { Cancellation } from '#src/modules/execution/cancellation';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';

/** Both paths: the built-in `AbortSignal.any`, and the fallback with the built-in taken away. */
const PATHS = ['native', 'fallback'] as const;

const NATIVE = Object.getOwnPropertyDescriptor(AbortSignal, 'any');

if (!NATIVE) {
  throw getError({ message: 'These tests need a runtime that has AbortSignal.any' });
}

const usePath = (path: (typeof PATHS)[number]) => {
  beforeEach(() => {
    if (path === 'fallback') {
      Reflect.deleteProperty(AbortSignal, 'any');
    }
  });

  afterEach(() => {
    Object.defineProperty(AbortSignal, 'any', NATIVE);
  });
};

const pair = () => {
  return [new AbortController(), new AbortController()] as const;
};

describe.each(PATHS)('Cancellation.any (%s)', (path) => {
  usePath(path);

  test('takes this path', () => {
    if (path === 'fallback') {
      expect(AbortSignal.any).toBeUndefined();
      expect(Cancellation.any({ signals: [] }).aborted).toBe(false);

      return;
    }

    const native = spyOn(AbortSignal, 'any');
    Cancellation.any({ signals: [] });
    expect(native).toHaveBeenCalledTimes(1);
    native.mockRestore();
  });

  test('is already aborted with the reason of the first aborted input in the list', () => {
    const [first, second] = pair();
    second.abort('earlier in time');
    first.abort('earlier in the list');

    const result = Cancellation.any({
      signals: [new AbortController().signal, first.signal, second.signal],
    });

    expect(result.aborted).toBe(true);
    expect(result.reason).toBe('earlier in the list');
  });

  test('takes the reason of the input that aborts first, once', () => {
    const [first, second] = pair();
    const result = Cancellation.any({ signals: [first.signal, second.signal] });
    const reason = { why: 'second' };
    let events = 0;
    result.addEventListener('abort', () => {
      events += 1;
    });

    expect(result.aborted).toBe(false);
    second.abort(reason);
    first.abort('later');

    expect(result.reason).toBe(reason);
    expect(events).toBe(1);
  });

  test.each([[undefined], [null], ['text'], [0], [new Error('boom')]])(
    'passes the reason on as the input holds it: %p',
    (reason) => {
      const input = new AbortController();
      const other = new AbortController();
      const later = Cancellation.any({ signals: [input.signal, other.signal] });

      input.abort(reason);
      const already = Cancellation.any({ signals: [input.signal, other.signal] });

      expect(later.aborted).toBe(true);
      expect(later.reason).toBe(input.signal.reason);
      expect(already.reason).toBe(input.signal.reason);
    },
  );

  test('takes one input, a duplicated input and an empty list', () => {
    const input = new AbortController();
    const one = Cancellation.any({ signals: [input.signal] });
    const twice = Cancellation.any({ signals: [input.signal, input.signal] });
    const none = Cancellation.any({ signals: [] });
    let events = 0;
    twice.addEventListener('abort', () => {
      events += 1;
    });

    input.abort('gone');

    expect(one).not.toBe(input.signal);
    expect([one.reason, twice.reason, events]).toEqual(['gone', 'gone', 1]);
    expect(none.aborted).toBe(false);
  });

  test('keeps its reason when its own listener aborts another input', () => {
    const [first, second] = pair();
    const result = Cancellation.any({ signals: [first.signal, second.signal] });
    result.addEventListener('abort', () => {
      return second.abort('from the handler');
    });

    first.abort('first');

    expect(result.reason).toBe('first');
  });

  test('keeps its reason when an earlier listener of an input aborts another input', () => {
    const [first, second] = pair();
    const heard: { result?: AbortSignal; reason?: unknown } = {};
    first.signal.addEventListener('abort', () => {
      heard.reason = heard.result?.reason;
      second.abort('from the handler');
    });
    heard.result = Cancellation.any({ signals: [first.signal, second.signal] });

    first.abort('first');

    expect(heard.reason).toBe('first');
    expect(heard.result.reason).toBe('first');
  });

  test('aborts although an earlier listener of the input stops the event', () => {
    const input = new AbortController();
    input.signal.addEventListener('abort', (event) => {
      return event.stopImmediatePropagation();
    });
    const result = Cancellation.any({ signals: [input.signal] });

    input.abort('stopped');

    expect(result.reason).toBe('stopped');
  });

  test('ignores an abort event on an input that is not aborted', () => {
    const [first, second] = pair();
    const result = Cancellation.any({ signals: [first.signal, second.signal] });

    first.signal.dispatchEvent(new Event('abort'));

    expect(result.aborted).toBe(false);

    first.abort('for real');

    expect(result.reason).toBe('for real');
  });

  test('follows a result that is itself an input', () => {
    const [first, second] = pair();
    const inner = Cancellation.any({ signals: [first.signal] });
    const outer = Cancellation.any({ signals: [inner, second.signal] });

    first.abort('deep');

    expect(outer.reason).toBe('deep');
  });

  test('aborts by a timeout that only the result still refers to, also after a collection', async () => {
    const caller = new AbortController();
    const results = Array.from({ length: 200 }, () => {
      return Cancellation.any({ signals: [caller.signal, AbortSignal.timeout(60)] });
    });

    for (let round = 0; round < 5; round += 1) {
      Bun.gc(true);
      await Bun.sleep(5);
    }

    await Bun.sleep(80);

    expect(
      results.filter((result) => {
        return result.reason?.name === 'TimeoutError';
      }),
    ).toHaveLength(200);
  });

  test.each(['a live caller', 'a caller nothing refers to', 'no caller'])(
    'aborts by its timeout and is heard after a collection, with %s',
    async (shape) => {
      const live = new AbortController();
      const callers = new Map<string, () => AbortSignal[]>([
        [
          'a live caller',
          () => {
            return [live.signal];
          },
        ],
        [
          'a caller nothing refers to',
          () => {
            return [new AbortController().signal];
          },
        ],
        [
          'no caller',
          () => {
            return [];
          },
        ],
      ]);
      let heard = 0;

      const start = () => {
        const signals = [AbortSignal.timeout(40), ...(callers.get(shape)?.() ?? [])];
        Cancellation.any({ signals }).addEventListener('abort', () => {
          heard += 1;
        });
      };

      for (let index = 0; index < 200; index += 1) {
        start();
      }

      Bun.gc(true);
      await Bun.sleep(100);

      expect(heard).toBe(200);
    },
  );

  test('stays as it ended when a long-lived input aborts after the timeout', async () => {
    const caller = new AbortController();
    const result = Cancellation.any({ signals: [caller.signal, AbortSignal.timeout(20)] });
    let events = 0;
    result.addEventListener('abort', () => {
      events += 1;
    });

    await Bun.sleep(60);
    caller.abort('after the end');

    expect(result.reason).toMatchObject({ name: 'TimeoutError' });
    expect(events).toBe(1);
  });
});
