import 'reflect-metadata';

import { BindingKey } from '#src/modules/binding/common/constants';
import { beforeEach, describe, expect, test } from 'bun:test';
import { Container } from '../modules/container/container.ts';
import { inject } from '../modules/metadata/injectors.ts';

/** `@inject({ isOptional: true })` on a PROPERTY must yield `undefined` for a missing binding, the same as on a constructor parameter - the index signature on `IPropertyMetadata` keeps a key typo from being a compile error, so only this test catches it. */
describe('optional property injection', () => {
  let container: Container;

  beforeEach(() => {
    container = new Container({ scope: 'OptionalPropertyTest' });
  });

  test('a missing OPTIONAL property binding yields undefined instead of throwing', () => {
    class Service {
      @inject({ key: BindingKey.build<unknown>({ key: 'services.Absent' }), isOptional: true })
      absent?: { id: string };
    }

    const instance = container.instantiate(Service);

    expect(instance.absent).toBeUndefined();
  });

  test('a missing REQUIRED property binding still throws', () => {
    class Service {
      @inject({ key: BindingKey.build<unknown>({ key: 'services.Absent' }) })
      absent!: { id: string };
    }

    expect(() => {
      return container.instantiate(Service);
    }).toThrow();
  });

  test('an optional property that IS bound receives the real value', () => {
    const value = { id: 'present' };
    container.bind({ key: BindingKey.build<unknown>({ key: 'services.Present' }) }).toValue(value);

    class Service {
      @inject({ key: BindingKey.build<unknown>({ key: 'services.Present' }), isOptional: true })
      present?: { id: string };
    }

    expect(container.instantiate(Service).present).toBe(value);
  });

  test('optional parameter injection keeps working (the path that was never broken)', () => {
    class Service {
      constructor(
        @inject({ key: BindingKey.build<unknown>({ key: 'services.Absent' }), isOptional: true })
        readonly absent?: object,
      ) {}
    }

    expect(container.instantiate(Service).absent).toBeUndefined();
  });
});
