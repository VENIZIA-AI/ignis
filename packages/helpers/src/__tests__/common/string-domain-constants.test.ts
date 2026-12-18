import { describe, expect, test } from 'bun:test';
import { type IFieldMapping } from '#src/common/types/index';
import { AESAlgorithms, type AESAlgorithmType } from '#src/modules/crypto/algorithms/aes.algorithm';
import { PinoFrequencies, type TFrequency } from '#src/modules/logger/pino/common/index';
import { type TFetcherVariant } from '#src/modules/network/http-request/common/index';
import { type ITCPSocketClient } from '#src/modules/network/tcp-socket/index';
import { type TBullQueueRole } from '#src/modules/queue/common/index';
import {
  TemporalNameWidths,
  TemporalWrittenDateStyles,
} from '#src/modules/temporal/common/constants';
import { PatternTokens, type TPatternToken } from '#src/modules/temporal/pattern/common/index';
import { ContentDispositionTypes } from '#src/common/constants/content-disposition';

/**
 * Each string domain that used to be a raw literal union is a const class now. The values are the
 * same, so a consumer that writes the literal keeps compiling: the literals below are assigned to the
 * public types on purpose.
 */
describe('string domains as const classes', () => {
  const domains = [
    { name: 'AESAlgorithms', domain: AESAlgorithms, values: ['aes-256-cbc', 'aes-256-gcm'] },
    { name: 'PinoFrequencies', domain: PinoFrequencies, values: ['hourly', 'daily'] },
    {
      name: 'ContentDispositionTypes',
      domain: ContentDispositionTypes,
      values: ['attachment', 'inline'],
    },
    { name: 'TemporalNameWidths', domain: TemporalNameWidths, values: ['narrow', 'short', 'long'] },
    {
      name: 'TemporalWrittenDateStyles',
      domain: TemporalWrittenDateStyles,
      values: ['numeric', 'long'],
    },
  ];

  for (const { name, domain, values } of domains) {
    test(`${name} holds exactly its old literals and validates them`, () => {
      expect<string[]>([...domain.values()]).toEqual(values);

      for (const value of values) {
        expect(domain.isValid(value)).toBe(true);
      }

      expect(domain.isValid('nope')).toBe(false);
      expect(domain.isValid('')).toBe(false);
    });
  }

  test('PatternTokens holds the 27 tokens the dialect documents', () => {
    const documented =
      'YYYY YY MM M DD D HH H mm m ss s SSS Z ZZ MMMM MMM dddd ddd dd A a hh h LL L Q'.split(' ');

    expect([...PatternTokens.SCHEME_SET].sort()).toEqual([...documented].sort());
    expect(PatternTokens.WRITE_ONLY_SET.size).toBe(12);
    expect(PatternTokens.isValid('YYYY')).toBe(true);
    expect(PatternTokens.isValid('yyyy')).toBe(false);
  });

  test('the public types still accept the plain literals', () => {
    const mapping: IFieldMapping = { name: 'tags', type: 'strings' };
    const algorithm: AESAlgorithmType = 'aes-256-gcm';
    const frequency: TFrequency = 'hourly';
    const variant: TFetcherVariant = 'axios';
    const role: TBullQueueRole = 'worker';
    const token: TPatternToken = 'MMMM';
    const state: ITCPSocketClient<unknown>['state'] = 'authenticating';

    expect([mapping.type, algorithm, frequency, variant, role, token, state]).toEqual([
      'strings',
      'aes-256-gcm',
      'hourly',
      'axios',
      'worker',
      'MMMM',
      'authenticating',
    ]);
  });
});
