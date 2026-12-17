import type { TConstValue } from '@venizia/ignis-helpers/common';

/** The `typeof` results a duck-typed member is checked for. */
export class DuckMemberTypes {
  static readonly FUNCTION = 'function';
  static readonly STRING = 'string';
  static readonly NUMBER = 'number';
}

/** The `typeof` result a duck-typed member must have. */
export type TDuckMemberType = TConstValue<typeof DuckMemberTypes>;

export class DuckTypingUtility {
  /** The method `name` of `value`, bound to it, when it is a function; otherwise `undefined`. */
  static getMethod(opts: {
    value: unknown;
    name: string;
  }): ((...args: unknown[]) => unknown) | undefined {
    const { value, name } = opts;

    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      return undefined;
    }

    const member: unknown = Reflect.get(value, name);

    if (typeof member !== 'function') {
      return undefined;
    }

    return (...args) => {
      return Reflect.apply(member, value, args);
    };
  }

  /** True when `value` is an object (or function) whose every listed member has the stated `typeof`; `null`, `undefined` and primitives are false. */
  static hasMembers(opts: {
    value: unknown;
    members: Readonly<Record<string, TDuckMemberType>>;
  }): boolean {
    const { value, members } = opts;

    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      return false;
    }

    const expectedMembers = Object.entries(members);

    for (const [name, expected] of expectedMembers) {
      if (typeof Reflect.get(value, name) !== expected) {
        return false;
      }
    }

    return true;
  }
}
