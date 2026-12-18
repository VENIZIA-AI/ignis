import { describe, expect, test } from 'bun:test';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { SharedBFFTransport } from '#src/transport/shared/index';
import { WorkerBFFTransport } from '#src/transport/worker';
import type { ISharedBFFTransportOptions } from '#src/transport/shared/index';
import { DEFAULT_TIMEOUT } from '#src/transport/shared/common/constants';

const fakeWorker = (): Worker => {
  return new EventTarget() as unknown as Worker;
};

const readMs = (transport: object): unknown => {
  return Reflect.get(transport, 'timeoutMs');
};

describe('transport timeout', () => {
  test('the default is 30 s', () => {
    expect(DEFAULT_TIMEOUT).toEqual({ value: 30, unit: DurationUnits.SECOND });
    expect(readMs(new WorkerBFFTransport({ worker: fakeWorker() }))).toBe(30_000);
  });

  test('value and unit become the milliseconds the timer gets', () => {
    const transport = new WorkerBFFTransport({
      worker: fakeWorker(),
      timeout: { value: 2, unit: DurationUnits.MINUTE },
    });

    expect(readMs(transport)).toBe(120_000);
  });

  test('a negative duration is refused naming the option', () => {
    expect(() => {
      return new WorkerBFFTransport({
        worker: fakeWorker(),
        timeout: { value: -1, unit: DurationUnits.SECOND },
      });
    }).toThrow('WorkerBFFTransport.timeout');
  });

  test('the old timeoutMs key is refused by the types', () => {
    // @ts-expect-error timeoutMs was renamed timeout
    const options: Partial<ISharedBFFTransportOptions> = { timeoutMs: 1 };
    // @ts-expect-error timeoutMs was renamed timeout
    const worker = new WorkerBFFTransport({ worker: fakeWorker(), timeoutMs: 1 });

    expect(options).toBeDefined();
    expect(worker).toBeDefined();
    expect(SharedBFFTransport).toBeDefined();
  });
});
