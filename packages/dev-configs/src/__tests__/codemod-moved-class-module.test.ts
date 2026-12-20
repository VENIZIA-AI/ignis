import { describe, expect, test } from 'bun:test';
import ts from 'typescript';
import {
  ALL_MAPPINGS,
  NamespaceFunction,
  NamespaceFunctionsReverse,
} from '../cli/codemod/namespace-functions';

/** `ApplicationError.throwNotSupported` takes no `logger`, so a call of the old `throwNotSupported` is changed by hand: the codemod lists it and leaves it. */
const lines = (...rows: string[]) => {
  return `${rows.join('\n')}\n`;
};

const options = { typescript: ts, fileName: 'a.ts', mappings: ALL_MAPPINGS };

const forward = (source: string) => {
  return NamespaceFunction.rewrite({ ...options, source });
};

const reverse = (source: string) => {
  return NamespaceFunctionsReverse.rewrite({ ...options, source });
};

const reasons = (result: { reports: Array<{ reason: string }> }) => {
  return result.reports
    .map((report) => {
      return report.reason;
    })
    .join('\n');
};

const OLD_IMPORT = "import { throwNotSupported } from '@venizia/ignis';";

const NEW_IMPORT = "import { ApplicationError } from '@venizia/ignis-helpers/core';";

/** What a person is told to write: a form that compiles, with what to keep and what to remove. */
const ADVICE = 'ApplicationError.throwNotSupported({ scope, feature }) without logger';

const calls: Array<[string, string[]]> = [
  ['inline options', ["throwNotSupported({ scope: 's', feature: 'f', logger });"]],
  ['options in a variable', ['throwNotSupported(opts);']],
  ['spread options', ["throwNotSupported({ ...base, feature: 'f' });"]],
];

describe('namespace-functions: throwNotSupported is changed by hand', () => {
  test.each(calls)('forward lists and leaves a call with %s', (_label, call) => {
    for (const module of ['@venizia/ignis', '@venizia/ignis-kernel/repository']) {
      const source = lines(`import { throwNotSupported } from '${module}';`, ...call);
      const result = forward(source);

      expect(result.output).toBe(source);
      expect(reasons(result)).toContain(`by hand as ${ADVICE}`);
    }
  });

  test('forward lists a stored function with the same advice', () => {
    const source = lines(OLD_IMPORT, 'const refuse = throwNotSupported;');
    const result = forward(source);

    expect(result.output).toBe(source);
    expect(reasons(result)).toContain(`by hand to ${ADVICE}`);
  });

  test.each([
    ['inline options', "ApplicationError.throwNotSupported({ scope: 's', feature: 'f' });"],
    ['options in a variable', 'ApplicationError.throwNotSupported(opts);'],
    ['spread options', "ApplicationError.throwNotSupported({ ...base, feature: 'f' });"],
  ])('reverse lists and leaves a call with %s', (_label, call) => {
    const source = lines(NEW_IMPORT, call);
    const result = reverse(source);

    expect(result.output).toBe(source);
    expect(reasons(result)).toContain('throwNotSupported');
  });

  test.each([
    ['declares its own ApplicationError', 'class ApplicationError {}'],
    ['imports it from the helpers', NEW_IMPORT],
  ])('a file that %s is listed and left', (_label, own) => {
    const source = lines(
      own,
      OLD_IMPORT,
      "throwNotSupported({ scope: 's', feature: 'f', logger });",
    );
    const result = forward(source);

    expect(result.output).toBe(source);
    expect(reasons(result)).toContain('ApplicationError');
  });
});
