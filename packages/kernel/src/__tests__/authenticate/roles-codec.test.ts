import { describe, expect, test } from 'bun:test';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { AuthenticationFieldCodecs } from '#src/auth/authenticate/common/codecs';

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
      const failure = failureOf(() => {
        return AuthenticationFieldCodecs.ROLES_CODEC.serialize({ value: [roleWith(priority)] });
      });

      expect(failure?.status).toBe(500);
      expect(failure?.message).toContain('admin');
    });
  }

  for (const priority of ['', 'undefined', 'null', '1.9', 'abc', '1.5', 'NaN', '0x1']) {
    test(`deserialize refuses "${priority}" as unauthorized`, () => {
      const failure = failureOf(() => {
        return AuthenticationFieldCodecs.ROLES_CODEC.deserialize({
          raw: JSON.stringify([`r1|admin|${priority}`]),
        });
      });

      expect(failure?.status).toBe(401);
    });
  }
});

/** A role as it can be stored: nothing here keeps a separator out of its names. */
const named = (id: string | number, identifier: string) => {
  return { id, identifier, priority: 7 };
};

describe('ROLES_CODEC - the separator', () => {
  const separatorCases = [
    { title: 'in an id', field: 'id', role: named('zq|7', 'zzz-name') },
    { title: 'in an identifier', field: 'identifier', role: named('zzz-id', 'zq|name') },
    { title: 'before digits', field: 'identifier', role: named('zzz-id', 'zq|999') },
  ];

  for (const { title, field, role } of separatorCases) {
    test(`serialize refuses it ${title}, naming the field and no value`, () => {
      const failure = failureOf(() => {
        return AuthenticationFieldCodecs.ROLES_CODEC.serialize({ value: [role] });
      });

      expect(failure?.status).toBe(500);
      expect(failure?.message).toContain(`The ${field} of a role cannot hold the separator`);
      expect(failure?.message).not.toMatch(/zq|zzz|999/);
    });
  }

  for (const raw of ['r1|admin|1|2', 'r1|zq|999|7', 'r1|admin|7|', 'r1|admin']) {
    test(`deserialize refuses a role that is not three parts: "${raw}"`, () => {
      const failure = failureOf(() => {
        return AuthenticationFieldCodecs.ROLES_CODEC.deserialize({ raw: JSON.stringify([raw]) });
      });

      expect(failure?.status).toBe(401);
    });
  }

  test('a role without the separator goes both ways, a number id read as text', () => {
    const raw = AuthenticationFieldCodecs.ROLES_CODEC.serialize({
      value: [named(12, 'org:admin'), named('r-2', 'viewer')],
    });

    expect(AuthenticationFieldCodecs.ROLES_CODEC.deserialize({ raw })).toEqual([
      { id: '12', identifier: 'org:admin', priority: 7 },
      { id: 'r-2', identifier: 'viewer', priority: 7 },
    ]);
  });

  test('a refused token echoes nothing of itself, in the error or its cause', () => {
    let caught: unknown;

    try {
      AuthenticationFieldCodecs.ROLES_CODEC.deserialize({ raw: '["zzz-id|zzz-name|zq999"]' });
    } catch (error) {
      caught = error;
    }

    const cause = caught instanceof Error ? caught.cause : undefined;

    expect(String(caught)).not.toMatch(/zq|zzz|999/);
    expect(String(cause)).not.toMatch(/zq|zzz|999/);
  });

  test('a refused priority names the role and not the priority', () => {
    const failure = failureOf(() => {
      return AuthenticationFieldCodecs.ROLES_CODEC.serialize({ value: [roleWith('zq999')] });
    });

    expect(failure?.message).toContain('admin');
    expect(failure?.message).not.toMatch(/zq|999|r1/);
  });
});
