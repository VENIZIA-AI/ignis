import { describe, expect, test } from 'bun:test';
import { Resolver } from '#src/common/resolver';

class Target {}

describe('Resolver.resolveValue', () => {
  test('a plain value is returned as it is', () => {
    expect(Resolver.resolveValue({ value: 5 })).toBe(5);
  });

  test('a plain function is called', () => {
    expect(
      Resolver.resolveValue({
        value: () => {
          return 'called';
        },
      }),
    ).toBe('called');
  });

  test('a class is a value, never a factory', () => {
    expect(Resolver.resolveValue({ value: Target })).toBe(Target);
  });
});

describe('Resolver.resolveValueAsync', () => {
  test('a resolver that answers a promise is awaited', async () => {
    const result = await Resolver.resolveValueAsync({
      value: async () => {
        return 7;
      },
    });
    expect(result).toBe(7);
  });

  test('a value and a class pass through', async () => {
    const result2 = await Resolver.resolveValueAsync({ value: 'x' });
    expect(result2).toBe('x');
    const result3 = await Resolver.resolveValueAsync({ value: Target });
    expect(result3).toBe(Target);
  });
});

describe('Resolver.resolveInjectTarget', () => {
  test('a class is answered as it is, and a function is called here', () => {
    expect(Resolver.resolveInjectTarget({ target: Target })).toBe(Target);
    expect(
      Resolver.resolveInjectTarget({
        target: () => {
          return Target;
        },
      }),
    ).toBe(Target);
  });

  test('a function that hands back something that is not a class answers undefined', () => {
    expect(
      Resolver.resolveInjectTarget({
        target: (() => {
          return 'nope';
        }) as unknown as () => never,
      }),
    ).toBeUndefined();
  });
});
