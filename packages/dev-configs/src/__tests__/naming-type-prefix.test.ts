import { describe, expect, test } from 'bun:test';
import { NamingConventionRule } from '../linters/rules';
import { LintFixture } from './support/lint-fixture';

const ACCEPTED = [
  'type TUser = string;',
  'type T2fa = string;',
  'type UserType = string;',
  'interface IUser {}',
  'type ValueOptional<TValue> = TValue;',
  'type ValueOptionalExcept<TValue> = TValue;',
  'type PGliteCRUDRepository = object;',
  "declare module 'hono' { interface ContextVariableMap {} }",
  'declare global { interface Window {} }',
  'function f<Value>(value: Value) { return value; }',
  'class User {}',
];

const REPORTED: [code: string, name: string][] = [
  ['type User = string;', 'User'],
  ['type ValueOrPromise<TValue> = TValue;', 'ValueOrPromise'],
  ['type ValueOf<TValue> = TValue;', 'ValueOf'],
  ['type IUser = string;', 'IUser'],
  ['type Table = string;', 'Table'],
  ['type userType = string;', 'userType'],
  ['interface User {}', 'User'],
  ['interface Ifoo {}', 'Ifoo'],
  ['interface Item {}', 'Item'],
  ['interface TUser {}', 'TUser'],
];

const results = LintFixture.batch({
  codes: [
    ...ACCEPTED,
    ...REPORTED.map(([code]) => {
      return code;
    }),
  ],
  rules: { [NamingConventionRule.NAME]: NamingConventionRule.build() },
  isolated: true,
});

const messagesOf = (index: number) => {
  return (results[index]?.findings ?? []).map((finding) => {
    return finding.message;
  });
};

describe('NamingConventionRule: type aliases and interfaces', () => {
  test.each(
    ACCEPTED.map((code, index) => {
      return [code, index] as const;
    }),
  )('accepts %s', (_code, index) => {
    expect(messagesOf(index)).toEqual([]);
  });

  test.each(
    REPORTED.map(([code, name], index) => {
      return [code, name, ACCEPTED.length + index] as const;
    }),
  )('reports %s', (_code, name, index) => {
    const messages = messagesOf(index);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(`\`${name}\``);
  });
});
