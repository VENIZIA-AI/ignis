import { describe, expect, test } from 'bun:test';
import { z } from '@hono/zod-openapi';
import { VirtualSchema } from '#src/controllers/factory/virtual-schema';

const select = z.object({ id: z.number(), name: z.string() });

const virtual = {
  fullName: {
    sql: () => {
      return 1;
    },
    type: 'text' as const,
  },
  count: {
    sql: () => {
      return 1;
    },
    type: 'integer' as const,
  },
  ratio: {
    sql: () => {
      return 1;
    },
    type: 'real' as const,
  },
  flag: {
    sql: () => {
      return 1;
    },
    type: 'boolean' as const,
  },
  tags: {
    sql: () => {
      return 1;
    },
    type: 'json' as const,
  },
  secret: {
    sql: () => {
      return 1;
    },
    type: 'text' as const,
  },
};

describe('VirtualSchema', () => {
  test('leaves the schema as it is when the model declares none', () => {
    expect(VirtualSchema.extend({ schema: select })).toBe(select);
  });

  test('adds each virtual column as an optional, typed property', () => {
    const extended = VirtualSchema.extend({ schema: select, virtual, hidden: ['secret'] });
    const keys = Object.keys(extended.shape);
    expect(keys).toEqual(['id', 'name', 'fullName', 'count', 'ratio', 'flag', 'tags']);
    const parsed = extended.parse({ id: 1, name: 'a' });
    expect(parsed).toEqual({ id: 1, name: 'a' });
    expect(
      extended.parse({ id: 1, name: 'a', fullName: null, count: 2, flag: true, tags: { a: 1 } }),
    ).toMatchObject({
      count: 2,
      flag: true,
    });
    expect(() => {
      return extended.parse({ id: 1, name: 'a', count: 'x' });
    }).toThrow();
  });

  test('a hidden virtual column stays out of the documented schema', () => {
    const extended = VirtualSchema.extend({ schema: select, virtual, hidden: ['secret'] });
    expect(Object.keys(extended.shape)).not.toContain('secret');
  });
});
