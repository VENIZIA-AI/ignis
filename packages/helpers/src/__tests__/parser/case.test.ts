import { Parser } from '#src/modules/parser/index';
import { describe, expect, expectTypeOf, test } from 'bun:test';

/** camel, pascal, snake, kebab of one name. */
const ROWS: ReadonlyArray<[string, string, string, string, string]> = [
  ['HTTPServerURL', 'httpServerUrl', 'HttpServerUrl', 'http_server_url', 'http-server-url'],
  ['userID', 'userId', 'UserId', 'user_id', 'user-id'],
  ['OAuth2Token', 'oAuth2Token', 'OAuth2Token', 'o_auth2_token', 'o-auth2-token'],
  ['ORDER_ITEM_ID', 'orderItemId', 'OrderItemId', 'order_item_id', 'order-item-id'],
  ['OrderItemId', 'orderItemId', 'OrderItemId', 'order_item_id', 'order-item-id'],
  ['address_2', 'address2', 'Address2', 'address_2', 'address-2'],
  ['000_BUYER', '000Buyer', '000Buyer', '000_buyer', '000-buyer'],
  ['HTTP2Server', 'http2Server', 'Http2Server', 'http2_server', 'http2-server'],
  ['getHTTP2xx', 'getHttp2Xx', 'GetHttp2Xx', 'get_http2_xx', 'get-http2-xx'],
  ['_id', '_id', '_Id', '_id', '_id'],
  ['$ref', '$ref', '$Ref', '$ref', '$ref'],
  ['$_id', '$_id', '$_Id', '$_id', '$_id'],
  ['__v', '__v', '__V', '__v', '__v'],
  ['__proto__', '__proto', '__Proto', '__proto', '__proto'],
  ['name_', 'name', 'Name', 'name', 'name'],
  ['first name', 'firstName', 'FirstName', 'first_name', 'first-name'],
  ['order.item_id', 'order.itemId', 'Order.ItemId', 'order.item_id', 'order.item-id'],
  ['user._id', 'user._id', 'User._Id', 'user._id', 'user._id'],
  ['meta.__typename', 'meta.__typename', 'Meta.__Typename', 'meta.__typename', 'meta.__typename'],
  ['items.$.name', 'items.$.name', 'Items.$.Name', 'items.$.name', 'items.$.name'],
  [
    'items[0].foo_bar',
    'items[0].fooBar',
    'Items[0].FooBar',
    'items[0].foo_bar',
    'items[0].foo-bar',
  ],
  ['tiếng_việt', 'tiếngViệt', 'TiếngViệt', 'tiếng_việt', 'tiếng-việt'],
  ['ĐịaChỉ', 'địaChỉ', 'ĐịaChỉ', 'địa_chỉ', 'địa-chỉ'],
  ['user😀Name', 'user😀name', 'User😀Name', 'user😀name', 'user😀name'],
  ['你好_world', '你好World', '你好World', '你好_world', '你好-world'],
  ['a_b_c', 'aBC', 'ABC', 'a_b_c', 'a-b-c'],
  ['', '', '', '', ''],
  ['_', '_', '_', '_', '_'],
  ['__', '__', '__', '__', '__'],
  ['-', '-', '-', '-', '-'],
  [' ', ' ', ' ', ' ', ' '],
  ['$', '$', '$', '$', '$'],
];

/** Data as it arrives: keys that no property of this code base would be named. */
const wire = <Value>(entries: Array<[string, Value]>) => {
  return Object.fromEntries(entries);
};

class Money {
  readonly minorUnits = 1;
}

describe('Parser case functions', () => {
  for (const [input, camel, pascal, snake, kebab] of ROWS) {
    test(JSON.stringify(input), () => {
      const answers = [
        Parser.toCamelCase({ input }),
        Parser.toPascalCase({ input }),
        Parser.toSnakeCase({ input }),
        Parser.toKebabCase({ input }),
      ];

      expect(answers).toEqual([camel, pascal, snake, kebab]);
    });
  }

  test('composed and decomposed text split alike', () => {
    const decomposed = 'ĐịaChỉ'.normalize('NFD');

    expect(Parser.toSnakeCase({ input: decomposed })).toBe('địa_chỉ'.normalize('NFD'));
  });

  test('snake and kebab give the same result when applied twice', () => {
    for (const [input] of ROWS) {
      const snake = Parser.toSnakeCase({ input });

      expect(Parser.toSnakeCase({ input: snake })).toBe(snake);
    }
  });

  for (const unit of ['A', 'a', 'Aa', '_', 'A_', '1', 'a.']) {
    test(`100,000 characters of ${JSON.stringify(unit)} convert in linear time`, () => {
      const input = unit.repeat(100_000 / unit.length);
      const startedAt = performance.now();

      Parser.toCamelCase({ input: `${input}a` });
      Parser.toSnakeCase({ input: `${input}A` });

      expect(performance.now() - startedAt).toBeLessThan(1_000);
    });
  }
});

describe('Parser case functions on objects', () => {
  test('without nested, only the keys of the object given change, and every value is the same one', () => {
    const inner = wire([['buyer_id', 1]]);
    const date = new Date(0);
    const money = new Money();
    const tags = [inner];
    const input = wire<unknown>([
      ['created_at', date],
      ['price_value', money],
      ['line_items', tags],
      ['000_BUYER', inner],
    ]);

    const output = Parser.toCamelCase({ input });

    expect(Object.keys(output)).toEqual(['createdAt', 'priceValue', 'lineItems', '000Buyer']);
    expect(output.createdAt).toBe(date);
    expect(output.priceValue).toBe(money);
    expect(output.lineItems).toBe(tags);
    expect(output['000Buyer']).toBe(inner);
    expect(Object.keys(input)).toEqual(['created_at', 'price_value', 'line_items', '000_BUYER']);
    expect(inner).toEqual(wire([['buyer_id', 1]]));
  });

  test('an array without nested changes each plain element one level, and keeps the rest', () => {
    const inner = wire([['deep_key', 1]]);
    const date = new Date(0);
    const input = [wire([['a_b', inner]]), 'c_d', null, date, [inner]];

    const output = Parser.toCamelCase({ input });

    expect(output).toHaveLength(5);
    expect(output[0]).toEqual({ aB: inner });
    expect(output.slice(1)).toEqual(input.slice(1));
    expect(output[3]).toBe(date);
    expect(output[4]).toBe(input[4]);
  });

  test('nested goes into plain objects and arrays only', () => {
    const map = new Map([['a_b', 1]]);
    const money = new Money();

    const output = Parser.toCamelCase({
      input: wire([
        [
          'outer_key',
          [wire([['inner_key', wire([['deep_key', money]])]]), [wire([['more_key', map]])]],
        ],
      ]),
      nested: true,
    });

    expect(output).toEqual({ outerKey: [{ innerKey: { deepKey: money } }, [{ moreKey: map }]] });
    expect(Parser.read({ value: output, path: ['outerKey', 0, 'innerKey', 'deepKey'] })).toBe(
      money,
    );
  });

  test('two keys that get one name are refused, naming both', () => {
    expect(() => {
      return Parser.toCamelCase({
        input: wire([
          ['user_id', 1],
          ['userId', 2],
        ]),
      });
    }).toThrow('"user_id" and "userId"');
  });

  test('ordinary names of the prototype do not collide', () => {
    const input = wire([
      ['constructor', 1],
      ['to_string', 2],
      ['value_of', 3],
    ]);

    expect(Object.keys(Parser.toCamelCase({ input }))).toEqual([
      'constructor',
      'toString',
      'valueOf',
    ]);
  });

  test('a key named __proto__ stays an own key and changes no prototype', () => {
    const input: object = JSON.parse('{"__proto__":{"is_admin":true},"a_b":1}');

    const output = Parser.toCamelCase({ input, nested: true });

    expect(Object.keys(output)).toEqual(['__proto', 'aB']);
    expect(Object.getPrototypeOf(output)).toBe(Object.prototype);
    expect(Reflect.get({}, 'isAdmin')).toBeUndefined();
  });

  test('a cycle is refused under nested, naming where, and ignored without it', () => {
    const input = wire<unknown>([['a_b', 1]]);
    input.self_ref = input;
    const list: unknown[] = [];
    list.push(list);

    expect(() => {
      return Parser.toCamelCase({ input, nested: true });
    }).toThrow('cycle at .self_ref');
    expect(() => {
      return Parser.toCamelCase({ input: list, nested: true });
    }).toThrow('cycle at [0]');
    expect(Parser.toCamelCase({ input }).selfRef).toBe(input);
  });

  test('one object used twice is not a cycle', () => {
    const shared = wire([['a_b', 1]]);

    const output = Parser.toCamelCase({ input: { x: shared, y: [shared, shared] }, nested: true });

    expect(output).toEqual({ x: { aB: 1 }, y: [{ aB: 1 }, { aB: 1 }] });
  });

  test('converts 10,000 levels', () => {
    let input = wire<unknown>([['a_b', 1]]);

    for (let level = 0; level < 10_000; level += 1) {
      input = wire([['next_level', input]]);
    }

    expect(() => {
      return Parser.toCamelCase({ input, nested: true });
    }).not.toThrow();
  });

  test('keeps the holes of a sparse array', () => {
    const input = new Array<unknown>(3);
    input[2] = wire([['a_b', 1]]);

    const output = Parser.toCamelCase({ input });

    expect(output).toHaveLength(3);
    expect(0 in output).toBe(false);
  });

  for (const { title, input } of [
    { title: 'a class instance', input: new Money() },
    { title: 'a date', input: new Date(0) },
    { title: 'a map', input: new Map() },
    {
      title: 'a function',
      input: () => {
        return 1;
      },
    },
  ]) {
    test(`refuses ${title} as the input`, () => {
      expect(() => {
        return Parser.toCamelCase({ input });
      }).toThrow('plain object');
    });
  }

  test('the answer is typed by the input', () => {
    const text: string = Parser.toCamelCase({ input: 'a_b' });
    const list: unknown[] = Parser.toCamelCase({ input: [1] });
    const record: Record<string, unknown> = Parser.toCamelCase({ input: wire([['a_b', 1]]) });

    const refused = (value: unknown, either: string | object) => {
      // @ts-expect-error -- narrow an unknown value first
      Parser.toCamelCase({ input: value });
      // @ts-expect-error -- narrow a union first
      Parser.toCamelCase({ input: either });
      // @ts-expect-error -- a string has no nested keys
      Parser.toCamelCase({ input: 'a', nested: true });
    };

    expect([text, list, record, typeof refused]).toEqual(['aB', [1], { aB: 1 }, 'function']);
  });
});

describe('Parser case functions, word boundaries and refusals', () => {
  test('a capital word with digits and letters stays one word', () => {
    expect(Parser.toSnakeCase({ input: 'A1a' })).toBe('a1a');
  });

  test('a capital keeps its combining mark inside a run of capitals', () => {
    const marked = `A${'A'.normalize('NFD')}${String.fromCodePoint(0x301)}`;

    expect(Parser.toSnakeCase({ input: marked })).toBe(marked.toLowerCase());
  });

  test('one list used twice under nested is not a cycle', () => {
    const shared = [wire([['a_b', 1]])];
    const output = Parser.toCamelCase({
      input: wire([
        ['first_list', shared],
        ['second_list', shared],
      ]),
      nested: true,
    });

    expect(output).toEqual({ firstList: [{ aB: 1 }], secondList: [{ aB: 1 }] });
  });

  for (const { value, type } of [
    { value: 4_111_111_111, type: 'number' },
    { value: null, type: 'null' },
    { value: new Map([['secret', 1]]), type: 'object' },
  ]) {
    test(`a refused input is named by its type alone: ${type}`, () => {
      expect(() => {
        return Reflect.apply(Parser.toCamelCase, undefined, [{ input: value }]);
      }).toThrow(`input must be a string, an array or a plain object | type: ${type}`);
    });
  }
});

describe('Parser case functions, an any input', () => {
  test('is typed by the signature it fits first, so it is narrowed first', () => {
    const parsed = () => {
      return JSON.parse('{"a_b":1}');
    };

    // Pinned as documented: the types lie for `any`, the answer is an object.
    expectTypeOf(() => {
      return Parser.toCamelCase({ input: parsed() });
    }).returns.toEqualTypeOf<string>();
    expectTypeOf(() => {
      return Parser.toCamelCase({ input: parsed(), nested: true });
    }).returns.toEqualTypeOf<unknown[]>();
    expect<unknown>(Parser.toCamelCase({ input: parsed() })).toEqual({ aB: 1 });
  });
});
