import { VirtualColumns } from '#src/relational/core/query/virtual-columns';
import { describe, expect, test } from 'bun:test';

type TType = 'text' | 'integer' | 'real' | 'boolean' | 'json';

const read = (opts: { engine: 'postgres' | 'sqlite'; type: TType; value: unknown }) => {
  const { engine, type, value } = opts;
  const decoder = VirtualColumns.decoderOf({ engine, mark: { name: 'v', type } });

  try {
    return { value: decoder.mapFromDriverValue(value) };
  } catch (error) {
    return {
      statusCode: Reflect.get(Object(error), 'statusCode'),
      message: String(Reflect.get(Object(error), 'message')),
    };
  }
};

const REFUSED = [
  '42x',
  ' 7 ',
  '7 ',
  '1e3',
  '0x10',
  'Infinity',
  '-Infinity',
  'NaN',
  '',
  '+5',
  '007',
  '1.5',
];

describe('a virtual column is read strictly', () => {
  test.each(REFUSED)('integer refuses the text %j on both engines', (text) => {
    for (const engine of ['postgres', 'sqlite'] as const) {
      expect(read({ engine, type: 'integer', value: text }).statusCode).toBe(500);
    }
  });

  test('integer takes a number on both engines, and a canonical whole text only on PostgreSQL', () => {
    expect(read({ engine: 'sqlite', type: 'integer', value: 42 }).value).toBe(42);
    expect(read({ engine: 'postgres', type: 'integer', value: 42 }).value).toBe(42);
    expect(read({ engine: 'postgres', type: 'integer', value: '42' }).value).toBe(42);
    expect(read({ engine: 'postgres', type: 'integer', value: '-9' }).value).toBe(-9);
    expect(read({ engine: 'sqlite', type: 'integer', value: '42' }).statusCode).toBe(500);
  });

  test('integer refuses a number that is not a safe integer and text beyond it', () => {
    expect(read({ engine: 'sqlite', type: 'integer', value: 1.5 }).statusCode).toBe(500);
    expect(
      read({ engine: 'postgres', type: 'integer', value: '9007199254740993' }).statusCode,
    ).toBe(500);
  });

  test('real takes a number, a canonical decimal text on PostgreSQL, and nothing else', () => {
    expect(read({ engine: 'sqlite', type: 'real', value: 1.5 }).value).toBe(1.5);
    expect(read({ engine: 'postgres', type: 'real', value: '1.5' }).value).toBe(1.5);
    expect(read({ engine: 'postgres', type: 'real', value: '1.5e+20' }).value).toBe(1.5e20);
    expect(read({ engine: 'postgres', type: 'real', value: '-2.50' }).value).toBe(-2.5);

    for (const text of [' 1.5 ', '1e3', '0x10', 'Infinity', 'NaN', '', '1,5']) {
      expect(read({ engine: 'postgres', type: 'real', value: text }).statusCode).toBe(500);
    }

    expect(read({ engine: 'sqlite', type: 'real', value: '1.5' }).statusCode).toBe(500);
    expect(
      read({ engine: 'sqlite', type: 'real', value: Number.POSITIVE_INFINITY }).statusCode,
    ).toBe(500);
    expect(read({ engine: 'sqlite', type: 'real', value: Number.NaN }).statusCode).toBe(500);
  });

  test('text takes only text, boolean only a boolean (0 and 1 on SQLite)', () => {
    expect(read({ engine: 'postgres', type: 'text', value: 42 }).statusCode).toBe(500);
    expect(read({ engine: 'sqlite', type: 'text', value: 42 }).statusCode).toBe(500);
    expect(read({ engine: 'postgres', type: 'boolean', value: 1 }).statusCode).toBe(500);
    expect(read({ engine: 'sqlite', type: 'boolean', value: 1 }).value).toBe(true);
  });

  test('json is parsed from text on both engines, and a parse failure is a 500 that holds no value', () => {
    for (const engine of ['postgres', 'sqlite'] as const) {
      expect(read({ engine, type: 'json', value: '{"a":[1,2]}' }).value).toEqual({ a: [1, 2] });
      expect(read({ engine, type: 'json', value: 'null' }).value).toBeNull();

      const bad = read({ engine, type: 'json', value: '{secret-oops' });

      expect(bad.statusCode).toBe(500);
      expect(bad.message).toContain("'v'");
      expect(bad.message).not.toContain('secret-oops');
      expect(read({ engine, type: 'json', value: 5 }).statusCode).toBe(500);
    }
  });

  test('a missing value is null for every type', () => {
    for (const type of ['text', 'integer', 'real', 'boolean', 'json'] as const) {
      expect(read({ engine: 'postgres', type, value: null }).value).toBeNull();
    }
  });
});
