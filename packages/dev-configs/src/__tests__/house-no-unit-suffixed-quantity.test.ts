import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { houseEslintPlugin, NoUnitSuffixedQuantityRule } from '../linters/house';

const flagged = (opts: { code: string; allowed?: string }) => {
  const { code, allowed } = opts;
  const messages = new Linter().verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { '@venizia': houseEslintPlugin },
        rules: { [NoUnitSuffixedQuantityRule.NAME]: NoUnitSuffixedQuantityRule.build({ allowed }) },
      },
    ],
    { filename: 'src/subject.ts' },
  );

  return messages.filter((message) => {
    return message.ruleId === NoUnitSuffixedQuantityRule.NAME;
  });
};

describe('@venizia/no-unit-suffixed-quantity', () => {
  test('reports a unit-suffixed number in an exported interface, type and class', () => {
    expect(flagged({ code: 'export interface IOptions { timeoutMs?: number }' })).toHaveLength(1);
    expect(
      flagged({ code: 'export type TOptions = { ttlSeconds: number | undefined }' }),
    ).toHaveLength(1);
    expect(
      flagged({
        code: 'export class A { maxBytes: number; protected readonly delayMs = 1 as number }',
      }),
    ).toHaveLength(1);
    expect(
      flagged({ code: 'export interface IOptions { scheduleMs?: readonly number[] }' }),
    ).toHaveLength(0);
    expect(flagged({ code: 'export interface IOptions { scheduleMs?: number[] }' })).toHaveLength(
      1,
    );
  });

  test('reports a time word with no unit in its name', () => {
    expect(
      flagged({
        code: 'export interface IOptions { delay?: number; idleTimeout?: number; maxAge?: number }',
      }),
    ).toHaveLength(3);
  });

  test('reports a quantity inside a parameter object of an exported function or public method', () => {
    expect(
      flagged({ code: 'export const run = (opts: { timeoutMs: number }) => opts;' }),
    ).toHaveLength(1);
    expect(
      flagged({ code: 'export class A { run(opts: { timeoutMs: number }) { return opts; } }' }),
    ).toHaveLength(1);
  });

  test('leaves an IDuration, an ISize, a count and a point in time alone', () => {
    const code = [
      'export interface IOptions {',
      '  timeout?: IDuration;',
      '  maxSize?: ISize;',
      '  tokenBytes?: number;',
      '  atEpochSec: number;',
      '  expireAt: number;',
      '  offsetMinutes: number;',
      '  retries: number;',
      '}',
    ].join('\n');

    expect(flagged({ code })).toHaveLength(0);
  });

  test('leaves a private member, a non-exported declaration and a type inside a body alone', () => {
    expect(
      flagged({ code: 'export class A { private timeoutMs: number; #delayMs: number }' }),
    ).toHaveLength(0);
    expect(
      flagged({
        code: 'export class A { private run(opts: { timeoutMs: number }) { return opts; } }',
      }),
    ).toHaveLength(0);
    expect(flagged({ code: 'interface IOptions { timeoutMs: number }' })).toHaveLength(0);
    expect(
      flagged({ code: 'export const run = () => { type T = { timeoutMs: number }; return 1; };' }),
    ).toHaveLength(0);
  });

  test('allowed replaces the default pattern', () => {
    expect(
      flagged({ code: 'export interface I { windowMs: number }', allowed: '^window' }),
    ).toHaveLength(0);
    expect(
      flagged({
        code: 'export interface I { offsetMinutes: number; timeoutMs: number }',
        allowed: '^window',
      }),
    ).toHaveLength(2);
  });
});
