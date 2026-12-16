import { TokenUidHelper, UidTokenEncodings } from '@venizia/ignis-helpers/core';
import type { IMailAttachment, IMailMessage } from '../common';
import { MailAddressUtility } from './address.utility';
import { MailAttachment } from './attachment';
import { MailHeaderUtility } from './header.utility';

const CRLF = '\r\n';
const BASE64_LINE_LENGTH = 76;
/** RFC 5322 recommends folding well under its own 998-byte hard limit; 78 matches common MTA
 * practice. This is a *soft* preferred width, not a hard requirement - {@link foldHeaderLine}
 * only forces a line break past it when a natural whitespace break point exists nearby. */
const MAX_HEADER_LINE_LENGTH = 78;
/** The real hard requirement: SES rejects any raw-message physical line at or over 1000 bytes.
 * A 10-byte margin below that, and comfortably under RFC 5322's own 998-octet hard limit. Only
 * an unbroken token that would itself cross this line forces {@link foldHeaderLine}'s
 * content-altering hard-wrap fallback - below it, one long line is safer than corrupting an
 * atomic value (a single very long address, an unbroken encoded-word) by splitting it. */
const MAX_HEADER_HARD_LIMIT = 990;
/** RFC 2047 caps one encoded-word (`=?charset?B?...?=` included) at 75 characters. */
const ENCODED_WORD_MAX_LENGTH = 75;

/** `bytes` random bytes as lowercase hex, from the platform CSPRNG. `bytes` is at least 16, the floor of `TokenUidHelper`. */
const generateRandomHex = (opts: { bytes: number }): string => {
  return new TokenUidHelper({ bytes: opts.bytes, encoding: UidTokenEncodings.HEX }).nextId();
};

const isAscii = (value: string): boolean => {
  for (let index = 0; index < value.length; index++) {
    if (value.charCodeAt(index) > 127) {
      return false;
    }
  }

  return true;
};

/**
 * RFC 2047 §5(3) requires each encoded-word to carry whole characters - a multi-byte UTF-8
 * sequence split across two encoded-words decodes to mojibake or invalid UTF-8 on either side of
 * the cut. `bytesPerChunk` is a fixed byte budget, not a character-aligned one, so after slicing
 * at that budget we walk the boundary back over any UTF-8 continuation bytes (`10xxxxxx`, i.e.
 * `byte & 0xC0 === 0x80`) until it lands on the leading byte of a character. `bytesPerChunk` is
 * always far larger than the longest UTF-8 sequence (4 bytes), so this walk-back can never
 * consume the whole chunk. Words are joined with a single space - the required separator between
 * adjacent encoded-words, and also a valid header-folding point.
 */
const encodeWord = (text: string): string => {
  const prefix = '=?UTF-8?B?';
  const suffix = '?=';
  const maxPayloadChars = ENCODED_WORD_MAX_LENGTH - prefix.length - suffix.length;
  const bytesPerChunk = Math.floor(maxPayloadChars / 4) * 3;
  const bytes = Buffer.from(text, 'utf-8');
  const words: string[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    let end = Math.min(offset + bytesPerChunk, bytes.length);

    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
      end--;
    }

    const chunk = bytes.subarray(offset, end);
    words.push(`${prefix}${chunk.toString('base64')}${suffix}`);
    offset = end;
  }

  return words.join(' ');
};

/** Only non-ASCII values pay for RFC 2047 encoding, so a plain-English subject or custom header
 * stays byte-for-byte readable. */
const encodeHeaderValue = (value: string): string => {
  return isAscii(value) ? value : encodeWord(value);
};

/**
 * Encodes only the *display-name* portion of `"Name" <addr@x.com>` (or bare `Name <addr@x.com>`).
 * The `<addr-spec>` must stay 7-bit ASCII per RFC 5321/5322 and per the SES raw-message
 * requirements - only the free-text name may become an RFC 2047 encoded-word. A bare address with
 * no display name is returned unchanged.
 */
const encodeAddress = (address: string): string => {
  const match = /^(.*)<([^<>]+)>\s*$/.exec(address);

  if (!match) {
    return address;
  }

  const [, rawName, addr] = match;
  const name = rawName.trim().replace(/^"|"$/g, '');

  if (name.length === 0 || isAscii(name)) {
    return rawName.trim().length > 0 ? `${rawName.trim()} <${addr}>` : `<${addr}>`;
  }

  return `${encodeWord(name)} <${addr}>`;
};

/** The body of `MailMimeUtility.formatAddressHeader`, callable from the header builder. */
const formatAddressList = (value: string | string[]): string => {
  return MailAddressUtility.splitList({ value }).map(encodeAddress).join(', ');
};

/**
 * RFC 5322 §2.2.3 header folding: inserting CRLF immediately before an existing whitespace
 * character splits one logical header value across physical lines without changing its content
 * (the folded whitespace is still there, just after a line break). SES enforces a 1000-byte
 * ceiling per raw-message line; folding at {@link MAX_HEADER_LINE_LENGTH} keeps arbitrarily long
 * recipient lists, subjects, or encoded display names deliverable regardless of how many
 * addresses or how much non-ASCII text a caller supplies - purely by adding more physical
 * lines, never by dropping or truncating anything (verified: rejoining every folded line always
 * reproduces the original value exactly).
 *
 * The one value-altering fallback is deliberately gated on the *hard* limit, not the soft one:
 * an unbroken token (a single very long address, an encoded-word with no adjacent break) that
 * fits under {@link MAX_HEADER_HARD_LIMIT} is left on one long physical line rather than
 * force-broken at the soft width - forcing a break through the middle of an atomic token (an
 * email address has no internal whitespace) would insert a space that was never there,
 * corrupting it. Only a token that would itself violate the real transport limit gets the
 * content-altering hard-wrap - a case that essentially never occurs with real-world input.
 */
const foldHeaderLine = (line: string): string => {
  const lines: string[] = [];
  let remaining = line;

  while (remaining.length > MAX_HEADER_LINE_LENGTH) {
    let breakAt = remaining.lastIndexOf(' ', MAX_HEADER_LINE_LENGTH);

    if (breakAt <= 0) {
      // No break within the soft width - look further ahead instead of forcing one through an
      // atomic token. Still bounded by the hard limit, so the physical line this produces can
      // never violate the real transport constraint.
      const nextBreak = remaining.indexOf(' ', MAX_HEADER_LINE_LENGTH);
      breakAt = nextBreak > 0 && nextBreak <= MAX_HEADER_HARD_LIMIT ? nextBreak : -1;
    }

    if (breakAt > 0) {
      lines.push(remaining.slice(0, breakAt));
      remaining = remaining.slice(breakAt);
      continue;
    }

    if (remaining.length <= MAX_HEADER_HARD_LIMIT) {
      break;
    }

    // Truly no natural break within the hard limit - an unbroken token that would itself
    // violate the transport line cap. This is the only path that can alter the value.
    lines.push(remaining.slice(0, MAX_HEADER_HARD_LIMIT));
    remaining = ` ${remaining.slice(MAX_HEADER_HARD_LIMIT)}`;
  }

  lines.push(remaining);

  return lines.join(CRLF);
};

/** MIME requires encoded body lines capped well under the RFC 5322 998-byte hard limit. */
const foldBase64 = (base64: string): string => {
  const lines: string[] = [];

  for (let index = 0; index < base64.length; index += BASE64_LINE_LENGTH) {
    lines.push(base64.slice(index, index + BASE64_LINE_LENGTH));
  }

  return lines.join(CRLF);
};

/** UTF-8 text (`text`/`html` bodies) must be encoded before folding - unlike {@link encodeBufferBase64}, which folds bytes that are already final. Two names instead of one so the caller can never feed raw bytes through the wrong path and silently double-encode them. */
const encodeTextBase64 = (text: string): string => {
  return foldBase64(Buffer.from(text, 'utf-8').toString('base64'));
};

/** Attachment bytes are already final binary content - only folding applies, no UTF-8 re-encode. */
const encodeBufferBase64 = (buffer: Buffer): string => {
  return foldBase64(buffer.toString('base64'));
};

const extractDomain = (address: string | undefined): string => {
  const match = address ? /@([^@>\s]+)>?\s*$/.exec(address) : null;

  return match ? match[1] : 'localhost';
};

const buildHeaders = (message: IMailMessage): string[] => {
  const headers: string[] = [];

  if (message.from) {
    headers.push(foldHeaderLine(`From: ${formatAddressList(message.from)}`));
  }

  if (message.to) {
    headers.push(foldHeaderLine(`To: ${formatAddressList(message.to)}`));
  }

  if (message.cc) {
    headers.push(foldHeaderLine(`Cc: ${formatAddressList(message.cc)}`));
  }

  if (message.replyTo) {
    headers.push(foldHeaderLine(`Reply-To: ${formatAddressList(message.replyTo)}`));
  }

  headers.push(foldHeaderLine(`Subject: ${encodeHeaderValue(message.subject)}`));
  // RFC 5322 requires both on every message; SES's raw-message parser does not synthesize them,
  // so an omission here is an omission on the wire (some receiving MTAs reject a `Date`-less
  // message outright, and a missing `Message-ID` breaks threading and dedup).
  headers.push(`Date: ${new Date().toUTCString()}`);
  headers.push(`Message-ID: <${generateRandomHex({ bytes: 16 })}@${extractDomain(message.from)}>`);
  headers.push('MIME-Version: 1.0');

  if (message.headers) {
    const messageHeadersEntries = Object.entries(message.headers);

    for (const [key, value] of messageHeadersEntries) {
      headers.push(foldHeaderLine(`${key}: ${encodeHeaderValue(value)}`));
    }
  }

  return headers;
};

/** One text/plain or text/html MIME part. `boundary` omitted only for the single-part, no-attachment case, where the content type belongs on the top-level headers instead of a nested part. */
const textPart = (
  boundary: string,
  contentType: 'text/plain' | 'text/html',
  content: string,
): string => {
  return [
    `--${boundary}`,
    `Content-Type: ${contentType}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64',
    '',
    encodeTextBase64(content),
  ].join(CRLF);
};

const escapeQuotedString = (value: string): string => {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
};

/** RFC 2231 percent-encoding for the `filename*=`/`name*=` extended parameter form. */
const encodeRfc2231 = (value: string): string => {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => {
    return `%${char.charCodeAt(0).toString(16).toUpperCase()}`;
  });
};

/**
 * Builds the `; name="..."`/`; filename="..."` (and, for non-ASCII names, the RFC 2231
 * `; filename*=UTF-8''...` extended form) suffix for a Content-Type/Content-Disposition line.
 * ASCII names are still quoted-string escaped - an unescaped `"` or `\` in a filename would
 * terminate the quoted string early and let the rest of the value merge into a sibling MIME
 * parameter, corrupting the part header for every downstream reader.
 */
const attachmentNameParams = (attribute: 'name' | 'filename', value: string): string => {
  if (isAscii(value)) {
    return `; ${attribute}="${escapeQuotedString(value)}"`;
  }

  const asciiFallback = value.replace(/[^\x20-\x7E]/g, '_');

  return (
    `; ${attribute}="${escapeQuotedString(asciiFallback)}"` +
    `; ${attribute}*=UTF-8''${encodeRfc2231(value)}`
  );
};

const attachmentPart = async (attachment: IMailAttachment, boundary: string): Promise<string> => {
  // No root here: a `path` that did not go through `MailAttachment.resolve` is refused, never read.
  const content = await MailAttachment.readContent({ attachment });
  const contentType = attachment.contentType ?? 'application/octet-stream';
  MailHeaderUtility.assertValue({ field: 'attachment.contentType', value: contentType });

  if (attachment.filename) {
    MailHeaderUtility.assertValue({ field: 'attachment.filename', value: attachment.filename });
  }

  if (attachment.cid) {
    MailHeaderUtility.assertValue({ field: 'attachment.cid', value: attachment.cid });
  }

  const nameAttribute = attachment.filename
    ? attachmentNameParams('name', attachment.filename)
    : '';
  const filenameAttribute = attachment.filename
    ? attachmentNameParams('filename', attachment.filename)
    : '';
  const disposition = attachment.cid ? 'inline' : 'attachment';

  const headerLines = [
    `--${boundary}`,
    foldHeaderLine(`Content-Type: ${contentType}${nameAttribute}`),
    'Content-Transfer-Encoding: base64',
    foldHeaderLine(`Content-Disposition: ${disposition}${filenameAttribute}`),
  ];

  if (attachment.cid) {
    headerLines.push(`Content-ID: <${attachment.cid}>`);
  }

  return [...headerLines, '', encodeBufferBase64(content)].join(CRLF);
};

/** Every boundary is generated the same way - a fixed prefix plus random hex - so no two nested multipart sections in one message can ever collide. */
const newBoundary = (label: string): string => {
  return `----=_${label}_${generateRandomHex({ bytes: 16 })}`;
};

/** Builds the MIME pieces the Amazon SES transport sends: the raw message and RFC 5322 address headers. */
export class MailMimeUtility {
  /** Escapes `\` and `"` so a value can sit inside a quoted string: a display name, a MIME parameter. */
  static escapeQuotedString(opts: { value: string }): string {
    return escapeQuotedString(opts.value);
  }

  /** Formats a `to`/`cc`/`from`/`replyTo` field as one RFC 5322 address list: splits a
   * comma-separated string or array into individual mailboxes, RFC 2047-encodes each display name,
   * and rejoins with `, ` - the same shape whether the caller passed a string or an array. */
  static formatAddressHeader(opts: { value: string | string[] }): string {
    return formatAddressList(opts.value);
  }

  /**
   * Builds a raw RFC 822 message with zero external dependencies - Amazon SES's `SendEmailCommand`
   * `Content.Simple` shape has no attachment field, so attachments require a raw MIME body. Written
   * by hand instead of depending on `nodemailer`'s `MailComposer` so the `ses` provider never needs
   * the `nodemailer` peer installed at all.
   *
   * Inline (`cid`) attachments nest under `multipart/related` next to the body - a mail client
   * only renders `cid:` references inline when they share a `multipart/related` parent with the
   * body; under `multipart/mixed` they show up as ordinary downloadable attachments instead. Plain
   * file attachments (no `cid`) stay under `multipart/mixed`, alongside the body or the
   * `multipart/related` group when both kinds are present.
   */
  static async buildRawMessage(opts: { message: IMailMessage }): Promise<Buffer> {
    const { message } = opts;
    const headers = buildHeaders(message);
    const attachments = message.attachments ?? [];
    const inlineAttachments = attachments.filter((attachment) => {
      return Boolean(attachment.cid);
    });
    const fileAttachments = attachments.filter((attachment) => {
      return !attachment.cid;
    });
    const hasBothBodies = Boolean(message.text) && Boolean(message.html);
    const singleContentType = message.html ? ('text/html' as const) : ('text/plain' as const);
    const singleContent = message.html ?? message.text ?? '';

    const bodyPart = (boundary: string): string => {
      if (!hasBothBodies) {
        return textPart(boundary, singleContentType, singleContent);
      }

      const altBoundary = newBoundary('Alt');

      return [
        `--${boundary}`,
        `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
        '',
        [
          textPart(altBoundary, 'text/plain', message.text ?? ''),
          textPart(altBoundary, 'text/html', message.html ?? ''),
          `--${altBoundary}--`,
        ].join(CRLF),
      ].join(CRLF);
    };

    if (attachments.length === 0 && !hasBothBodies) {
      headers.push(`Content-Type: ${singleContentType}; charset=UTF-8`);
      headers.push('Content-Transfer-Encoding: base64');

      return Buffer.from([...headers, '', encodeTextBase64(singleContent)].join(CRLF), 'utf-8');
    }

    if (attachments.length === 0) {
      const boundary = newBoundary('Alt');
      headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
      const parts = [
        textPart(boundary, 'text/plain', message.text ?? ''),
        textPart(boundary, 'text/html', message.html ?? ''),
        `--${boundary}--`,
      ];

      return Buffer.from([...headers, '', parts.join(CRLF)].join(CRLF), 'utf-8');
    }

    const buildRelatedPart = async (parentBoundary: string): Promise<string> => {
      const relatedBoundary = newBoundary('Related');
      const parts = [bodyPart(relatedBoundary)];

      for (const attachment of inlineAttachments) {
        const result = await attachmentPart(attachment, relatedBoundary);
        parts.push(result);
      }

      parts.push(`--${relatedBoundary}--`);

      return [
        `--${parentBoundary}`,
        `Content-Type: multipart/related; boundary="${relatedBoundary}"`,
        '',
        parts.join(CRLF),
      ].join(CRLF);
    };

    if (inlineAttachments.length > 0 && fileAttachments.length === 0) {
      const relatedBoundary = newBoundary('Related');
      const parts = [bodyPart(relatedBoundary)];

      for (const attachment of inlineAttachments) {
        const result = await attachmentPart(attachment, relatedBoundary);
        parts.push(result);
      }

      parts.push(`--${relatedBoundary}--`);
      headers.push(`Content-Type: multipart/related; boundary="${relatedBoundary}"`);

      return Buffer.from([...headers, '', parts.join(CRLF)].join(CRLF), 'utf-8');
    }

    const mixedBoundary = newBoundary('Mixed');
    headers.push(`Content-Type: multipart/mixed; boundary="${mixedBoundary}"`);

    const bodyParts: string[] = [];

    if (inlineAttachments.length > 0) {
      const result2 = await buildRelatedPart(mixedBoundary);
      bodyParts.push(result2);
    } else {
      bodyParts.push(bodyPart(mixedBoundary));
    }

    for (const attachment of fileAttachments) {
      const result3 = await attachmentPart(attachment, mixedBoundary);
      bodyParts.push(result3);
    }

    bodyParts.push(`--${mixedBoundary}--`);

    return Buffer.from([...headers, '', bodyParts.join(CRLF)].join(CRLF), 'utf-8');
  }
}
