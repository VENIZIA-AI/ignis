import { getError } from '#src/modules/error/index';
import { Parser } from '#src/modules/parser/index';
import { describe, expect, test } from 'bun:test';

describe('Parser guards', () => {
  test('narrow through the namespace, also passed uncalled', () => {
    const values: unknown[] = [{ a: 1 }, [1], null, 'a'];
    const records: Array<Record<string, unknown>> = values.filter(Parser.isRecord);
    const plain: Array<Record<string, unknown>> = values.filter(Parser.isPlainRecord);

    expect([records.length, plain.length]).toEqual([2, 1]);
  });

  test('a thrown value that is not an Error becomes one', () => {
    const error = new Error('kept');

    expect(Parser.toError({ error })).toBe(error);
    expect(Parser.toError({ error: 'text' }).message).toBe('text');
    expect(Parser.toError({ error: undefined }).message).toBe('undefined');
    expect(Parser.toError({ error: { code: 1 } }).message).toBe('[object Object]');
    expect(Parser.toError({ error: getError({ message: 'app' }) }).message).toBe('app');
  });

  test('settings: booleans, lists and blank text', () => {
    const answers = [
      Parser.toBoolean({ input: ' Yes ' }),
      Parser.toDelimitedArray({ input: 'a, ,b' }),
      Parser.blankToUndefined({ input: '  ' }),
    ];

    expect(answers).toEqual([true, ['a', 'b'], undefined]);
    expect(() => {
      return Parser.toBoolean({ input: 'maybe', name: 'FLAG' });
    }).toThrow('FLAG');
  });
});
