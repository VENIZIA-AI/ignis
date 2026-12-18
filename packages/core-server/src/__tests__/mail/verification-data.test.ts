import { DefaultVerificationDataGenerator } from '#src/components/mail/services/generators/verification-data';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, test } from 'bun:test';

const realNow = Date.now;

afterEach(() => {
  Date.now = realNow;
});

describe('DefaultVerificationDataGenerator', () => {
  test('the code expires after its minutes and the token after its hours, counted from now', () => {
    const now = Date.parse('2026-12-12T00:00:00.000Z');

    Date.now = () => {
      return now;
    };

    const generator = new DefaultVerificationDataGenerator(
      {
        generateCode: () => {
          return '123456';
        },
      },
      {
        generateToken: () => {
          return 'token';
        },
      },
    );

    const data = generator.generateVerificationData({
      codeLength: 6,
      tokenLength: 32,
      codeExpiry: { value: 10, unit: DurationUnits.MINUTE },
      tokenExpiry: { value: 24, unit: DurationUnits.HOUR },
    });

    expect(data.codeExpiresAt).toBe('2026-12-12T00:10:00.000Z');
    expect(data.tokenExpiresAt).toBe('2026-12-13T00:00:00.000Z');
    expect(data.verificationCode).toBe('123456');
    expect(data.codeAttempts).toBe(0);
  });
});
