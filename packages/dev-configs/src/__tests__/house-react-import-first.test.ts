import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReactImportFirstRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const NAME = ReactImportFirstRule.NAME;

const RULES = { [NAME]: 'error' };

const lintFix = (opts: { path: string; code: string; fix?: boolean }) => {
  const result = LintFixture.run({
    files: { [opts.path]: opts.code },
    rules: RULES,
    isolated: true,
    fix: opts.fix ?? true,
  });

  return {
    findings: result.findings[opts.path] ?? [],
    fixed: result.fixed[opts.path],
    remaining: result.remaining[opts.path] ?? [],
  };
};

const REACT = "import React from 'react';";

describe('@venizia/react-import-first: reported and fixed', () => {
  const CASES: Array<[string, string, string]> = [
    [
      'an import above React moves React to the top, with a blank line below',
      `import { a } from './a';\n${REACT}\n\nexport const b = a;\n`,
      `${REACT}\n\nimport { a } from './a';\n\nexport const b = a;\n`,
    ],
    [
      'a namespace import of React counts',
      "import { a } from './a';\nimport * as React from 'react';\n\nexport const b = a;\n",
      "import * as React from 'react';\n\nimport { a } from './a';\n\nexport const b = a;\n",
    ],
    [
      'a directive stays above React',
      `'use client';\nimport { a } from './a';\n${REACT}\n\nexport const b = a;\n`,
      `'use client';\n${REACT}\n\nimport { a } from './a';\n\nexport const b = a;\n`,
    ],
    [
      'a blank line is added below React',
      `${REACT}\nimport { a } from './a';\n\nexport const b = a;\n`,
      `${REACT}\n\nimport { a } from './a';\n\nexport const b = a;\n`,
    ],
    [
      'a side-effect import in a test file may come first, and React still needs its blank line',
      `import './setup';\n${REACT}\nimport { a } from './a';\n`,
      `import './setup';\n${REACT}\n\nimport { a } from './a';\n`,
    ],
  ];

  for (const [title, code, expected] of CASES) {
    test(title, () => {
      const path = title.startsWith('a side-effect') ? 'src/__tests__/a.test.tsx' : 'src/a.tsx';
      const result = lintFix({ path, code, fix: false });
      expect(result.findings).toHaveLength(1);

      const fixed = lintFix({ path, code });
      expect(fixed.fixed).toBe(expected);
      expect(fixed.remaining).toEqual([]);
    });
  }
});

describe('@venizia/react-import-first: not reported', () => {
  const CLEAN: Array<[string, string, string]> = [
    ['React first, blank line below', 'src/a.tsx', `${REACT}\n\nimport { a } from './a';\n`],
    ['no React import', 'src/a.tsx', "import { a } from './a';\nimport { b } from 'react';\n"],
    [
      'a type-only React import anywhere',
      'src/a.tsx',
      "import { a } from './a';\nimport type React from 'react';\n",
    ],
    [
      'named imports of react only',
      'src/a.tsx',
      "import { a } from './a';\nimport { useState } from 'react';\n",
    ],
    ['React is the last line of the file', 'src/a.tsx', `${REACT}\n`],
    [
      'a test file with a side-effect import first',
      'src/__tests__/a.test.tsx',
      `import './setup';\n\n${REACT}\n\nexport {};\n`,
    ],
  ];

  for (const [title, path, code] of CLEAN) {
    test(title, () => {
      expect(lintFix({ path, code, fix: false }).findings).toEqual([]);
    });
  }
});

describe('@venizia/react-import-first: what the fix refuses', () => {
  test('a side-effect import between the first statement and React is not crossed, in a test file too', () => {
    const code = `import { a } from './a';\nimport './setup';\n${REACT}\n\nexport const b = a;\n`;
    const result = lintFix({ path: 'src/__tests__/a.test.tsx', code });

    expect(result.fixed).toBe(code);
    expect(result.remaining).toHaveLength(1);
  });

  test('a side-effect import above React in a source file is reported and left alone', () => {
    const code = `import './polyfill';\n${REACT}\n\nexport {};\n`;
    const result = lintFix({ path: 'src/a.tsx', code });

    expect(result.fixed).toBe(code);
    expect(result.remaining).toHaveLength(1);
  });

  test('a comment directly above React would be left behind by a move, so the fix leaves the file alone', () => {
    const code = `import { a } from './a';\n// oxlint-disable-next-line no-unused-vars\n${REACT}\n\nexport const b = a;\n`;
    const result = lintFix({ path: 'src/a.tsx', code });

    expect(result.fixed).toBe(code);
    expect(result.remaining).toHaveLength(1);
  });

  test('a comment after React on its line is not split from it by the blank line', () => {
    const code = `${REACT} // the runtime\nimport { a } from './a';\n`;
    const result = lintFix({ path: 'src/a.tsx', code });

    expect(result.fixed).toBe(code);
    expect(result.remaining).toHaveLength(1);
  });

  test('the fixed text is clean on a second pass', () => {
    const first = lintFix({
      path: 'src/a.tsx',
      code: `import { a } from './a';\n${REACT}\nexport const b = a;\n`,
    });
    const second = lintFix({ path: 'src/a.tsx', code: first.fixed ?? '', fix: false });

    expect(second.findings).toEqual([]);
  });
});

describe('@venizia/react-import-first: the presets', () => {
  test('the React preset reports it, the base preset does not', () => {
    const code = `import { a } from './a';\n${REACT}\n\nexport const b = a;\n`;

    const reported = (preset: 'base' | 'react') => {
      const result = LintFixture.run({ files: { 'src/a.tsx': code }, preset });

      return (result.findings['src/a.tsx'] ?? []).filter((finding) => {
        return finding.rule === NAME;
      });
    };

    expect(reported('react')).toHaveLength(1);
    expect(reported('base')).toEqual([]);
  });
});

describe('@venizia/react-import-first: siblings from react and the formatter', () => {
  test('the blank line follows the last of the react imports, which the formatter keeps together', () => {
    const code = `${REACT}\nimport type { ReactNode } from 'react';\nimport { a } from './a';\n\nexport const b = a;\n`;
    const fixed = lintFix({ path: 'src/a.tsx', code });

    expect(fixed.fixed).toBe(
      `${REACT}\nimport type { ReactNode } from 'react';\n\nimport { a } from './a';\n\nexport const b = a;\n`,
    );
    expect(fixed.remaining).toEqual([]);
  });

  test('a react import above React is reported and moved below it: React is always first', () => {
    const code = `import type { ReactNode } from 'react';\n${REACT}\n\nimport { a } from './a';\n`;
    const result = lintFix({ path: 'src/a.tsx', code });

    expect(result.findings).toHaveLength(1);
    expect(result.fixed).toBe(
      `${REACT}\nimport type { ReactNode } from 'react';\n\nimport { a } from './a';\n`,
    );
    expect(result.remaining).toEqual([]);
  });
});

describe('@venizia/react-import-first: what the fix leaves alone', () => {
  const REFUSED: Array<[string, string]> = [
    [
      'a directive comment above the first statement',
      `// @ts-expect-error legacy\nimport { a } from './a';\n${REACT}\n\nexport const b = a;\n`,
    ],
    [
      'a file header above the first statement',
      `/** The header. */\nimport { a } from './a';\n${REACT}\n\nexport const b = a;\n`,
    ],
    [
      'a comment at the end of the React line',
      `import { a } from './a';\n${REACT} // the runtime\n\nexport const b = a;\n`,
    ],
    [
      'another statement on the line of React',
      `import { a } from './a'; ${REACT}\n\nexport const b = a;\n`,
    ],
  ];

  for (const [title, code] of REFUSED) {
    test(title, () => {
      const result = lintFix({ path: 'src/a.tsx', code });

      expect(result.fixed).toBe(code);
      expect(result.remaining.length).toBeGreaterThan(0);
    });
  }
});

/** The fmt.toml of this repository: it holds the import groups the formatter applies. */
const FMT_CONFIG = join(__dirname, '../../../../.configs/formatters/fmt.toml');

const format = (opts: { name: string; code: string }) => {
  const folder = mkdtempSync(join(tmpdir(), 'react-import-first-'));

  try {
    const file = join(folder, opts.name);
    writeFileSync(file, opts.code);

    const child = Bun.spawnSync({
      cmd: [process.execPath, `--config=${FMT_CONFIG}`, 'fmt', '--no-script', file],
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(child.exitCode, child.stderr.toString()).toBe(0);

    return readFileSync(file, 'utf8');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

describe('@venizia/react-import-first: lint --fix and bun fmt agree', () => {
  const SHAPES: Array<[string, string, string]> = [
    [
      'React after a local import',
      'src/a.tsx',
      `import { a } from './a';\n${REACT}\n\nexport const b = a;\n`,
    ],
    [
      'React with no blank line below',
      'src/a.tsx',
      `${REACT}\nimport { a } from './a';\n\nexport const b = a;\n`,
    ],
    [
      'React with a type import from react below it',
      'src/a.tsx',
      `${REACT}\nimport type { ReactNode } from 'react';\nimport { a } from './a';\n\nexport const b = a;\n`,
    ],
    [
      'a type import from react above React, and no blank line below',
      'src/a.tsx',
      `import type { ReactNode } from 'react';\n${REACT}\nimport { a } from './a';\n\nexport const b = a;\n`,
    ],
    [
      'a namespace import and a directive',
      'src/a.tsx',
      "'use client';\nimport { a } from './a';\nimport * as React from 'react';\n\nexport const b = a;\n",
    ],
    [
      'a test file with a side-effect import first',
      'src/__tests__/a.test.tsx',
      `import './setup';\n${REACT}\nimport { a } from './a';\n\nexport const b = a;\n`,
    ],
    ['React alone', 'src/a.tsx', `${REACT}\n`],
  ];

  for (const [title, path, code] of SHAPES) {
    test(title, () => {
      const linted = lintFix({ path, code });
      const formatted = format({ name: 'a.tsx', code: linted.fixed ?? '' });
      const again = lintFix({ path, code: formatted, fix: false });

      expect(again.findings).toEqual([]);
      expect(formatted).toBe(linted.fixed ?? '');
    });
  }
});
