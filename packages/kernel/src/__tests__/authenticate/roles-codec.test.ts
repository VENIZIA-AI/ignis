import { describe, expect, test } from 'bun:test';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { AuthenticationFieldCodecs } from '@/base/auth/authenticate/common/codecs';

describe('ROLES_CODEC - a field that is no role list', () => {
  for (const raw of ['{}', '[1]', '["a"]', '"a|b|1"']) {
    test(`${raw} is refused as unauthorized`, () => {
      let caught: unknown;

      try {
        AuthenticationFieldCodecs.ROLES_CODEC.deserialize({ raw });
      } catch (error) {
        caught = error;
      }

      expect(ApplicationError.isApplicationError(caught) && caught.statusCode).toBe(401);
      expect(String(caught)).toContain('not a list of id|identifier|priority strings');
    });
  }
});

const failureOf = (task: () => unknown) => {
  try {
    task();
  } catch (error) {
    return ApplicationError.isApplicationError(error)
      ? { status: error.statusCode, message: error.message }
      : { status: undefined, message: String(error) };
  }

  return undefined;
};

/** A role as untyped data can carry it; typed `any` by `Reflect.get`. */
const roleWith = (priority: unknown): { id: string; identifier: string; priority: number } => {
  const holder: object = { role: { id: 'r1', identifier: 'admin', priority } };

  return Reflect.get(holder, 'role');
};

describe('ROLES_CODEC - the priority of a role', () => {
  for (const priority of [0, -1, 42]) {
    test(`${priority} goes both ways`, () => {
      const raw = AuthenticationFieldCodecs.ROLES_CODEC.serialize({ value: [roleWith(priority)] });
      const [role] = AuthenticationFieldCodecs.ROLES_CODEC.deserialize({ raw });

      expect(role.priority).toBe(priority);
    });
  }

  test('-1 as text is read', () => {
    const [role] = AuthenticationFieldCodecs.ROLES_CODEC.deserialize({ raw: '["r1|admin|-1"]' });

    expect(role.priority).toBe(-1);
  });

  for (const priority of [undefined, null, '', '1.9', 'abc', '1', 1.5, Number.NaN]) {
    test(`serialize refuses ${JSON.stringify(priority)} as a server error naming the role`, () => {
      const failure = failureOf(() =>
        AuthenticationFieldCodecs.ROLES_CODEC.serialize({ value: [roleWith(priority)] }),
      );

      expect(failure?.status).toBe(500);
      expect(failure?.message).toContain('admin');
    });
  }

  for (const priority of ['', 'undefined', 'null', '1.9', 'abc', '1.5', 'NaN', '0x1']) {
    test(`deserialize refuses "${priority}" as unauthorized`, () => {
      const failure = failureOf(() =>
        AuthenticationFieldCodecs.ROLES_CODEC.deserialize({
          raw: JSON.stringify([`r1|admin|${priority}`]),
        }),
      );

      expect(failure?.status).toBe(401);
    });
  }
});
