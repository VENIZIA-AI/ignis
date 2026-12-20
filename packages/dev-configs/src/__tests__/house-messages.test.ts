import { describe, expect, test } from 'bun:test';
import { NoRestrictedPropertiesRule } from '../linters/rules';
import { LintFixture } from './support/lint-fixture';

const CASES: [ruleId: string, code: string, importLine: string][] = [
  [
    '@venizia/no-new-error',
    `export const fail = () => new Error('x');`,
    `import { getError } from '@venizia/ignis-helpers/core';`,
  ],
  [
    '@venizia/const-class-values',
    `export type TMode = 'read' | 'write';`,
    `import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';`,
  ],
  [
    '@venizia/no-silent-catch',
    `export const f = (g: () => void) => { try { g(); } catch {} };`,
    `import { LoggerFactory } from '@venizia/ignis-helpers/core';`,
  ],
  [
    '@venizia/no-silent-catch',
    `export const f = (p: Promise<void>) => p.catch(() => null);`,
    `import { LoggerFactory } from '@venizia/ignis-helpers/core';`,
  ],
];

const results = LintFixture.batch({
  codes: CASES.map(([, code]) => {
    return code;
  }),
});

/** A lint message says what to use and writes the line that imports it. */
describe('house messages write the framework import line', () => {
  test.each(
    CASES.map(([ruleId, , importLine], index) => {
      return [ruleId, importLine, index] as const;
    }),
  )('%s', (ruleId, importLine, index) => {
    const message = results[index]?.findings.find((finding) => {
      return finding.rule === ruleId;
    })?.message;

    expect(message).toContain(importLine);
  });

  test('no-silent-catch does not offer an eslint-disable', () => {
    const message = results[2]?.findings.find((finding) => {
      return finding.rule === '@venizia/no-silent-catch';
    })?.message;

    expect(message).toBeDefined();
    expect(message).not.toContain('eslint-disable');
  });

  test('randomUUID names the generator and its import', () => {
    expect(NoRestrictedPropertiesRule.SECURE_CONTEXT[0]?.message).toContain(
      `import { UUIDV4Generator } from '@venizia/ignis-helpers/uuid';`,
    );
  });
});
