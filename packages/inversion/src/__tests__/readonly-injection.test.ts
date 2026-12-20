import { BindingKey } from '#src/modules/binding/common/constants';
import { Container } from '#src/modules/container/index';
import { inject } from '#src/modules/metadata/index';
import { describe, expect, test } from 'bun:test';

class Dep {}

class Holder {
  @inject({ key: BindingKey.build<unknown>({ key: 'dep' }) })
  readonly dep!: Dep;
}

class Locked {
  @inject({ key: BindingKey.build<unknown>({ key: 'dep' }) })
  dep!: Dep;

  constructor() {
    Object.defineProperty(this, 'dep', { value: undefined, writable: false });
  }
}

describe('property injection', () => {
  test('assigns a property declared readonly in TypeScript', () => {
    const container = new Container();
    const dep = new Dep();
    container.bind({ key: BindingKey.build<unknown>({ key: 'dep' }) }).toValue(dep);

    expect(container.instantiate(Holder).dep).toBe(dep);
  });

  test('refuses a property that cannot be written, as the assignment did', () => {
    const container = new Container();
    container.bind({ key: BindingKey.build<unknown>({ key: 'dep' }) }).toValue(new Dep());

    expect(() => {
      return container.instantiate(Locked);
    }).toThrow(/cannot be injected/);
  });
});
