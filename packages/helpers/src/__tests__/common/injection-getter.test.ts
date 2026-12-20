import type { TInjectionGetter } from '#src/common/types/index';
import { BindingKey, Container } from '@venizia/ignis-inversion';
import { describe, expect, test } from 'bun:test';

describe('TInjectionGetter - a getter over the container', () => {
  test('a getter built from Container.get is assignable, with no cast', () => {
    const container = new Container();
    const key = BindingKey.build<string>({ key: 'services.Mailer' });
    container.bind({ key }).toValue('mailer');

    const getter: TInjectionGetter = (opts) => {
      return container.get(opts);
    };

    expect(getter({ key })).toBe('mailer');
  });

  test('a plain string key is refused', () => {
    const getter: TInjectionGetter = (opts) => {
      return new Container().get(opts);
    };

    expect(() => {
      // @ts-expect-error - a key is made by BindingKey.build, not written as a string
      getter({ key: 'services.Mailer' });
    }).toThrow();
  });
});
