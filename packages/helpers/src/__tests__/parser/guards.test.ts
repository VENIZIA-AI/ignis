import { Parser } from '#src/modules/parser/index';
import { describe, expect, test } from 'bun:test';
import vm from 'node:vm';

const PRIMITIVES: unknown[] = [null, undefined, 0, 1, '', 'a', true, false, 1n, Symbol('s')];

describe('Parser.isObjectLike', () => {
  test('accepts a non-null object, an array and a function', () => {
    for (const value of [
      {},
      [],
      new Date(),
      () => {
        return 1;
      },
      class Sample {},
    ]) {
      expect(Parser.isObjectLike(value)).toBe(true);
    }
  });

  test('rejects null, undefined and every other primitive', () => {
    for (const value of PRIMITIVES) {
      expect(Parser.isObjectLike(value)).toBe(false);
    }
  });
});

describe('Parser.isAsyncIterable', () => {
  test('accepts an async generator and an object with Symbol.asyncIterator', () => {
    const generate = async function* generate(): AsyncGenerator<number> {
      yield 1;
    };

    expect(Parser.isAsyncIterable(generate())).toBe(true);
    expect(
      Parser.isAsyncIterable({
        [Symbol.asyncIterator]: () => {
          return generate();
        },
      }),
    ).toBe(true);
  });

  test('rejects a sync iterable, a plain object and every primitive', () => {
    for (const value of [[], new Set(), {}, ...PRIMITIVES]) {
      expect(Parser.isAsyncIterable(value)).toBe(false);
    }
  });
});

describe('Parser.isRecord', () => {
  test('accepts a plain object, an empty object and a null-prototype object', () => {
    expect(Parser.isRecord({ a: 1 })).toBe(true);
    expect(Parser.isRecord({})).toBe(true);
    expect(Parser.isRecord(Object.create(null))).toBe(true);
  });

  test('accepts a class instance and an array', () => {
    expect(Parser.isRecord(new Error('boom'))).toBe(true);
    expect(Parser.isRecord(new Date())).toBe(true);
    expect(Parser.isRecord([])).toBe(true);
    expect(Parser.isRecord([{ a: 1 }])).toBe(true);
  });

  test('rejects null, undefined, every primitive and a function', () => {
    for (const value of [
      ...PRIMITIVES,
      () => {
        return {};
      },
    ]) {
      expect(Parser.isRecord(value)).toBe(false);
    }
  });

  test('works as a filter callback', () => {
    const rows: unknown[] = [{ id: 1 }, [1], null, 'x'];

    expect(rows.filter(Parser.isRecord)).toHaveLength(2);
  });
});

describe('Parser.isPlainRecord', () => {
  test('accepts a plain object, an empty object, a null-prototype object and a class instance', () => {
    expect(Parser.isPlainRecord({ a: 1 })).toBe(true);
    expect(Parser.isPlainRecord({})).toBe(true);
    expect(Parser.isPlainRecord(Object.create(null))).toBe(true);
    expect(Parser.isPlainRecord(new Error('boom'))).toBe(true);
  });

  test('rejects an array, including an empty one', () => {
    expect(Parser.isPlainRecord([])).toBe(false);
    expect(Parser.isPlainRecord([{ a: 1 }])).toBe(false);
  });

  test('rejects null, undefined, every primitive and a function', () => {
    for (const value of [
      ...PRIMITIVES,
      () => {
        return {};
      },
    ]) {
      expect(Parser.isPlainRecord(value)).toBe(false);
    }
  });

  test('narrows the type and works as a filter callback', () => {
    const rows: unknown[] = [{ id: 1 }, [1], null, 'x', { id: 2 }];
    const records = rows.filter(Parser.isPlainRecord);

    expect(records).toEqual([{ id: 1 }, { id: 2 }]);
    expect(records[0]?.['id']).toBe(1);
  });
});

describe('Parser.isPlainObject', () => {
  test('accepts an object literal, an empty object and JSON.parse output', () => {
    expect(Parser.isPlainObject({ a: 1 })).toBe(true);
    expect(Parser.isPlainObject({})).toBe(true);
    expect(Parser.isPlainObject(JSON.parse('{"a":{"b":[1]}}'))).toBe(true);
    expect(Parser.isPlainObject(new Object())).toBe(true);
  });

  test('accepts a null-prototype object, however it was made', () => {
    expect(Parser.isPlainObject(Object.create(null))).toBe(true);
    expect(Parser.isPlainObject(Object.setPrototypeOf({ a: 1 }, null))).toBe(true);
    expect(Parser.isPlainObject(Object.assign(Object.create(null), { a: 1 }))).toBe(true);
  });

  test('accepts an object that only carries a Symbol.toStringTag of its own', () => {
    expect(Parser.isPlainObject({ [Symbol.toStringTag]: 'Custom' })).toBe(true);
  });

  test('rejects an object whose prototype is an object other than Object.prototype', () => {
    expect(Parser.isPlainObject(Object.create(Object.create(null)))).toBe(false);
    expect(Parser.isPlainObject(Object.create({}))).toBe(false);
    expect(Parser.isPlainObject(Object.create(Object.create(Object.prototype)))).toBe(false);
  });

  test('rejects a class instance, even one tagged with Symbol.toStringTag', () => {
    class Point {
      x = 1;
    }

    class Tagged {
      get [Symbol.toStringTag]() {
        return 'Object';
      }
    }

    expect(Parser.isPlainObject(new Point())).toBe(false);
    expect(Parser.isPlainObject(new Tagged())).toBe(false);
  });

  test('rejects an array, a Date, a Map, a Set, an Error, a RegExp and a function', () => {
    for (const value of [
      [],
      [{ a: 1 }],
      new Date(),
      new Map(),
      new Set(),
      new Error('boom'),
      /x/,
      () => {
        return {};
      },
      class {},
    ]) {
      expect(Parser.isPlainObject(value)).toBe(false);
    }
  });

  test('rejects null, undefined and every primitive', () => {
    for (const value of PRIMITIVES) {
      expect(Parser.isPlainObject(value)).toBe(false);
    }
  });

  test('rejects a plain object from another realm, whose Object.prototype is not ours', () => {
    const foreign: unknown = vm.runInNewContext('({ a: 1 })');

    expect(Parser.isRecord(foreign)).toBe(true);
    expect(Parser.isPlainObject(foreign)).toBe(false);
  });

  test('answers false, and does not throw, for a Proxy whose getPrototypeOf trap throws', () => {
    const hostile = new Proxy(
      {},
      {
        getPrototypeOf() {
          throw new TypeError('trap');
        },
      },
    );

    expect(Parser.isPlainObject(hostile)).toBe(false);
  });

  test('answers false for a revoked Proxy without throwing', () => {
    const { proxy, revoke } = Proxy.revocable({}, {});

    revoke();

    expect(() => {
      return Parser.isPlainObject(proxy);
    }).not.toThrow();
    expect(Parser.isPlainObject(proxy)).toBe(false);
  });

  test('a Proxy is judged by its target prototype', () => {
    expect(Parser.isPlainObject(new Proxy({ a: 1 }, {}))).toBe(true);
    expect(Parser.isPlainObject(new Proxy(new Date(), {}))).toBe(false);
  });

  test('narrows the type and works as a filter callback', () => {
    const rows: unknown[] = [{ id: 1 }, [1], null, new Date(0), 'x', { id: 2 }];
    const objects = rows.filter(Parser.isPlainObject);

    expect(objects).toEqual([{ id: 1 }, { id: 2 }]);
    expect(objects[0]?.['id']).toBe(1);
  });
});

describe('Parser.read', () => {
  const payload = {
    user: { name: 'Ada', tags: ['a', 'b'], nested: [{ id: 7 }] },
    empty: null,
    zero: 0,
  };

  test('reads a nested value along the path', () => {
    expect(Parser.read({ value: payload, path: ['user', 'name'] })).toBe('Ada');
    expect(Parser.read({ value: payload, path: ['zero'] })).toBe(0);
  });

  test('an empty path answers the value itself', () => {
    expect(Parser.read({ value: payload, path: [] })).toBe(payload);
    expect(Parser.read({ value: 5, path: [] })).toBe(5);
  });

  test('reads through arrays by index, as a number or a string', () => {
    expect(Parser.read({ value: payload, path: ['user', 'tags', 1] })).toBe('b');
    expect(Parser.read({ value: payload, path: ['user', 'tags', '0'] })).toBe('a');
    expect(Parser.read({ value: payload, path: ['user', 'nested', 0, 'id'] })).toBe(7);
    expect(Parser.read({ value: payload, path: ['user', 'tags', 9] })).toBeUndefined();
  });

  test('a missing step answers undefined', () => {
    expect(Parser.read({ value: payload, path: ['user', 'age'] })).toBeUndefined();
    expect(Parser.read({ value: payload, path: ['nobody', 'name'] })).toBeUndefined();
  });

  test('a null step answers undefined', () => {
    expect(Parser.read({ value: payload, path: ['empty', 'x'] })).toBeUndefined();
    expect(Parser.read({ value: payload, path: ['empty'] })).toBeNull();
  });

  test('a step that is not an object answers undefined, a string length included', () => {
    expect(Parser.read({ value: payload, path: ['user', 'name', 'length'] })).toBeUndefined();
    expect(Parser.read({ value: payload, path: ['zero', 'toFixed'] })).toBeUndefined();
  });

  test('every non-object root answers undefined for a non-empty path', () => {
    for (const value of [
      ...PRIMITIVES,
      () => {
        return { a: 1 };
      },
    ]) {
      expect(Parser.read({ value, path: ['a'] })).toBeUndefined();
    }
  });

  test.each(['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'valueOf'])(
    'the prototype name %p is never found through the prototype',
    (name) => {
      expect(Parser.read({ value: {}, path: [name] })).toBeUndefined();
      expect(Parser.read({ value: { a: {} }, path: ['a', name] })).toBeUndefined();
      expect(Parser.read({ value: [], path: [name] })).toBeUndefined();
      expect(
        Parser.read({ value: payload, path: ['user', 'constructor', 'name'] }),
      ).toBeUndefined();
    },
  );

  test('an own property that has a prototype name is read: it is the data, not the prototype', () => {
    const parsed = JSON.parse('{"__proto__": {"x": 1}, "constructor": 2}');

    expect(Parser.read({ value: parsed, path: ['__proto__', 'x'] })).toBe(1);
    expect(Parser.read({ value: parsed, path: ['constructor'] })).toBe(2);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  test('a null-prototype object is read', () => {
    const bare = Object.assign(Object.create(null), { a: { b: 1 } });

    expect(Parser.read({ value: bare, path: ['a', 'b'] })).toBe(1);
  });

  test('a path read twice does not change the value', () => {
    const before = JSON.stringify(payload);

    Parser.read({ value: payload, path: ['user', 'tags', 0] });
    Parser.read({ value: payload, path: ['__proto__', 'polluted'] });

    expect(JSON.stringify(payload)).toBe(before);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
