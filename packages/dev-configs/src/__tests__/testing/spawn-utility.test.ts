import { expect, test } from 'bun:test';
import { SpawnUtility } from '../../testing/spawn.utility';

test('a child that outlives its bound is killed, and the call throws naming the command', () => {
  const started = performance.now();

  expect(() => {
    return SpawnUtility.spawnSyncBounded({ cmd: ['sleep', '30'], timeout: 300 });
  }).toThrow('[SpawnUtility.spawnSyncBounded] did not exit within 300 ms, killed | cmd: sleep 30');
  expect(performance.now() - started).toBeLessThan(5_000);
});

test('a child that exits in time returns its result', () => {
  const result = SpawnUtility.spawnSyncBounded({ cmd: ['sh', '-c', 'echo ok; exit 3'] });

  expect(result.exitCode).toBe(3);
  expect(result.stdout.toString()).toBe('ok\n');
});

test('the command in the message is cut at 200 characters', () => {
  const long = 'x'.repeat(400);

  expect(() => {
    return SpawnUtility.spawnSyncBounded({ cmd: ['sh', '-c', 'sleep 30', long], timeout: 200 });
  }).toThrow(/cmd: sh -c sleep 30 x{185}$/);
});
