import { describe, expect, test } from 'bun:test';
import { LintFixture } from './support/lint-fixture';

const RULE = '@venizia/no-typed-request-json';

const { findings } = LintFixture.run({
  rules: { '@venizia/no-typed-request-json': 'error' },
  files: {
    'src/context.ts': 'export const body = await context.req.json<{ a: number }>();\n',
    'src/bare.ts': 'export const body = await req.json<Body>();\n',
    'src/plain.ts': 'export const body = await context.req.json();\n',
    'src/valid.ts': "export const body = context.req.valid<Body>('json');\n",
    'src/other.ts': 'export const body = await response.json<Body>();\n',
  },
});

const flagged = (name: string) => {
  return (findings[`src/${name}.ts`] ?? []).filter((finding) => {
    return finding.rule === RULE;
  });
};

describe('@venizia/no-typed-request-json', () => {
  test('reports req.json with a type argument, on a context or a bare req', () => {
    expect(flagged('context')).toHaveLength(1);
    expect(flagged('bare')).toHaveLength(1);
  });

  test('lets req.json without a type argument, valid(), and other .json calls through', () => {
    expect(flagged('plain')).toHaveLength(0);
    expect(flagged('valid')).toHaveLength(0);
    expect(flagged('other')).toHaveLength(0);
  });
});
