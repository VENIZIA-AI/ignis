import { expect, test } from 'bun:test';
import { join } from 'node:path';

const CLI = join(import.meta.dir, '..', 'cli', 'index.ts');

test('devz codemod exits 1 and says the codemods were removed and where to find them', () => {
  const child = Bun.spawnSync({
    cmd: [process.execPath, CLI, 'codemod'],
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const output = `${child.stdout.toString()}${child.stderr.toString()}`;

  expect(child.exitCode).toBe(1);
  expect(output).toContain('removed in 0.5.2');
  expect(output).toContain('@venizia/dev-configs 0.5.1');
});
