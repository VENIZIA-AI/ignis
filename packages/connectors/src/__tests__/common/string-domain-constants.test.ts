import { describe, expect, test } from 'bun:test';
import { HTTPReadShapes } from '#src/http/common/constants';
import { BigIntModes } from '#src/relational/postgres/models/common/constants';
import type { TEnricherIdSample } from './string-domain-constants.type.ts';

/**
 * Each string domain that used to be a raw literal union is a const class now. The values are the
 * same, so a consumer that writes the literal keeps compiling (see the types file next to this test).
 */
describe('string domains as const classes', () => {
  const domains = [
    { name: 'HTTPReadShapes', domain: HTTPReadShapes, values: ['list', 'one'] },
    { name: 'BigIntModes', domain: BigIntModes, values: ['number', 'bigint'] },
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

  test('the public option types still accept the plain literals', () => {
    const sample: TEnricherIdSample = {
      polymorphicIdType: 'string',
      dataType: 'number',
      mode: 'bigint',
    };

    expect(sample).toEqual({ polymorphicIdType: 'string', dataType: 'number', mode: 'bigint' });
  });
});
