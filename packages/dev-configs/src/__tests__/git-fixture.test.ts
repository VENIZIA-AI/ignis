import { afterAll, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GitFixture } from './git-fixture';

const SCRATCH = join(__dirname, '../../../../.agents/local/tmp');

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) {
    rmSync(folder, { recursive: true, force: true });
  }
});

const makeFolder = (): string => {
  mkdirSync(SCRATCH, { recursive: true });
  const folder = mkdtempSync(join(SCRATCH, 'git-fixture-'));
  folders.push(folder);

  return folder;
};

/** A second, throwaway repository: what an inherited variable or a stray `.git` file points at. */
const makeDecoy = (): string => {
  const decoy = makeFolder();
  execFileSync('git', ['init', '-q'], { cwd: decoy });

  return decoy;
};

describe('GitFixture', () => {
  test('makes the folder a repository of its own', () => {
    const root = makeFolder();

    GitFixture.init({ root });

    const gitDir = execFileSync('git', ['rev-parse', '--absolute-git-dir'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(realpathSync(gitDir.trim())).toBe(realpathSync(join(root, '.git')));
  });

  test('positive control: a folder that does not exist throws, so git never falls back to the checkout', () => {
    expect(() => {
      return GitFixture.init({ root: join(SCRATCH, 'git-fixture-missing') });
    }).toThrow();
  });

  test('positive control: an inherited GIT_DIR throws before git runs, and the other repository is untouched', () => {
    const decoy = makeDecoy();
    const before = readdirSync(join(decoy, '.git')).sort();
    const root = makeFolder();
    const saved = process.env.GIT_DIR;
    process.env.GIT_DIR = join(decoy, '.git');

    try {
      expect(() => {
        return GitFixture.init({ root });
      }).toThrow(/GIT_DIR/);
    } finally {
      if (saved === undefined) {
        delete process.env.GIT_DIR;
      } else {
        process.env.GIT_DIR = saved;
      }
    }

    expect(readdirSync(join(decoy, '.git')).sort()).toEqual(before);
  });

  test('positive control: a .git file that points at another repository throws', () => {
    const decoy = makeDecoy();
    const root = makeFolder();
    writeFileSync(join(root, '.git'), `gitdir: ${join(decoy, '.git')}\n`);

    expect(() => {
      return GitFixture.init({ root });
    }).toThrow(/did not make/);
  });
});
