import { getError } from '@venizia/ignis-helpers/core';
import { MailErrors, type IMailMessage } from '../common/index.ts';

/** Printable ASCII without the colon: what RFC 5322 allows in a header field name. */
const HEADER_NAME_PATTERN = /^[\x21-\x39\x3b-\x7e]+$/;

/** A value spliced into a header line cannot hold a line break or NUL: it would break out of its line and forge headers or smuggle body content. */
const HEADER_VALUE_FORBIDDEN = /[\r\n\0]/;

/** Checks and splits the parts of a mail message. The header checks are the one place a message is checked for header injection, before any transport sees it; a transport called directly skips them. */
export class MailMessage {
  /** `value` is `unknown`: the message types end in `[key: string]: unknown`, so nothing stops a controller forwarding a request body from putting an array where a string is declared. */
  static assertHeaderValue(opts: { field: string; value: unknown }): void {
    const { field, value } = opts;

    if (typeof value === 'string' && !HEADER_VALUE_FORBIDDEN.test(value)) {
      return;
    }

    throw getError({
      error: MailErrors.INVALID_HEADER,
      message: `Invalid mail header | ${field} must be a string without line breaks or control characters`,
    });
  }

  /** Every address field, the subject and the custom headers, names included. */
  static assertHeaders(opts: { message: IMailMessage }): void {
    const { from, to, cc, bcc, replyTo, subject, headers } = opts.message;
    const addresses = { from, to, cc, bcc, replyTo };

    const addressEntries = Object.entries(addresses);

    for (const [field, value] of addressEntries) {
      if (value === undefined || value === null) {
        continue;
      }

      const valueItems = Array.isArray(value) ? value : [value];

      for (const item of valueItems) {
        MailMessage.assertHeaderValue({ field, value: item });
      }
    }

    MailMessage.assertHeaderValue({ field: 'subject', value: subject });

    const headerEntries = Object.entries(headers ?? {});

    for (const [name, value] of headerEntries) {
      if (!HEADER_NAME_PATTERN.test(name)) {
        throw getError({
          error: MailErrors.INVALID_HEADER,
          message: 'Invalid mail header | a header name must be printable ASCII without a colon',
        });
      }

      MailMessage.assertHeaderValue({ field: `headers.${name}`, value });
    }
  }

  /**
   * Splits one or more RFC 5322 mailbox strings into individual addresses. A caller-supplied `to`
   * is frequently a single comma-separated string (`"a@x.com, b@y.com"`), not an array - treating
   * it as one opaque address turns it into a single malformed recipient. Splitting only at
   * top-level commas (outside a quoted display name) keeps `"Doe, Jane" <jane@x.com>` intact while
   * still separating `"Doe, Jane" <jane@x.com>, bob@y.com` into its two mailboxes.
   */
  static splitAddresses(opts: { value: string | string[] }): string[] {
    const { value } = opts;
    const items = Array.isArray(value) ? value : [value];
    const addresses: string[] = [];

    for (const item of items) {
      let current = '';
      let inQuotes = false;

      for (const char of item) {
        if (char === '"') {
          inQuotes = !inQuotes;
        }

        if (char === ',' && !inQuotes) {
          MailMessage.pushTrimmed({ addresses, value: current });
          current = '';
          continue;
        }

        current += char;
      }

      MailMessage.pushTrimmed({ addresses, value: current });
    }

    return addresses;
  }

  private static pushTrimmed(opts: { addresses: string[]; value: string }): void {
    const { addresses, value } = opts;
    const trimmed = value.trim();

    if (trimmed) {
      addresses.push(trimmed);
    }
  }

  /** nodemailer reads a `text`/`html` given as `{ path }` or `{ href }`, so only a string may pass; `null` counts as absent. */
  static assertText(opts: { message: IMailMessage }): void {
    const { text, html } = opts.message;
    const isTextValid = text === undefined || text === null || typeof text === 'string';
    const isHTMLValid = html === undefined || html === null || typeof html === 'string';

    if (isTextValid && isHTMLValid) {
      return;
    }

    throw getError({
      error: MailErrors.BODY_SOURCE_REFUSED,
      message:
        'Mail body refused | text and html must be strings; pass the content itself, not a { path } or { href } for the transport to read',
    });
  }
}
