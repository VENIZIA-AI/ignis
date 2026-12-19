import { afterAll, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { GitFixture } from './git-fixture';

const SCRATCH = join(__dirname, '../../../../.agents/local/tmp');

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe('GitFixture', () => {
  test('makes the folder a repository of its own', () => {
    mkdirSync(SCRATCH, { recursive: true });
    const root = mkdtempSync(join(SCRATCH, 'git-fixture-'));
    folders.push(root);

    GitFixture.init({ root });

    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(realpathSync(top.trim())).toBe(realpathSync(root));
  });

  test('positive control: a folder that does not exist throws, so git never falls back to the checkout', () => {
    const missing = join(SCRATCH, 'git-fixture-missing');

    expect(() => {
      return GitFixture.init({ root: missing });
    }).toThrow();
  });
});
