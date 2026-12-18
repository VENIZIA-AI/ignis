import { SequentialQueueHelper } from '#src/modules/queue/index';
import { Execution } from '#src/modules/execution/index';
import { describe, expect, test } from 'bun:test';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DurationUnits, type IDuration } from '#src/common/constants/duration';

const millis = (value: number): IDuration => {
  return { value, unit: DurationUnits.MILLISECOND };
};

const request = new AsyncLocalStorage<string>();

/** A queue that records, for each element, the context its handlers see before and after an await. */
const buildQueue = (opts?: { autoDispatch: boolean }) => {
  const seen: string[] = [];

  const record = (step: string, payload: string) => {
    seen.push(`${step} ${payload}=${request.getStore() ?? 'none'}`);
  };

  const queue = new SequentialQueueHelper<string>({
    identifier: 'context',
    autoDispatch: opts?.autoDispatch,
    onMessage: async ({ queueElement }) => {
      record('start', queueElement.payload);
      await Execution.sleep({ duration: millis(5) });
      record('end', queueElement.payload);
    },
    onDataDequeue: ({ queueElement }) => {
      return record('dequeued', queueElement.payload);
    },
  });

  return { queue, seen };
};

const expected = (payload: string, context: string) => {
  return [
    `start ${payload}=${context}`,
    `end ${payload}=${context}`,
    `dequeued ${payload}=${context}`,
  ];
};

describe('SequentialQueueHelper - each element runs in the context it was enqueued in', () => {
  test('two requests that enqueue in turn each see only their own', async () => {
    const { queue, seen } = buildQueue();

    await Promise.all([
      request.run('A', () => {
        return queue.enqueue('a1');
      }),
      request.run('B', () => {
        return queue.enqueue('b1');
      }),
      request.run('A', () => {
        return queue.enqueue('a2');
      }),
      request.run('B', () => {
        return queue.enqueue('b2');
      }),
    ]);
    await Execution.sleep({ duration: millis(60) });

    expect(seen).toEqual([
      ...expected('a1', 'A'),
      ...expected('b1', 'B'),
      ...expected('a2', 'A'),
      ...expected('b2', 'B'),
    ]);
  });

  test('an element enqueued outside any request sees none', async () => {
    const { queue, seen } = buildQueue();

    await request.run('A', () => {
      return queue.enqueue('a1');
    });
    await queue.enqueue('plain');
    await Execution.sleep({ duration: millis(40) });

    expect(seen).toEqual([...expected('a1', 'A'), ...expected('plain', 'none')]);
  });

  test('a queue dispatched later keeps each context', async () => {
    const { queue, seen } = buildQueue({ autoDispatch: false });

    await request.run('A', () => {
      return queue.enqueue('a1');
    });
    await request.run('B', () => {
      return queue.enqueue('b1');
    });
    request.run('C', () => {
      return queue.nextMessage();
    });
    await Execution.sleep({ duration: millis(40) });

    expect(seen.slice(0, 3)).toEqual(expected('a1', 'A'));
  });

  test('an element pushed straight into storage takes the context the queue was built in', async () => {
    const { queue, seen } = request.run('boot', () => {
      return buildQueue({ autoDispatch: false });
    });

    queue.storage.push({ isLocked: false, payload: 'direct' });
    request.run('C', () => {
      return queue.nextMessage();
    });
    await Execution.sleep({ duration: millis(40) });

    expect(seen).toEqual(expected('direct', 'boot'));
  });
});
