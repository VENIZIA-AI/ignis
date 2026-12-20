import { MailMessage } from '#src/components/mail/message/message';
import { describe, expect, test } from 'bun:test';

describe('MailMessage', () => {
  test('splitAddresses splits at top-level commas and keeps a quoted display name whole', () => {
    expect(MailMessage.splitAddresses({ value: '"Doe, Jane" <jane@x.com>, bob@y.com' })).toEqual([
      '"Doe, Jane" <jane@x.com>',
      'bob@y.com',
    ]);
    expect(MailMessage.splitAddresses({ value: ['a@x.com, b@y.com', ' c@z.com '] })).toEqual([
      'a@x.com',
      'b@y.com',
      'c@z.com',
    ]);
  });

  test('assertHeaderValue refuses a line break and a non-string', () => {
    expect(() => {
      return MailMessage.assertHeaderValue({ field: 'subject', value: 'ok' });
    }).not.toThrow();
    expect(() => {
      return MailMessage.assertHeaderValue({ field: 'subject', value: 'a\r\nBcc: x' });
    }).toThrow('Invalid mail header');
    expect(() => {
      return MailMessage.assertHeaderValue({ field: 'to', value: ['a@x.com'] });
    }).toThrow('Invalid mail header');
  });

  test('assertHeaders refuses a bad header name and an address with a line break', () => {
    const base = { from: 'a@x.com', to: 'b@y.com', subject: 's' };

    expect(() => {
      return MailMessage.assertHeaders({ message: base });
    }).not.toThrow();
    expect(() => {
      return MailMessage.assertHeaders({ message: { ...base, headers: { 'X Bad:': 'v' } } });
    }).toThrow('a header name must be printable ASCII');
    expect(() => {
      return MailMessage.assertHeaders({
        message: { ...base, to: ['b@y.com', 'c@z.com\nBcc: x'] },
      });
    }).toThrow('Invalid mail header');
  });

  test('assertText refuses a { path } body', () => {
    const base = { from: 'a@x.com', to: 'b@y.com', subject: 's' };
    const fromRequest = JSON.parse('{"path":"/etc/passwd"}');

    expect(() => {
      return MailMessage.assertText({ message: { ...base, text: 'hi' } });
    }).not.toThrow();
    expect(() => {
      return MailMessage.assertText({ message: { ...base, text: fromRequest } });
    }).toThrow('Mail body refused');
  });
});
