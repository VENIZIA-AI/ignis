/** BunS3Helper tagging XML builder/parser - the hand-written replacement for a full XML parser (Task 4) */

import { S3Signature } from '#src/modules/storage/bun-s3/s3-signature';
import { describe, expect, test } from 'bun:test';

describe('buildTaggingXML', () => {
  test('builds one tag', () => {
    expect(S3Signature.buildTaggingXML({ tags: { temp: 'true' } })).toBe(
      '<Tagging><TagSet><Tag><Key>temp</Key><Value>true</Value></Tag></TagSet></Tagging>',
    );
  });

  test('builds several tags in insertion order', () => {
    expect(S3Signature.buildTaggingXML({ tags: { temp: 'true', totalRows: '120' } })).toBe(
      '<Tagging><TagSet>' +
        '<Tag><Key>temp</Key><Value>true</Value></Tag>' +
        '<Tag><Key>totalRows</Key><Value>120</Value></Tag>' +
        '</TagSet></Tagging>',
    );
  });

  test('builds an empty tag set', () => {
    expect(S3Signature.buildTaggingXML({ tags: {} })).toBe('<Tagging><TagSet></TagSet></Tagging>');
  });

  test('escapes &, <, >, " and \' in both key and value', () => {
    const xml = S3Signature.buildTaggingXML({ tags: { 'a&b<c>d"e\'f': 'x&y<z>w"v\'u' } });

    expect(xml).toBe(
      '<Tagging><TagSet><Tag>' +
        '<Key>a&amp;b&lt;c&gt;d&quot;e&apos;f</Key>' +
        '<Value>x&amp;y&lt;z&gt;w&quot;v&apos;u</Value>' +
        '</Tag></TagSet></Tagging>',
    );
  });
});

describe('parseTaggingXML', () => {
  test('parses an empty self-closing TagSet', () => {
    expect(S3Signature.parseTaggingXML({ xml: '<Tagging><TagSet/></Tagging>' })).toEqual({});
  });

  test('parses an empty open/close TagSet', () => {
    expect(S3Signature.parseTaggingXML({ xml: '<Tagging><TagSet></TagSet></Tagging>' })).toEqual(
      {},
    );
  });

  test('parses one tag', () => {
    const xml = '<Tagging><TagSet><Tag><Key>temp</Key><Value>true</Value></Tag></TagSet></Tagging>';
    expect(S3Signature.parseTaggingXML({ xml: xml })).toEqual({ temp: 'true' });
  });

  test('parses several tags', () => {
    const xml =
      '<Tagging><TagSet>' +
      '<Tag><Key>temp</Key><Value>true</Value></Tag>' +
      '<Tag><Key>totalRows</Key><Value>120</Value></Tag>' +
      '</TagSet></Tagging>';

    expect(S3Signature.parseTaggingXML({ xml: xml })).toEqual({
      temp: 'true',
      totalRows: '120',
    });
  });

  test('unescapes a value containing &amp; and &lt;', () => {
    const xml =
      '<Tagging><TagSet><Tag><Key>label</Key><Value>Q&amp;A &lt;draft&gt;</Value></Tag></TagSet></Tagging>';

    expect(S3Signature.parseTaggingXML({ xml: xml })).toEqual({ label: 'Q&A <draft>' });
  });

  test('trims surrounding whitespace around key and value', () => {
    const xml = [
      '<Tagging><TagSet><Tag>',
      '  <Key>\n    temp\n  </Key>',
      '  <Value>\n    true\n  </Value>',
      '</Tag></TagSet></Tagging>',
    ].join('\n');

    expect(S3Signature.parseTaggingXML({ xml: xml })).toEqual({ temp: 'true' });
  });

  test('throws a getError on a malformed body instead of returning a half-parsed object', () => {
    expect(() => {
      return S3Signature.parseTaggingXML({ xml: 'not xml at all' });
    }).toThrow();
  });

  test('throws a getError when a Tag is missing its Value', () => {
    const xml = '<Tagging><TagSet><Tag><Key>temp</Key></Tag></TagSet></Tagging>';
    expect(() => {
      return S3Signature.parseTaggingXML({ xml: xml });
    }).toThrow();
  });

  test('round trip: build then parse returns the original object', () => {
    const original = { temp: 'true', totalRows: '120', validated: 'false' };
    expect(
      S3Signature.parseTaggingXML({
        xml: S3Signature.buildTaggingXML({ tags: original }),
      }),
    ).toEqual(original);
  });

  test('round trip survives special characters', () => {
    const original = { 'a&b<c>d"e\'f': 'x&y<z>w"v\'u' };
    expect(
      S3Signature.parseTaggingXML({
        xml: S3Signature.buildTaggingXML({ tags: original }),
      }),
    ).toEqual(original);
  });
});
