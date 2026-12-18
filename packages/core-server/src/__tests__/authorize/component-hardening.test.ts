import { describe, test, expect } from 'bun:test';
import { AuthorizeComponent } from '#src/components/auth/authorize/component/index';
import { AuthorizeBindingKeys } from '@venizia/ignis-kernel';
import type { IAuthorizeOptions } from '@venizia/ignis-kernel';
import type { BaseApplication } from '#src/applications/base';
import { ReadPermissionRegistry } from '@venizia/ignis-kernel';

/** Exercises AuthorizeComponent.binding() directly via a fake application exposing only the two methods the component touches: `.get()` and `.bind().toValue()`. */

type TBindCall = { key: string; value: unknown };

const createFakeApplication = (opts: {
  options?: IAuthorizeOptions;
  /** Options as a config file may hold them, unchecked by the type. */
  raw?: unknown;
}): { application: BaseApplication; binds: TBindCall[] } => {
  const binds: TBindCall[] = [];

  const application = {
    get<T>(getOpts: { key: string; isOptional?: boolean }): T | undefined {
      if (getOpts.key === AuthorizeBindingKeys.OPTIONS) {
        return (opts.raw ?? opts.options) as T;
      }

      return undefined;
    },
    bind<T>(bindOpts: { key: string }) {
      return {
        toValue: (value: T) => {
          binds.push({ key: bindOpts.key, value });
        },
      };
    },
    // binding() only calls .get()/.bind(), so the rest of the BaseApplication surface is out of scope here.
  } as BaseApplication;

  return { application, binds };
};

describe('AuthorizeComponent.binding()', () => {
  test('installs the read-permission checker, and installs none when it throws for missing options', async () => {
    ReadPermissionRegistry.clear();
    const failing = createFakeApplication({ options: undefined });
    expect(() => {
      return new AuthorizeComponent(failing.application).binding();
    }).toThrow();
    expect(ReadPermissionRegistry.resolve()).toBeUndefined();

    const { application } = createFakeApplication({ options: { defaultDecision: 'deny' } });
    const authorizeComponent = new AuthorizeComponent(application);
    await authorizeComponent.binding();

    expect(ReadPermissionRegistry.resolve()).toBeDefined();
    ReadPermissionRegistry.clear();
  });

  test('includeCheck { use: false } installs no checker and clears one already installed', async () => {
    ReadPermissionRegistry.set({ checker: { assertRead: async () => {} } });

    const { application } = createFakeApplication({
      options: { defaultDecision: 'deny', includeCheck: { use: false } },
    });
    const component = new AuthorizeComponent(application);
    await component.binding();

    expect(ReadPermissionRegistry.resolve()).toBeUndefined();
  });

  test('includeCheck { use: true } installs the checker, as an absent one does', async () => {
    ReadPermissionRegistry.clear();

    const { application } = createFakeApplication({
      options: { defaultDecision: 'deny', includeCheck: { use: true } },
    });
    const component = new AuthorizeComponent(application);
    await component.binding();

    expect(ReadPermissionRegistry.resolve()).toBeDefined();
    ReadPermissionRegistry.clear();
  });

  for (const includeCheck of [{ use: 'false' }, null]) {
    test(`an includeCheck of ${JSON.stringify(includeCheck)} fails the binding`, () => {
      ReadPermissionRegistry.clear();
      const { application } = createFakeApplication({
        raw: { defaultDecision: 'deny', includeCheck },
      });

      expect(() => {
        return new AuthorizeComponent(application).binding();
      }).toThrow(/includeCheck/);
      expect(ReadPermissionRegistry.resolve()).toBeUndefined();
    });
  }

  test('throws getError when no options are bound', () => {
    const { application } = createFakeApplication({ options: undefined });
    const component = new AuthorizeComponent(application);

    expect(() => {
      return component.binding();
    }).toThrow(/No authorize options found/);
  });

  test('does NOT bind always-allow-roles when alwaysAllowRoles is absent', async () => {
    const { application, binds } = createFakeApplication({
      options: { defaultDecision: 'deny' },
    });
    const component = new AuthorizeComponent(application);

    await component.binding();

    expect(binds).toHaveLength(0);
  });

  test('does NOT bind always-allow-roles when alwaysAllowRoles is an empty array', async () => {
    const { application, binds } = createFakeApplication({
      options: { defaultDecision: 'deny', alwaysAllowRoles: [] },
    });
    const component = new AuthorizeComponent(application);

    await component.binding();

    expect(binds).toHaveLength(0);
  });

  test('binds always-allow-roles with the provided array', async () => {
    const roles = ['superadmin', 'root'];
    const { application, binds } = createFakeApplication({
      options: { defaultDecision: 'allow', alwaysAllowRoles: roles },
    });
    const component = new AuthorizeComponent(application);

    await component.binding();

    expect(binds).toHaveLength(1);
    expect(binds[0].key).toBe(AuthorizeBindingKeys.ALWAYS_ALLOW_ROLES);
    expect(binds[0].value).toEqual(['superadmin', 'root']);
  });

  test('logs "Authorization configured" on success', async () => {
    const { application } = createFakeApplication({
      options: { defaultDecision: 'deny', alwaysAllowRoles: ['admin'] },
    });
    const component = new AuthorizeComponent(application);

    const messages: string[] = [];
    const scopedLogger = {
      info: (message: string) => {
        messages.push(message);
      },
    };
    // Intercepts the scoped logger returned by logger.for(...); the fake implements only .for(), which is all this assertion needs.
    component.logger = {
      for: () => {
        return scopedLogger;
      },
    } as any;

    await component.binding();

    expect(messages).toContain('Authorization configured');
  });

  test('binding does not throw and binds nothing when options present but no roles (idempotent shape)', async () => {
    const { application, binds } = createFakeApplication({
      options: { defaultDecision: 'allow' },
    });
    const component = new AuthorizeComponent(application);

    await component.binding();
    await component.binding();

    expect(binds).toHaveLength(0);
  });
});
