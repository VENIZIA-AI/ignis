import { describe, expect, test } from 'bun:test';
import { Resolver } from '#src/common/resolver';

/** `Resolver.isClass` tells a CONSTRUCTOR from a RESOLVER framework-wide; `prototype !== undefined` is true of every non-arrow function, so these pin the source-text check. */
describe('Resolver.isClass', () => {
  test('a class declaration, an abstract class and a class expression are classes', () => {
    class Declared {}
    abstract class Abstract {}
    const Expression = class {};

    expect(Resolver.isClass(Declared)).toBe(true);
    expect(Resolver.isClass(Abstract)).toBe(true);
    expect(Resolver.isClass(Expression)).toBe(true);
  });

  test('a subclass is a class', () => {
    class Parent {}
    class Child extends Parent {}

    expect(Resolver.isClass(Child)).toBe(true);
  });

  test('a PLAIN FUNCTION is NOT a class - this is the whole point', () => {
    function plainFunction() {
      return 1;
    }

    expect(Resolver.isClass(plainFunction)).toBe(false);
  });

  test('a function used as a RESOLVER is not a class, arrow or not', () => {
    class User {}

    const arrowResolver = () => {
      return User;
    };

    function functionResolver() {
      return User;
    }

    expect(Resolver.isClass(arrowResolver)).toBe(false);
    expect(Resolver.isClass(functionResolver)).toBe(false);
  });

  test('non-callables are not classes', () => {
    expect(Resolver.isClass({})).toBe(false);
    expect(Resolver.isClass('string')).toBe(false);
    expect(Resolver.isClass(1)).toBe(false);
    expect(Resolver.isClass(true)).toBe(false);
    expect(Resolver.isClass(null)).toBe(false);
    expect(Resolver.isClass(undefined)).toBe(false);
  });
});
