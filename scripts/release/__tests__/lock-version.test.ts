import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LockVersion } from '../lock-version';

const LOCK = [
  '{',
  '  "lockfileVersion": 1,',
  '  "workspaces": {',
  '    "": {',
  '      "name": "ignis",',
  '    },',
  '    "packages/kernel": {',
  '      "name": "@venizia/ignis-kernel",',
  '      "version": "0.5.0-20",',
  '      "dependencies": {',
  '        "@venizia/ignis-helpers": "workspace:*",',
  '      },',
  '    },',
  '    "packages/kernel-extra": {',
  '      "name": "@venizia/ignis-kernel-extra",',
  '      "version": "0.5.0-20",',
  '    },',
  '  },',
  '  "packages": {',
  '    "zod": ["zod@4.0.0", "", {}, "sha512-x"],',
  '  },',
  '}',
  '',
].join('\n');

describe('LockVersion.withVersion', () => {
  test('changes only the version of the named workspace', () => {
    const next = LockVersion.withVersion({ text: LOCK, dir: 'kernel', version: '0.5.0-21' });

    expect(next).toBe(
      LOCK.replace(
        '"version": "0.5.0-20",\n      "dependencies"',
        '"version": "0.5.0-21",\n      "dependencies"',
      ),
    );
    expect(next.split('\n').filter((line, index) => line !== LOCK.split('\n')[index])).toEqual([
      '      "version": "0.5.0-21",',
    ]);
  });

  test('is unchanged when the lock already holds the version', () => {
    expect(LockVersion.withVersion({ text: LOCK, dir: 'kernel', version: '0.5.0-20' })).toBe(LOCK);
  });

  test('refuses a workspace the lock does not list', () => {
    expect(() => LockVersion.withVersion({ text: LOCK, dir: 'boot', version: '0.5.0-1' })).toThrow(
      /packages\/boot/,
    );
  });

  test('refuses a workspace block without a version line', () => {
    const text = LOCK.replace(
      '      "version": "0.5.0-20",\n      "dependencies"',
      '      "dependencies"',
    );

    expect(() => LockVersion.withVersion({ text, dir: 'kernel', version: '0.5.0-21' })).toThrow(
      /version/,
    );
  });
});

describe('LockVersion.main', () => {
  test('writes bun.lock in the working directory', () => {
    const cwd = mkdtempSync(join(process.env.TMPDIR ?? '.agents/tmp', 'lock-version-'));
    writeFileSync(join(cwd, 'bun.lock'), LOCK);

    expect(LockVersion.main({ args: ['--dir', 'kernel', '--version', '0.5.0-21'], cwd })).toBe(0);
    expect(readFileSync(join(cwd, 'bun.lock'), 'utf8')).toContain('"version": "0.5.0-21"');
    rmSync(cwd, { recursive: true, force: true });
  });

  test('exits 2 without --dir or --version', () => {
    expect(LockVersion.main({ args: ['--dir', 'kernel'], cwd: '.' })).toBe(2);
  });
});
