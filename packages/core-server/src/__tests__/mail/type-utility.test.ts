import { MailGuard } from '#src/components/mail/common/guard';
import type { IMailTransport, TMailOptions } from '#src/components/mail/common/index';
import { describe, expect, test } from 'bun:test';

describe('MailGuard', () => {
  describe('isTransport', () => {
    const send = async () => {
      return { messageId: 'id' };
    };

    const verify = async () => {
      return true;
    };

    test('accepts send and verify, with close absent', () => {
      expect(MailGuard.isTransport({ send, verify })).toBe(true);
    });

    test('accepts a close function', () => {
      expect(MailGuard.isTransport({ send, verify, close: () => {} })).toBe(true);
    });

    test('refuses a close that is not a function', () => {
      expect(MailGuard.isTransport({ send, verify, close: 'nope' })).toBe(false);
    });

    test('refuses a missing send or verify', () => {
      expect(MailGuard.isTransport({ verify })).toBe(false);
      expect(MailGuard.isTransport({ send })).toBe(false);
      expect(MailGuard.isTransport({ send: 'x', verify })).toBe(false);
    });

    test('refuses a value that is not an object', () => {
      expect(MailGuard.isTransport(null)).toBe(false);
      expect(MailGuard.isTransport(undefined)).toBe(false);
      expect(MailGuard.isTransport('transport')).toBe(false);
      expect(MailGuard.isTransport(0)).toBe(false);
    });

    test('narrows the argument to IMailTransport', () => {
      const candidate: unknown = { send, verify };

      if (!MailGuard.isTransport(candidate)) {
        throw new Error('expected a transport');
      }

      const transport: IMailTransport = candidate;
      expect(typeof transport.send).toBe('function');
    });
  });

  describe('isValidOptions', () => {
    test('accepts a string provider with a truthy config', () => {
      expect(MailGuard.isValidOptions({ provider: 'custom', config: {} })).toBe(true);
    });

    test('refuses a provider that is not a string', () => {
      expect(MailGuard.isValidOptions({ provider: 1, config: {} })).toBe(false);
      expect(MailGuard.isValidOptions({ config: {} })).toBe(false);
    });

    test('refuses a missing or falsy config', () => {
      expect(MailGuard.isValidOptions({ provider: 'custom' })).toBe(false);
      expect(MailGuard.isValidOptions({ provider: 'custom', config: null })).toBe(false);
    });

    test('refuses a value that is not an object', () => {
      expect(MailGuard.isValidOptions(null)).toBe(false);
      expect(MailGuard.isValidOptions('options')).toBe(false);
    });

    test('narrows the argument to TMailOptions', () => {
      const candidate: unknown = { provider: 'custom', config: { send: 1 } };

      if (!MailGuard.isValidOptions(candidate)) {
        throw new Error('expected valid options');
      }

      const options: TMailOptions = candidate;
      expect(options.provider).toBe('custom');
    });
  });
});
