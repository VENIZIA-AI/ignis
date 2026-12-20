import { describe, expect, test } from 'bun:test';
import { FrameworkAPIPatterns } from '../../../packages/dev-configs/dist/linters/house/framework-api-patterns.js';
import { HTTP } from '../../../packages/helpers/dist/esm/common/index.js';
import {
  ApplicationError,
  Cancellation,
  Execution,
  getError,
  Parser,
} from '../../../packages/helpers/dist/esm/core.js';
import { ApplicationEnvironment } from '../../../packages/helpers/dist/esm/index.js';

/**
 * The replacement a `FrameworkAPIPatterns` message names must exist, compile and answer what the message says. Each
 * proof below is the form from the message written as a call with real arguments: `bun check` type-checks it, the
 * test runs it against the built packages. A message that names a call this file does not prove fails the first test,
 * so a message cannot change without its proof. Not proven: `BrowserStorage`, `useStoredState` and `RuntimeConfig`
 * (ARDOR) and `NativeFetcher` (needs a network).
 */

const env = new ApplicationEnvironment({
  prefix: 'APP_ENV',
  envs: { APP_ENV_TEXT: 'value', APP_ENV_FLAG: 'yes', APP_ENV_BLANK: '   ' },
});

interface IProof {
  span: string;
  run: () => unknown;
  expected: unknown;
}

const PROOFS: Record<string, Array<IProof>> = {
  'application-error-instanceof': [
    {
      span: 'ApplicationError.isApplicationError(error)',
      run: () => {
        return [
          ApplicationError.isApplicationError(getError({ message: 'x' })),
          ApplicationError.isApplicationError(new Error('x')),
        ];
      },
      expected: [true, false],
    },
  ],
  'process-env': [
    {
      span: 'AppEnvs.get(key)',
      run: () => {
        return [env.get('APP_ENV_TEXT'), env.get('APP_ENV_MISSING')];
      },
      expected: ['value', undefined],
    },
  ],
  'env-boolean-comparison': [
    {
      span: 'AppEnvs.get(key, { transform: (raw) => (raw === undefined ? undefined : Parser.toBoolean({ input: raw, name: key })), defaultValue: false })',
      run: () => {
        const read = (key: string): boolean => {
          return env.get(key, {
            transform: (raw) => {
              return raw === undefined ? undefined : Parser.toBoolean({ input: raw, name: key });
            },
            defaultValue: false,
          });
        };

        const unsetDefaultsTrue: boolean = env.get('APP_ENV_MISSING', {
          transform: (raw) => {
            return raw === undefined
              ? undefined
              : Parser.toBoolean({ input: raw, name: 'APP_ENV_MISSING' });
          },
          defaultValue: true,
        });

        return [
          read('APP_ENV_FLAG'),
          read('APP_ENV_MISSING'),
          read('APP_ENV_BLANK'),
          unsetDefaultsTrue,
        ];
      },
      expected: [true, false, false, true],
    },
  ],
  'env-read-conversion': [
    {
      span: "AppEnvs.get(key, { defaultValue: 'localhost' })",
      run: () => {
        return [
          env.get('APP_ENV_MISSING', { defaultValue: 'localhost' }),
          env.get('APP_ENV_BLANK', { defaultValue: 'localhost' }),
        ];
      },
      expected: ['localhost', 'localhost'],
    },
    {
      span: 'AppEnvs.get(key, { transform: (raw) => Parser.toNumber({ input: raw }), defaultValue: 3000 })',
      run: () => {
        const port: number = env.get('APP_ENV_MISSING', {
          transform: (raw) => {
            return Parser.toNumber({ input: raw });
          },
          defaultValue: 3000,
        });

        return port;
      },
      expected: 3000,
    },
  ],
  'localhost-url': [
    {
      span: 'AppEnvs.getRequired(key)',
      run: () => {
        return env.getRequired('APP_ENV_TEXT');
      },
      expected: 'value',
    },
  ],
  'promise-race-timeout': [
    {
      span: 'Execution.withTimeout({ call, timeout })',
      run: () => {
        return Execution.withTimeout({
          call: () => {
            return 'done';
          },
          timeout: { value: 5, unit: 'second' },
        });
      },
      expected: 'done',
    },
  ],
  'parse-number': [
    {
      span: 'Parser.toNumber({ input })',
      run: () => {
        return Parser.toNumber({ input: '12.7' });
      },
      expected: 12.7,
    },
    {
      span: 'Parser.toInteger({ input })',
      run: () => {
        return Parser.toInteger({ input: '12.7' });
      },
      expected: 13,
    },
    {
      span: 'Math.trunc(Parser.toNumber({ input }))',
      run: () => {
        return Math.trunc(Parser.toNumber({ input: '12.7' }));
      },
      expected: 12,
    },
  ],
  'abort-signal-any': [
    {
      span: 'Cancellation.any({ signals })',
      run: () => {
        const first = new AbortController();
        const second = new AbortController();
        const signal = Cancellation.any({ signals: [first.signal, second.signal] });

        second.abort('stop');

        return [signal.aborted, signal.reason];
      },
      expected: [true, 'stop'],
    },
  ],
  'http-status-literal': [
    {
      span: 'HTTP.ResultCodes.RS_4.NotFound',
      run: () => {
        return HTTP.ResultCodes.RS_4.NotFound;
      },
      expected: 404,
    },
  ],
};

/** Named in a message and not run here: ARDOR is not a dependency of this repository's packages. */
const NOT_PROVEN = ['RuntimeConfig.getRequired({ key })'];

/** Every code span of a message that reads as a call on a class: `Name.member(...)`. */
const CALL_SPAN = /`([A-Z][A-Za-z]*\.[^`]*\([^`]*)`/g;

describe('the replacements the framework-api messages name', () => {
  test('every call a message names has a proof, and every proof is in its message', () => {
    for (const row of FrameworkAPIPatterns.TABLE) {
      const named = [...row.message.matchAll(CALL_SPAN)].map((match) => {
        return match[1];
      });
      const proven = (PROOFS[row.id] ?? []).map((proof) => {
        return proof.span;
      });

      for (const span of proven) {
        expect({ row: row.id, span, inMessage: row.message.includes(`\`${span}\``) }).toEqual({
          row: row.id,
          span,
          inMessage: true,
        });
      }

      // `AppEnvs.get(key)` in a message is a call; a form inside a longer span is proven by that span.
      expect({
        row: row.id,
        unproven: named.filter(
          (span) => !proven.includes(span ?? '') && !NOT_PROVEN.includes(span ?? ''),
        ),
      }).toEqual({
        row: row.id,
        unproven: [],
      });
    }
  });

  for (const [id, proofs] of Object.entries(PROOFS)) {
    for (const proof of proofs) {
      test(`${id}: ${proof.span}`, async () => {
        expect(await proof.run()).toEqual(proof.expected);
      });
    }
  }
});
