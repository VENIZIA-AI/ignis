import { expect, test } from 'bun:test';
import { Spawn } from '../../testing/spawn';

test('a child that outlives its bound is killed, and the call throws naming the command', () => {
  const started = performance.now();

  expect(() => {
    return Spawn.syncBounded({ cmd: ['sleep', '30'], timeout: 300 });
  }).toThrow('[Spawn.syncBounded] did not exit within 300 ms, killed | cmd: sleep 30');
  expect(performance.now() - started).toBeLessThan(5_000);
});

test('a child that exits in time returns its result', () => {
  const result = Spawn.syncBounded({ cmd: ['sh', '-c', 'echo ok; exit 3'] });

  expect(result.exitCode).toBe(3);
  expect(result.stdout.toString()).toBe('ok\n');
});

test('the command in the message is cut at 200 characters', () => {
  const long = 'x'.repeat(400);

  expect(() => {
    return Spawn.syncBounded({ cmd: ['sh', '-c', 'sleep 30', long], timeout: 200 });
  }).toThrow(/cmd: sh -c sleep 30 x{185}$/);
});
