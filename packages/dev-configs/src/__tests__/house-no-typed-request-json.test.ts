import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { houseConfigs } from './support/flat-configs';

const RULE = '@venizia/no-typed-request-json';

const flagged = (code: string) => {
  return new Linter()
    .verify(
      code,
      [{ files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } }, ...houseConfigs],
      {
        filename: 'src/subject.ts',
      },
    )
    .filter((message) => {
      return message.ruleId === RULE;
    });
};

describe('@venizia/no-typed-request-json', () => {
  test('reports req.json with a type argument, on a context or a bare req', () => {
    expect(flagged(`const body = await context.req.json<{ a: number }>();`)).toHaveLength(1);
    expect(flagged(`const body = await req.json<Body>();`)).toHaveLength(1);
  });

  test('lets req.json without a type argument, valid(), and other .json calls through', () => {
    expect(flagged(`const body = await context.req.json();`)).toHaveLength(0);
    expect(flagged(`const body = context.req.valid<Body>('json');`)).toHaveLength(0);
    expect(flagged(`const body = await response.json<Body>();`)).toHaveLength(0);
  });
});
