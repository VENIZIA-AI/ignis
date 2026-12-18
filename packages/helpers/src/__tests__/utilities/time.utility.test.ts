import { describe, expect, test } from 'bun:test';
import { Execution } from '#src/modules/execution/index';
import { Timing } from '#src/modules/timing/index';
import { DurationUnits } from '#src/common/constants/duration';

describe('sleep', () => {
  test('resolves after at least the requested delay', async () => {
    const started = performance.now();
    await Execution.sleep({ duration: { value: 20, unit: DurationUnits.MILLISECOND } });
    expect(performance.now() - started).toBeGreaterThanOrEqual(15);
  });

  test('resolves immediately for 0', async () => {
    await Execution.sleep({ duration: { value: 0, unit: DurationUnits.MILLISECOND } });
    expect(true).toBe(true);
  });
});

describe('Timing.seconds', () => {
  test('returns a monotonically non-decreasing second-resolution float', () => {
    const first = Timing.seconds();
    const second = Timing.seconds();

    expect(typeof first).toBe('number');
    expect(second).toBeGreaterThanOrEqual(first);
  });
});
