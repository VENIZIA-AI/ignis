import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { houseEslintPlugin, PreferSharedValueTypesRule } from '../linters/house';

const flagged = (code: string) => {
  const messages = new Linter().verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { '@venizia': houseEslintPlugin },
        rules: { [PreferSharedValueTypesRule.NAME]: PreferSharedValueTypesRule.build() },
      },
    ],
    { filename: 'src/subject.ts' },
  );

  return messages.filter((message) => {
    return message.ruleId === PreferSharedValueTypesRule.NAME;
  });
};

describe('@venizia/prefer-shared-value-types', () => {
  test('reports X | Promise<X>, in any order, for void, generics and extra members', () => {
    expect(flagged('export type T = string | Promise<string>;')).toHaveLength(1);
    expect(flagged('export type T = Promise<string> | string;')).toHaveLength(1);
    expect(flagged('export interface I { binding(): void | Promise<void> }')).toHaveLength(1);
    expect(flagged('export type T<V> = V | Promise<V> | null;')).toHaveLength(1);
    expect(flagged('export type T = Array<string> | Promise<Array<string>>;')).toHaveLength(1);
  });

  test('reports X | (() => X) as TValueOrResolver', () => {
    expect(flagged('export type T = string | (() => string);')).toHaveLength(1);
    expect(flagged('export type T = string | ((a: string) => string);')).toHaveLength(0);
    expect(flagged('export type T = string | (() => number);')).toHaveLength(0);
  });

  test('leaves different types, a lone Promise and the TValueOr declaration alone', () => {
    expect(flagged('export type T = string | Promise<number>;')).toHaveLength(0);
    expect(flagged('export type T = Promise<string> | undefined;')).toHaveLength(0);
    expect(flagged('export type TValueOrPromise<T> = T | Promise<T>;')).toHaveLength(0);
  });
});
