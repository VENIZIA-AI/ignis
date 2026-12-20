import { describe, expect, test } from 'bun:test';
import { NoUnitSuffixedQuantityRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const CASES = {
  interface: 'export interface IOptions { timeoutMs?: number }',
  type: 'export type TOptions = { ttlSeconds: number | undefined }',
  class: 'export class A { maxBytes: number; protected readonly delayMs = 1 }',
  readonlyArray: 'export interface IOptions { scheduleMs?: readonly number[] }',
  array: 'export interface IOptions { scheduleMs?: number[] }',
  bare: 'export interface IOptions { ms: number; secs?: number; retryWindow?: number }',
  screaming:
    'export class A { static readonly GRACE_MS = 1_000; static readonly MAX_SECONDS: number = 5 }',
  timeWord: 'export interface IOptions { delay?: number; idleTimeout?: number; maxAge?: number }',
  parameterFunction: 'export const run = (opts: { timeoutMs: number }) => opts;',
  parameterMethod: 'export class A { run(opts: { timeoutMs: number }) { return opts; } }',
  alone: [
    'export interface IOptions {',
    '  timeout?: IDuration;',
    '  maxSize?: ISize;',
    '  atEpochSec: number;',
    '  expireAt: number;',
    '  offsetMinutes: number;',
    '  retries: number;',
    '}',
  ].join('\n'),
  privateMember: 'export class A { private timeoutMs: number; #delayMs: number }',
  privateMethod: 'export class A { private run(opts: { timeoutMs: number }) { return opts; } }',
  notExported: 'interface IOptions { timeoutMs: number }',
  insideBody: 'export const run = () => { type T = { timeoutMs: number }; return 1; };',
};

const run = (opts: { codes: Record<string, string>; allowed?: string }) => {
  return LintFixture.named({
    codes: opts.codes,
    rules: {
      [NoUnitSuffixedQuantityRule.NAME]: NoUnitSuffixedQuantityRule.build({
        allowed: opts.allowed,
      }),
    },
    isolated: true,
  });
};

const result = run({ codes: CASES });

const allowedResult = run({
  codes: {
    window: 'export interface I { windowMs: number }',
    other: 'export interface I { offsetMinutes: number; timeoutMs: number }',
  },
  allowed: '^window',
});

const flagged = (opts: { name: string; from?: typeof result }) => {
  return (opts.from ?? result)(opts.name).findings.filter((finding) => {
    return finding.rule === NoUnitSuffixedQuantityRule.NAME;
  });
};

describe('@venizia/no-unit-suffixed-quantity', () => {
  test('reports a unit-suffixed number in an exported interface, type and class', () => {
    expect(flagged({ name: 'interface' })).toHaveLength(1);
    expect(flagged({ name: 'type' })).toHaveLength(1);
    expect(flagged({ name: 'class' })).toHaveLength(2);
    expect(flagged({ name: 'readonlyArray' })).toHaveLength(1);
    expect(flagged({ name: 'array' })).toHaveLength(1);
  });

  test('reports a bare unit word, a SCREAMING_CASE constant and a window', () => {
    expect(flagged({ name: 'bare' })).toHaveLength(3);
    expect(flagged({ name: 'screaming' })).toHaveLength(2);
  });

  test('reports a time word with no unit in its name', () => {
    expect(flagged({ name: 'timeWord' })).toHaveLength(3);
  });

  test('reports a quantity inside a parameter object of an exported function or public method', () => {
    expect(flagged({ name: 'parameterFunction' })).toHaveLength(1);
    expect(flagged({ name: 'parameterMethod' })).toHaveLength(1);
  });

  test('leaves an IDuration, an ISize, a count and a point in time alone', () => {
    expect(flagged({ name: 'alone' })).toHaveLength(0);
  });

  test('leaves a private member, a non-exported declaration and a type inside a body alone', () => {
    expect(flagged({ name: 'privateMember' })).toHaveLength(0);
    expect(flagged({ name: 'privateMethod' })).toHaveLength(0);
    expect(flagged({ name: 'notExported' })).toHaveLength(0);
    expect(flagged({ name: 'insideBody' })).toHaveLength(0);
  });

  test('allowed replaces the default pattern', () => {
    expect(flagged({ name: 'window', from: allowedResult })).toHaveLength(0);
    expect(flagged({ name: 'other', from: allowedResult })).toHaveLength(2);
  });
});
