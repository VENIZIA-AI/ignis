import { Glob } from 'bun';
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { ClassRenameTable } from '../cli/codemod/class-renames';

const PACKAGES_ROOT = join(__dirname, '../../..');

const declared = async () => {
  const names = new Set<string>();
  const pattern =
    /export\s+(?:declare\s+)?(?:abstract\s+)?(?:class|const|enum|function|interface|type)\s+([A-Za-z0-9_]+)/g;

  const files = [...new Glob('*/src/**/*.ts').scanSync(PACKAGES_ROOT)];

  for (const file of files) {
    if (file.includes('__tests__') || file.endsWith('.test.ts')) {
      continue;
    }

    const text = await Bun.file(join(PACKAGES_ROOT, file)).text();

    const matches = [...text.matchAll(pattern)];

    for (const match of matches) {
      names.add(match[1]);
    }
  }

  return names;
};

describe('the class-renames table', () => {
  test('every newName is a name some package declares', async () => {
    const names = await declared();
    const missing = ClassRenameTable.ROWS.filter((row) => {
      return !names.has(row.newName);
    }).map((row) => {
      return `${row.oldName} -> ${row.newName}`;
    });

    expect(missing).toEqual([]);
  });
});
