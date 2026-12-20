import { ArtifactIndexHelper } from '#src/applications/artifact-index';
import { ArtifactIndexFields } from '#src/applications/common/index';
import type { TArtifactIndexInput } from '#src/applications/common/index';
import { service } from '#src/decorators/index';
import { ApplicationError, getError } from '@venizia/ignis-helpers/core';
import { describe, expect, test } from 'bun:test';

const helper = ArtifactIndexHelper.getInstance();

/** What a promise rejects with, or undefined when it resolves. */
const rejection = async (opts: { run: () => Promise<unknown> }) => {
  try {
    await opts.run();
  } catch (error) {
    return error;
  }

  return undefined;
};

class Plain {}

class AlsoPlain {}

describe('ArtifactIndexHelper.flatten', () => {
  const application = { runMode: 'worker' };

  test('one index stays one; arrays nested to any depth flatten in input order', async () => {
    const first = { services: [Plain] };
    const second = { services: [AlsoPlain] };
    const third = { controllers: [Plain] };

    const result = await helper.flatten({ input: first, application });
    expect(result).toEqual([first]);
    const result2 = await helper.flatten({ input: [first, [second, [third]]], application });
    expect(result2).toEqual([first, second, third]);
  });

  test('a conditional entry contributes its subtree when its when answers true and nothing when false', async () => {
    const controllers = { controllers: [Plain] };
    const services = { services: [AlsoPlain] };

    const kept = await helper.flatten({
      input: [
        {
          when: () => {
            return true;
          },
          index: controllers,
        },
        services,
      ],
      application,
    });
    expect(kept).toEqual([controllers, services]);

    const dropped = await helper.flatten({
      input: [
        {
          when: () => {
            return false;
          },
          index: [controllers, [controllers]],
        },
        services,
      ],
      application,
    });
    expect(dropped).toEqual([services]);
  });

  test('a consumer filter that destructures kinds from a non-array input still compiles and runs', async () => {
    const dropControllers = (input: TArtifactIndexInput): TArtifactIndexInput => {
      if (Array.isArray(input)) {
        return input.map(dropControllers);
      }

      const { controllers, ...rest } = input;

      return controllers ? rest : input;
    };

    const filtered = dropControllers([
      { controllers: [Plain], services: [AlsoPlain] },
      {
        when: () => {
          return true;
        },
        index: { services: [Plain] },
      },
    ]);
    const resolved = await helper.resolve({ input: filtered, application });

    expect(resolved.controllers).toEqual([]);
    expect(resolved.services).toEqual([AlsoPlain, Plain]);
  });

  test('when receives the application and may be async; the gate reads run mode from it', async () => {
    const controllers = { controllers: [Plain] };
    const seen: unknown[] = [];

    const gate = async (opts: { application: unknown }) => {
      seen.push(opts.application);

      return Reflect.get(Object(opts.application), 'runMode') !== 'worker';
    };

    const resolved = await helper.resolve({
      input: [{ when: gate, index: controllers }, { services: [AlsoPlain] }],
      application,
    });

    expect(seen).toEqual([application]);
    expect(resolved.controllers).toEqual([]);
    expect(resolved.services).toEqual([AlsoPlain]);
  });
});

describe('ArtifactIndexHelper.select', () => {
  test('collects one kind across every index and leaves the other kinds alone', async () => {
    const selected = await helper.select({
      indexes: [{ services: [Plain], controllers: [AlsoPlain] }, { services: [AlsoPlain] }],
      field: ArtifactIndexFields.SERVICES,
      application: {},
    });

    expect(selected).toEqual([Plain, AlsoPlain]);
  });

  test('when: false drops the class; when reads the application and may be async', async () => {
    @service<{ runMode: string }>({
      when: ({ application }) => {
        return application.runMode !== 'migrate';
      },
    })
    class OnlyOutsideMigrate {}
    @service<{ runMode: string }>({
      when: async ({ application }) => {
        return application.runMode === 'migrate';
      },
    })
    class OnlyInMigrate {}

    const selected = await helper.select({
      indexes: [{ services: [OnlyOutsideMigrate, OnlyInMigrate, Plain] }],
      field: ArtifactIndexFields.SERVICES,
      application: { runMode: 'migrate' },
    });

    expect(selected).toEqual([OnlyInMigrate, Plain]);
  });

  test('a when that throws or rejects names its class and keeps the original as the cause', async () => {
    const boom = new Error('flag store is down');

    @service({
      when: () => {
        throw boom;
      },
    })
    class ThrowingService {}
    @service({
      when: async () => {
        throw boom;
      },
    })
    class RejectingService {}

    for (const target of [ThrowingService, RejectingService]) {
      const failure = await rejection({
        run: () => {
          return helper.select({
            indexes: [{ services: [target] }],
            field: ArtifactIndexFields.SERVICES,
            application: {},
          });
        },
      });

      expect(failure).toBeInstanceOf(Error);
      expect(failure).toHaveProperty(
        'message',
        expect.stringContaining(`the \`when\` of ${target.name} threw`),
      );
      expect(failure).toHaveProperty('message', expect.stringContaining('flag store is down'));
      expect(failure).toHaveProperty('cause', boom);
    }
  });

  test('a catalogued error keeps its code, args and status, and the message stays the template', async () => {
    const unknownRealm = getError({
      message: {
        text: 'Unknown intake realm "%{realm}". Expected one of: %{allowed}.',
        code: 'server.intake.realm.resolve.unknown_realm',
        args: { realm: 'hunter2', allowed: 'a, b' },
      },
      statusCode: 422,
    });

    @service({
      when: () => {
        throw unknownRealm;
      },
    })
    class RealmService {}

    const failure = await rejection({
      run: () => {
        return helper.select({
          indexes: [{ services: [RealmService] }],
          field: ArtifactIndexFields.SERVICES,
          application: {},
        });
      },
    });

    if (!ApplicationError.isApplicationError(failure)) {
      throw new Error('the wrapper must be an ApplicationError');
    }

    expect(failure.message).toContain('the `when` of RealmService threw');
    expect(failure.message).toContain('Unknown intake realm "%{realm}"');
    expect(failure.message).not.toContain('hunter2');
    expect(failure.toFilledText()).toContain(
      'Unknown intake realm "hunter2". Expected one of: a, b.',
    );
    expect(failure.statusCode).toBe(422);
    expect(failure.normalized.code).toBe('server.intake.realm.resolve.unknown_realm');
    expect(failure.normalized.args).toEqual({ realm: 'hunter2', allowed: 'a, b' });
    expect(failure.cause).toBe(unknownRealm);
  });

  test('a conditional index entry whose when throws is named too', async () => {
    const boom = new Error('gate is down');
    const failure = await rejection({
      run: () => {
        return helper.flatten({
          input: {
            when: () => {
              throw boom;
            },
            index: { services: [Plain] },
          },
          application: {},
        });
      },
    });

    expect(failure).toHaveProperty('message', expect.stringContaining('a conditional index entry'));
    expect(failure).toHaveProperty('cause', boom);
  });

  test('order sorts within the kind; ties keep index order', async () => {
    @service({ order: -1 })
    class First {}
    @service({ order: 10 })
    class Last {}

    const selected = await helper.select({
      indexes: [{ services: [Last, Plain, AlsoPlain, First] }],
      field: ArtifactIndexFields.SERVICES,
      application: {},
    });

    expect(selected).toEqual([First, Plain, AlsoPlain, Last]);
  });

  test('the when conditions run concurrently: a condition that waits for a later one still resolves', async () => {
    let releaseFirst: (decision: boolean) => void = () => {};

    const firstDecision = new Promise<boolean>((resolve) => {
      releaseFirst = resolve;
    });

    @service({
      when: () => {
        return firstDecision;
      },
    })
    class WaitsForTheSecond {}
    @service({
      when: () => {
        releaseFirst(true);

        return true;
      },
    })
    class ReleasesTheFirst {}

    const selected = await helper.select({
      indexes: [{ services: [WaitsForTheSecond, ReleasesTheFirst] }],
      field: ArtifactIndexFields.SERVICES,
      application: {},
    });

    expect(selected).toEqual([WaitsForTheSecond, ReleasesTheFirst]);
  });
});
