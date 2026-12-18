import { SlugHelper } from '#src/modules/slug/index';
import { describe, expect, test } from 'bun:test';

/** Written before the move of the class: every output must stay byte for byte. */
const OUTSIDE_THE_MARK_RANGE = `a${String.fromCodePoint(0x1ab0)}b c${String.fromCodePoint(0x20d0)}d`;

const PINNED: ReadonlyArray<{ title: string; value: string; slug: string }> = [
  { title: 'Vietnamese, composed', value: 'Đường trắng'.normalize('NFC'), slug: 'duong-trang' },
  { title: 'Vietnamese, decomposed', value: 'Đường trắng'.normalize('NFD'), slug: 'duong-trang' },
  { title: 'the d with stroke, both cases', value: 'đĐ', slug: 'dd' },
  { title: 'an emoji between words', value: 'cà phê 😀 sữa', slug: 'ca-phe-sua' },
  { title: 'CJK beside latin', value: '中文 title 2', slug: 'title-2' },
  {
    title: 'marks outside U+0300 to U+036F separate',
    value: OUTSIDE_THE_MARK_RANGE,
    slug: 'a-b-c-d',
  },
  { title: 'emoji only', value: '😀🎉', slug: '' },
  { title: 'separators only', value: '---___', slug: '' },
  { title: 'empty', value: '', slug: '' },
  { title: 'full width letters are not folded', value: 'Ｆｕｌｌ ｗｉｄｔｈ', slug: '' },
  { title: 'letters NFD does not decompose', value: 'ß İ ﬁ', slug: 'i' },
];

describe('slugify, pinned output', () => {
  for (const { title, value, slug } of PINNED) {
    test(title, () => {
      expect(SlugHelper.slugify({ value })).toBe(slug);
    });
  }

  test('has no length limit', () => {
    const slug = SlugHelper.slugify({ value: 'x '.repeat(5_000) });

    expect(slug).toBe(`${'x-'.repeat(4_999)}x`);
  });
});
