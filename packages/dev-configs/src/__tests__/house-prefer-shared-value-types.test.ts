import { describe, expect, test } from 'bun:test';
import { PreferSharedValueTypesRule } from '../linters/house';
import { LintFixture } from './support/lint-fixture';

const result = LintFixture.named({
  codes: {
    promiseAfter: 'export type T = string | Promise<string>;',
    promiseBefore: 'export type T = Promise<string> | string;',
    voidMember: 'export interface I { binding(): void | Promise<void> }',
    generic: 'export type T<V> = V | Promise<V> | null;',
    array: 'export type T = Array<string> | Promise<Array<string>>;',
    resolver: 'export type T = string | (() => string);',
    resolverWithParameter: 'export type T = string | ((a: string) => string);',
    resolverOtherResult: 'export type T = string | (() => number);',
    differentTypes: 'export type T = string | Promise<number>;',
    lonePromise: 'export type T = Promise<string> | undefined;',
    declaration: 'export type TValueOrPromise<T> = T | Promise<T>;',
  },
  rules: { [PreferSharedValueTypesRule.NAME]: PreferSharedValueTypesRule.build() },
});

const flagged = (name: string) => {
  return result(name).findings.filter((finding) => {
    return finding.rule === PreferSharedValueTypesRule.NAME;
  });
};

describe('@venizia/prefer-shared-value-types', () => {
  test('reports X | Promise<X>, in any order, for void, generics and extra members', () => {
    for (const name of ['promiseAfter', 'promiseBefore', 'voidMember', 'generic', 'array']) {
      expect(flagged(name), name).toHaveLength(1);
    }
  });

  test('reports X | (() => X) as TValueOrResolver', () => {
    expect(flagged('resolver')).toHaveLength(1);
    expect(flagged('resolverWithParameter')).toHaveLength(0);
    expect(flagged('resolverOtherResult')).toHaveLength(0);
  });

  test('leaves different types, a lone Promise and the TValueOr declaration alone', () => {
    expect(flagged('differentTypes')).toHaveLength(0);
    expect(flagged('lonePromise')).toHaveLength(0);
    expect(flagged('declaration')).toHaveLength(0);
  });
});
